import "server-only";

import { createHash } from "node:crypto";

import { FieldValue } from "firebase-admin/firestore";

import { getPaymentConfig } from "@/config/payments.server";
import { assertAdmin, type AdminActor } from "@/features/admin/server/actor";
import { jobTarget, recordAudit } from "@/features/admin/server/audit";
import { aboutBooking, customerLinks, requireParticipant } from "@/features/bookings/server/shared";
import { notify, notifyAdmins } from "@/features/notifications/server/notify";
import { addCaseEvent, addInternalNote } from "@/features/support/server/records";
import { adminDb } from "@/lib/firebase/admin";
import type { BookingDoc, PaymentAttemptDoc, PaymentDoc, RefundDoc } from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";
import { formatLkr } from "@/lib/format";
import { assertTransition, canTransition } from "@/lib/state-machine";

import { onlineNet, waivedByRefund } from "../account";
import type { IssueRefundInput, ResolveRefundInput } from "../schemas";
import { attemptTransitions, refundTransitions, type RefundStatus } from "../types";
import { getProvider } from "./providers";
import { appendLedger, money, onlineTotals, refs, requireOpenCase, saveAccount } from "./shared";

/**
 * Refunds: a customer may ask, only an administrator may issue. The amount is
 * reserved on the payment before the provider is called and recorded only
 * after it answers. An unclear answer is never retried automatically — it
 * waits for an administrator to check, so nobody is refunded twice. A refund
 * decided in a support case is linked to it; opening a case never starts one.
 */
const REFUND_NOT_FOUND = "This refund could not be found.";
/** PayHere's API refunds card payments only. */
const CARD_METHODS = ["VISA", "MASTER", "AMEX", "TEST"];
/** An API refund still "processing" after this lost its answer (e.g. the server restarted). */
export const REFUND_STALE_MS = 2 * 60 * 1000;

export async function requestRefund(customerUid: string, input: { bookingId: string; reason: string }): Promise<{ id: string }> {
  const env = getPaymentConfig().environment;
  const ref = refs.refunds().doc();
  let title = "";
  await adminDb().runTransaction(async (tx) => {
    const [bookingSnap, paymentSnap] = await tx.getAll(refs.booking(input.bookingId), refs.payment(input.bookingId));
    const booking = requireParticipant(bookingSnap.data() as BookingDoc | undefined, { uid: customerUid, role: "customer" });
    const payment = paymentSnap.data() as PaymentDoc | undefined;
    if (payment?.openRefundId) throw new UserFacingError("You've already asked for a refund on this job. We'll reply soon.");
    if (!payment || onlineNet(payment, env) <= 0) {
      throw new UserFacingError("There's no online payment to refund on this job. Settle cash payments with your technician.");
    }
    const now = FieldValue.serverTimestamp();
    tx.create(ref, {
      bookingId: input.bookingId,
      attemptId: null,
      customerId: customerUid,
      technicianId: booking.technicianId,
      title: booking.summary.title,
      environment: env,
      amountLkr: null,
      status: "requested",
      method: null,
      reason: input.reason,
      requestedBy: customerUid,
      requestedByRole: "customer",
      caseId: null,
      decidedBy: null,
      decisionReason: null,
      reference: null,
      statusMessage: null,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    } satisfies Record<keyof RefundDoc, unknown>);
    tx.update(paymentSnap.ref, { openRefundId: ref.id, updatedAt: now });
    title = booking.summary.title;
  });
  await notifyAdmins(`refund-requested:${ref.id}`, {
    type: "admin_alert",
    title: "A customer asked for a refund",
    body: `${title}: ${input.reason}`,
    link: `/admin/payments/${input.bookingId}`,
    entity: { type: "booking", id: input.bookingId },
  });
  return { id: ref.id };
}

