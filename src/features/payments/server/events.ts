import "server-only";

import { createHash } from "node:crypto";

import { FieldValue, type DocumentReference, type Transaction } from "firebase-admin/firestore";

import { aboutBooking, customerLinks, technicianLinks } from "@/features/bookings/server/shared";
import { notify, notifyAdmins } from "@/features/notifications/server/notify";
import { adminDb } from "@/lib/firebase/admin";
import type { PaymentAttemptDoc, PaymentDoc, PaymentEventDoc } from "@/lib/firestore/models";
import { assertTransition, canTransition } from "@/lib/state-machine";

import { amountOwed, netPaid } from "../account";
import { attemptTransitions, type PaymentEnvironment } from "../types";
import { formatPayHereAmount } from "./providers/payhere";
import type { ProviderEvent } from "./providers/types";
import { appendLedger, money, onlineTotals, refs, saveAccount } from "./shared";

export type EventOutcome = PaymentEventDoc["outcome"] | "repeated";

/** Same statement about the same payment → same id, however often or by whichever route it arrives. */
export function eventIdFor(provider: string, e: ProviderEvent): string {
  return createHash("sha256")
    .update([provider, e.orderId, e.paymentId ?? "", e.statusCode, e.amount, e.currency].join("|"))
    .digest("hex")
    .slice(0, 40);
}

/** Second payment on one order: its own attempt, so it can be refunded by itself. */
export const duplicateAttemptId = (orderId: string, paymentId: string) =>
  `${orderId}-${paymentId.replace(/[^A-Za-z0-9]/g, "")}`.slice(0, 128);

/**
 * The only place an online payment becomes successful. `event` must already be
 * verified (signed callback, authenticated lookup, or the test simulator).
 * One transaction checks it against our own order, records it once, and
 * updates the attempt, the job's account and its transaction history together.
 */
export async function applyProviderEvent(
  event: ProviderEvent,
  context: {
    provider: "payhere" | "test";
    source: PaymentEventDoc["source"];
    /** The environment the statement came from; null while payments are switched off. */
    environment: PaymentEnvironment | null;
  },
): Promise<EventOutcome> {
  const eventRef = refs.events().doc(eventIdFor(context.provider, event));
  let review: { reason: string; bookingId: string; title: string } | null = null;
  const outcome = await adminDb().runTransaction(async (tx) => {
    review = null; // a retried transaction starts again
    const [eventSnap, attemptSnap] = await tx.getAll(eventRef, refs.attempt(event.orderId));
    if (eventSnap.exists) {
      tx.update(eventRef, { deliveries: FieldValue.increment(1), lastReceivedAt: FieldValue.serverTimestamp() });
      return "repeated";
    }
    const attempt = attemptSnap.data() as PaymentAttemptDoc | undefined;
    const record = (outcome: PaymentEventDoc["outcome"]) => {
      const now = FieldValue.serverTimestamp();
      tx.create(eventRef, {
        provider: context.provider,
        source: context.source,
        orderId: event.orderId,
        bookingId: attempt?.bookingId ?? null,
        providerPaymentId: event.paymentId,
        amount: event.amount,
        currency: event.currency,
        statusCode: event.statusCode,
        method: event.method,
        message: event.message,
        outcome,
        deliveries: 1,
        receivedAt: now,
        lastReceivedAt: now,
      } satisfies Record<keyof PaymentEventDoc, unknown>);
      return outcome;
    };
    if (!attempt) {
      console.error("[payments] verified event for an unknown order", event.orderId);
      return record("unknown_order");
    }

    const now = FieldValue.serverTimestamp();
    const flag = (reviewReason: string) => {
      review = { reason: reviewReason, bookingId: attempt.bookingId, title: attempt.title };
      return { needsReview: true, reviewReason, reviewNote: null, reviewedBy: null, updatedAt: now };
    };
    const problem =
      attempt.provider !== context.provider || (context.environment && attempt.environment !== context.environment)
        ? "PayHere's message came from a different account or environment than this payment."
        : event.amount !== formatPayHereAmount(attempt.amountLkr) || event.currency !== attempt.currency
          ? `PayHere reported ${event.currency} ${event.amount}, but this payment is for LKR ${formatPayHereAmount(attempt.amountLkr)}.`
          : event.status === "successful" && !event.paymentId
            ? "PayHere reported a payment without a payment ID."
            : null;
    if (problem) {
      tx.update(attemptSnap.ref, flag(`${problem} Nothing was credited. Check it in PayHere's dashboard.`));
      return record("mismatch");
    }

    if (event.status === "charged_back") {
      return record(await reversePayment(tx, attemptSnap.ref, attempt, event, flag));
    }

    if (event.status !== "successful") {
      const isOpen = attempt.status === "pending";
      if (!isOpen) return record("ignored"); // arrived late, or about an earlier try on the same order
      const paymentSnap = await tx.get(refs.payment(attempt.bookingId));
      if (event.status === "pending") {
        tx.update(attemptSnap.ref, { providerPending: true, statusMessage: event.message, updatedAt: now });
      } else {
        assertTransition(attemptTransitions, "pending", event.status, "system");
        tx.update(attemptSnap.ref, {
          status: event.status,
          providerPending: false,
          providerPaymentId: event.paymentId,
          method: event.method,
          statusMessage: event.message,
          completedAt: now,
          updatedAt: now,
        });
        if (paymentSnap.get("openAttemptId") === attemptSnap.id) tx.update(paymentSnap.ref, { openAttemptId: null, updatedAt: now });
        // A customer who closed the payment page knows; a declined card needs saying.
        if (event.status === "failed") {
          notify(tx, attempt.customerId, {
            type: "payment_failed",
            title: `Your payment of ${money(attempt.environment, attempt.amountLkr)} didn't go through`,
            body: `${attempt.title}: nothing was charged to this job. You can try again or pay in cash.`,
            link: customerLinks.booking(attempt.bookingId),
            ...aboutBooking(attempt.bookingId, attempt.requestId),
          });
        }
      }
      return record("applied");
    }

    // ── A confirmed payment ──
    const paymentId = event.paymentId!;
    const isSecond = !canTransition(attemptTransitions, attempt.status, "successful", "system");
    if (isSecond && attempt.providerPaymentId === paymentId) return record("ignored");
    const paymentSnap = await tx.get(refs.payment(attempt.bookingId));
    const payment = paymentSnap.data() as PaymentDoc;
    const env = attempt.environment;
    const online = onlineTotals(payment, env);
    const attemptId = isSecond ? duplicateAttemptId(attemptSnap.id, paymentId) : attemptSnap.id;

    const next = saveAccount(tx, payment, env, {
      online: { ...online, paidLkr: online.paidLkr + attempt.amountLkr },
      ...(payment.openAttemptId === attemptSnap.id ? { openAttemptId: null } : {}),
    });
    const overpaidLkr = netPaid(next, env) - amountOwed(next);
    const attention = isSecond
      ? flag("The customer was charged twice for the same order. Refund this second payment.")
      : overpaidLkr > 0
        ? flag(`This payment takes the job ${money(env, overpaidLkr)} over what is owed. Refund the difference.`)
        : {};
    const success = {
      status: "successful" as const,
      providerPending: false,
      providerPaymentId: paymentId,
      method: event.method,
      statusMessage: event.message,
      completedAt: now,
      updatedAt: now,
      ...attention,
    };
    if (isSecond) {
      tx.create(refs.attempt(attemptId), { ...attempt, refundedLkr: 0, refundReservedLkr: 0, createdAt: now, ...success });
    } else {
      tx.update(attemptSnap.ref, success);
    }
    appendLedger(tx, attempt.bookingId, `payment_${context.provider}_${paymentId.replace(/[^A-Za-z0-9]/g, "")}`, {
      type: "online_payment",
      amountLkr: attempt.amountLkr,
      effectLkr: attempt.amountLkr,
      environment: env,
      attemptId,
      reference: paymentId,
      actorId: null,
      actorRole: "system",
    });
    notify(tx, attempt.customerId, {
      type: "payment",
      title: `Payment received: ${money(env, attempt.amountLkr)}`,
      body: isSecond ? `${attempt.title}: you were charged twice. We'll refund the second payment.` : attempt.title,
      link: customerLinks.booking(attempt.bookingId),
      ...aboutBooking(attempt.bookingId, attempt.requestId),
    });
    if (!isSecond) {
      notify(tx, attempt.technicianId, {
        type: "payment",
        title: `The customer paid ${money(env, attempt.amountLkr)} online`,
        body: `${attempt.title}. Handy Ceylon holds it until your share is settled.`,
        link: technicianLinks.job(attempt.bookingId),
        ...aboutBooking(attempt.bookingId, attempt.requestId),
      });
    }
    return record(isSecond ? "duplicate_payment" : "applied");
  });
  await alertReview(eventRef.id, review);
  return outcome;
}