export async function rejectRefundRequest(actor: AdminActor, input: { refundId: string; reason: string }): Promise<void> {
  assertAdmin(actor);
  await adminDb().runTransaction(async (tx) => {
    const snap = await tx.get(refs.refund(input.refundId));
    const refund = snap.data() as RefundDoc | undefined;
    if (!refund) throw new UserFacingError(REFUND_NOT_FOUND);
    if (refund.status === "rejected") return;
    if (!canTransition(refundTransitions, refund.status, "rejected", "admin")) {
      throw new UserFacingError("This refund has already been decided.");
    }
    const paymentSnap = await tx.get(refs.payment(refund.bookingId));
    const now = FieldValue.serverTimestamp();
    tx.update(snap.ref, { status: "rejected", decidedBy: actor.uid, decisionReason: input.reason, updatedAt: now, completedAt: now });
    if (paymentSnap.get("openRefundId") === snap.id) tx.update(paymentSnap.ref, { openRefundId: null, updatedAt: now });
    recordAudit(tx, actor, {
      action: "refund_rejected",
      target: jobTarget(refund.bookingId, refund.title, "payment"),
      reason: input.reason,
      changes: [{ field: "Refund", from: null, to: snap.id }],
    });
    notify(tx, refund.customerId, {
      type: "refund",
      title: "Your refund request was declined",
      body: `${refund.title}: ${input.reason}`,
      link: customerLinks.booking(refund.bookingId),
      ...aboutBooking(refund.bookingId, paymentSnap.get("requestId") as string),
    });
  });
}

/** Issues a full or partial refund of one online payment. Retrying the same submission does nothing. */
export async function issueRefund(actor: AdminActor, input: IssueRefundInput): Promise<{ id: string; status: RefundStatus }> {
  assertAdmin(actor);
  const provider = getProvider();
  const env = getPaymentConfig().environment;
  const id =
    input.requestId ??
    createHash("sha256").update(`${input.attemptId}:${input.submissionKey}`).digest("hex").slice(0, 32);
  const refundRef = refs.refund(id);

  const started = await adminDb().runTransaction(async (tx) => {
    const [refundSnap, attemptSnap] = await tx.getAll(refundRef, refs.attempt(input.attemptId));
    const existing = refundSnap.data() as RefundDoc | undefined;
    const attempt = attemptSnap.data() as PaymentAttemptDoc | undefined;
    if (existing && existing.status !== "requested") {
      return { status: existing.status, call: null, target: jobTarget(existing.bookingId, existing.title, "payment") };
    }
    if (input.requestId && !existing) throw new UserFacingError(REFUND_NOT_FOUND);
    if (!attempt || (existing && existing.bookingId !== attempt.bookingId)) {
      throw new UserFacingError("Choose one of this job's payments.");
    }
    if (attempt.environment !== env) {
      throw new UserFacingError(`This is a ${attempt.environment} payment, so it can't be refunded in ${env} mode.`);
    }
    if (!attempt.providerPaymentId || !canTransition(attemptTransitions, attempt.status, "refunded", "admin")) {
      throw new UserFacingError("Only a completed online payment can be refunded.");
    }
    const available = attempt.amountLkr - attempt.refundedLkr - attempt.refundReservedLkr;
    if (input.amountLkr > available) {
      throw new UserFacingError(`At most ${formatLkr(available)} of this payment can still be refunded.`, "amountLkr");
    }
    if (input.caseId) await requireOpenCase(tx, input.caseId, attempt.bookingId);
    const byApi = Boolean(provider?.refund) && (!attempt.method || CARD_METHODS.includes(attempt.method.toUpperCase()));
    const now = FieldValue.serverTimestamp();
    const decision = {
      attemptId: attemptSnap.id,
      amountLkr: input.amountLkr,
      status: "processing" as const,
      method: byApi ? ("api" as const) : ("manual" as const),
      decidedBy: actor.uid,
      decisionReason: input.reason,
      caseId: input.caseId ?? existing?.caseId ?? null,
      updatedAt: now,
    };
    if (existing) {
      assertTransition(refundTransitions, "requested", "processing", "admin");
      tx.update(refundRef, decision);
    } else {
      tx.create(refundRef, {
        bookingId: attempt.bookingId,
        customerId: attempt.customerId,
        technicianId: attempt.technicianId,
        title: attempt.title,
        environment: attempt.environment,
        reason: input.reason,
        requestedBy: actor.uid,
        requestedByRole: "admin",
        reference: null,
        statusMessage: null,
        createdAt: now,
        completedAt: null,
        ...decision,
      } satisfies Record<keyof RefundDoc, unknown>);
    }
    tx.update(attemptSnap.ref, { refundReservedLkr: FieldValue.increment(input.amountLkr), updatedAt: now });
    recordAudit(tx, actor, {
      action: "refund_issued",
      target: jobTarget(attempt.bookingId, attempt.title, "payment"),
      reason: input.reason,
      changes: [
        { field: "Refund", from: null, to: id },
        { field: "Amount", from: null, to: money(attempt.environment, input.amountLkr) },
        { field: "Sent by", from: null, to: byApi ? "PayHere's API" : "Hand, in PayHere's dashboard" },
      ],
    });
    if (input.caseId) {
      const via = byApi ? "PayHere was asked to make it" : "to be made in PayHere's dashboard, then recorded";
      addInternalNote(tx, input.caseId, actor.uid, "refund", `Refund of ${formatLkr(input.amountLkr)} approved (${via}): ${input.reason}`);
    }
    return {
      status: "processing" as const,
      call: byApi ? { paymentId: attempt.providerPaymentId } : null,
      target: jobTarget(attempt.bookingId, attempt.title, "payment"),
    };
  });
  if (!started.call || !provider?.refund) return { id, status: started.status };

  const result = await provider.refund({ paymentId: started.call.paymentId, amountLkr: input.amountLkr, reason: input.reason });
  if (result.outcome === "unknown") {
    const batch = adminDb().batch();
    batch.update(refundRef, { status: "needs_review", statusMessage: result.message, updatedAt: FieldValue.serverTimestamp() });
    recordAudit(batch, actor, {
      action: "refund_unclear",
      target: started.target,
      reason: result.message,
      changes: [{ field: "Refund", from: null, to: id }],
    });
    await batch.commit();
    return { id, status: "needs_review" };
  }
  const status = result.outcome;
  await finishRefund(actor, id, status, {
    reference: result.outcome === "completed" ? result.reference : null,
    message: result.outcome === "failed" ? result.message : null,
  });
  return { id, status };
}