/** A payment that needs a person to look at it. */
async function alertReview(eventId: string, review: { reason: string; bookingId: string; title: string } | null) {
  if (!review) return;
  await notifyAdmins(`payment-review:${eventId}`, {
    type: "admin_alert",
    title: "A payment needs checking",
    body: `${review.title}: ${review.reason}`,
    link: `/admin/payments/${review.bookingId}`,
    entity: { type: "booking", id: review.bookingId },
  });
}

/** The bank reversed a payment: take back what hadn't already been refunded, and tell an administrator. */
async function reversePayment(
  tx: Transaction,
  mainRef: DocumentReference,
  main: PaymentAttemptDoc,
  event: ProviderEvent,
  flag: (reason: string) => Record<string, unknown>,
): Promise<PaymentEventDoc["outcome"]> {
  let ref = mainRef;
  let attempt: PaymentAttemptDoc | undefined = main;
  if (event.paymentId && main.providerPaymentId !== event.paymentId) {
    ref = refs.attempt(duplicateAttemptId(mainRef.id, event.paymentId));
    attempt = (await tx.get(ref)).data() as PaymentAttemptDoc | undefined;
  }
  if (!attempt || !canTransition(attemptTransitions, attempt.status, "charged_back", "system")) {
    tx.update(mainRef, flag("PayHere reported a chargeback for a payment that isn't recorded as received."));
    return "mismatch";
  }
  const payment = (await tx.get(refs.payment(attempt.bookingId))).data() as PaymentDoc;
  const amountLkr = attempt.amountLkr - attempt.refundedLkr;
  const online = onlineTotals(payment, attempt.environment);
  saveAccount(tx, payment, attempt.environment, { online: { ...online, chargedBackLkr: online.chargedBackLkr + amountLkr } });
  tx.update(ref, {
    ...flag("The customer's bank reversed this payment. Respond in PayHere's dashboard."),
    status: "charged_back",
    statusMessage: event.message,
  });
  appendLedger(tx, attempt.bookingId, `chargeback_${ref.id}`, {
    type: "chargeback",
    amountLkr,
    effectLkr: -amountLkr,
    environment: attempt.environment,
    attemptId: ref.id,
    reference: event.paymentId,
    actorId: null,
    actorRole: "system",
  });
  return "applied";
}