/** An administrator records what PayHere's dashboard shows, for manual or unclear refunds. */
export async function resolveRefund(actor: AdminActor, input: ResolveRefundInput): Promise<void> {
  assertAdmin(actor);
  const refund = (await refs.refund(input.refundId).get()).data() as RefundDoc | undefined;
  if (!refund) throw new UserFacingError(REFUND_NOT_FOUND);
  const inFlight =
    refund.status === "processing" && refund.method === "api" && Date.now() - refund.updatedAt.toMillis() < REFUND_STALE_MS;
  if (inFlight) throw new UserFacingError("PayHere is still being asked. Wait a couple of minutes and refresh.");
  await finishRefund(actor, input.refundId, input.outcome, { reference: input.reference || null, message: input.note });
}

async function finishRefund(
  actor: AdminActor,
  refundId: string,
  outcome: "completed" | "failed",
  detail: { reference: string | null; message: string | null },
): Promise<void> {
  await adminDb().runTransaction(async (tx) => {
    const refundSnap = await tx.get(refs.refund(refundId));
    const refund = refundSnap.data() as RefundDoc;
    if (refund.status === outcome) return; // already recorded
    if (!canTransition(refundTransitions, refund.status, outcome, "admin")) {
      throw new UserFacingError("This refund has already been finished.");
    }
    const amountLkr = refund.amountLkr!;
    const [attemptSnap, paymentSnap] = await tx.getAll(refs.attempt(refund.attemptId!), refs.payment(refund.bookingId));
    const attempt = attemptSnap.data() as PaymentAttemptDoc;
    const payment = paymentSnap.data() as PaymentDoc;
    const now = FieldValue.serverTimestamp();
    const closesRequest = payment.openRefundId === refundId ? { openRefundId: null } : {};

    tx.update(refundSnap.ref, {
      status: outcome,
      reference: detail.reference,
      statusMessage: detail.message,
      completedAt: now,
      updatedAt: now,
    });
    recordAudit(tx, actor, {
      action: outcome === "completed" ? "refund_confirmed" : "refund_failed",
      target: jobTarget(refund.bookingId, refund.title, "payment"),
      reason: detail.message,
      changes: [
        { field: "Refund", from: null, to: refundId },
        { field: "Amount", from: null, to: money(attempt.environment, amountLkr) },
        ...(detail.reference ? [{ field: "Reference", from: null, to: detail.reference }] : []),
      ],
    });
    if (refund.caseId) {
      const amount = money(attempt.environment, amountLkr);
      if (outcome === "completed") {
        addCaseEvent(tx, refund.caseId, { uid: actor.uid, role: "admin" }, { type: "refund", body: `${amount} was refunded to the customer.` });
      }
      addInternalNote(tx, refund.caseId, actor.uid, "refund", outcome === "completed" ? `Refund of ${amount} confirmed` : `Refund of ${amount} was not made`);
    }
    if (outcome === "failed") {
      tx.update(attemptSnap.ref, { refundReservedLkr: attempt.refundReservedLkr - amountLkr, updatedAt: now });
      if (payment.openRefundId === refundId) tx.update(paymentSnap.ref, { ...closesRequest, updatedAt: now });
      return;
    }
    // The bank can reverse a payment while its refund is in flight. Both really happened: record both and flag it.
    const reversed = attempt.status === "charged_back";
    const refundedLkr = attempt.refundedLkr + amountLkr;
    tx.update(attemptSnap.ref, {
      refundedLkr,
      refundReservedLkr: attempt.refundReservedLkr - amountLkr,
      updatedAt: now,
      ...(reversed
        ? { needsReview: true, reviewReason: "Refunded and also reversed by the bank. Check PayHere's dashboard." }
        : { status: refundedLkr >= attempt.amountLkr ? "refunded" : "partially_refunded" }),
    });
    const online = onlineTotals(payment, attempt.environment);
    saveAccount(tx, payment, attempt.environment, {
      online: { ...online, refundedLkr: online.refundedLkr + amountLkr },
      waivedLkr: (payment.waivedLkr ?? 0) + waivedByRefund(payment, attempt.environment, amountLkr),
      ...closesRequest,
    });
    appendLedger(tx, refund.bookingId, `refund_${refundId}`, {
      type: "refund",
      amountLkr,
      effectLkr: -amountLkr,
      environment: attempt.environment,
      attemptId: attemptSnap.id,
      refundId,
      reference: detail.reference,
      note: refund.decisionReason,
      actorId: actor.uid,
      actorRole: "admin",
    });
    notify(tx, refund.customerId, {
      type: "refund",
      title: `Refund sent: ${money(attempt.environment, amountLkr)}`,
      body: `${refund.title}. Your bank may take several days to show it.`,
      link: customerLinks.booking(refund.bookingId),
      ...aboutBooking(refund.bookingId, payment.requestId),
    });
  });
}

/** Closes an administrator's check of a flagged payment, with what they found. */
export async function resolveReview(actor: AdminActor, input: { attemptId: string; reason: string }): Promise<void> {
  assertAdmin(actor);
  await adminDb().runTransaction(async (tx) => {
    const snap = await tx.get(refs.attempt(input.attemptId));
    if (!snap.exists) throw new UserFacingError("This payment could not be found.");
    if (!snap.get("needsReview")) return;
    tx.update(snap.ref, {
      needsReview: false,
      reviewNote: input.reason,
      reviewedBy: actor.uid,
      updatedAt: FieldValue.serverTimestamp(),
    });
    const attempt = snap.data() as PaymentAttemptDoc;
    recordAudit(tx, actor, {
      action: "payment_checked",
      target: jobTarget(attempt.bookingId, attempt.title, "payment"),
      reason: input.reason,
      changes: [
        { field: "Order", from: null, to: snap.id },
        { field: "Flagged because", from: attempt.reviewReason, to: null },
      ],
    });
  });
}
