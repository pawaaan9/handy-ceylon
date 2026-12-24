import "server-only";

import { randomUUID } from "node:crypto";

import { FieldValue } from "firebase-admin/firestore";

import { getPaymentConfig } from "@/config/payments.server";
import { aboutBooking, customerLinks, requireParticipant, technicianLinks, type Actor } from "@/features/bookings/server/shared";
import { notify } from "@/features/notifications/server/notify";
import { adminDb } from "@/lib/firebase/admin";
import type { BookingDoc, PaymentAttemptDoc, PaymentDoc } from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";
import { formatLkr } from "@/lib/format";

import { payableNow } from "../account";
import type { RespondCashInput } from "../schemas";
import { PAYMENT_NOT_FOUND, appendLedger, refs, saveAccount } from "./shared";

/**
 * Cash paid straight to the technician. The technician reports it, and it
 * counts only once the customer confirms. Kept apart from online payments.
 */
export async function reportCash(technicianUid: string, input: { bookingId: string; amountLkr: number }): Promise<void> {
  const env = getPaymentConfig().environment;
  await adminDb().runTransaction(async (tx) => {
    const [bookingSnap, paymentSnap] = await tx.getAll(refs.booking(input.bookingId), refs.payment(input.bookingId));
    const booking = requireParticipant(bookingSnap.data() as BookingDoc | undefined, { uid: technicianUid, role: "technician" });
    const payment = paymentSnap.data() as PaymentDoc | undefined;
    if (!payment) throw new UserFacingError(PAYMENT_NOT_FOUND);
    if (payment.pendingCash) throw new UserFacingError("The customer hasn't answered your last cash report yet.");
    const payable = payableNow(payment, booking.status, env);
    if (!payable) throw new UserFacingError("There's nothing to collect on this job right now.");
    if (input.amountLkr > payable.amountLkr) {
      throw new UserFacingError(`Only ${formatLkr(payable.amountLkr)} is owed right now.`, "amountLkr");
    }
    const open = payment.openAttemptId
      ? ((await tx.get(refs.attempt(payment.openAttemptId))).data() as PaymentAttemptDoc | undefined)
      : undefined;
    if (open?.status === "pending" && open.providerPending) {
      throw new UserFacingError("The customer's online payment is being processed. Wait for it to finish.");
    }
    const now = FieldValue.serverTimestamp();
    tx.update(paymentSnap.ref, {
      pendingCash: { id: randomUUID(), amountLkr: input.amountLkr, reportedAt: now },
      updatedAt: now,
    });
    notify(tx, booking.customerId, {
      type: "payment",
      title: `Did you pay ${formatLkr(input.amountLkr)} in cash?`,
      body: `${booking.summary.title}: your technician says you did. Please confirm.`,
      link: customerLinks.booking(input.bookingId),
      ...aboutBooking(input.bookingId, booking.requestId),
    });
  });
}

/** The customer confirms or disputes a cash report; the technician can take their own back. */
export async function respondToCash(actor: Actor, input: RespondCashInput): Promise<void> {
  const env = getPaymentConfig().environment;
  await adminDb().runTransaction(async (tx) => {
    const [bookingSnap, paymentSnap] = await tx.getAll(refs.booking(input.bookingId), refs.payment(input.bookingId));
    const booking = requireParticipant(bookingSnap.data() as BookingDoc | undefined, actor);
    const payment = paymentSnap.data() as PaymentDoc | undefined;
    const allowed = input.decision === "withdraw" ? "technician" : "customer";
    if (actor.role !== allowed) throw new UserFacingError("Only the other party can do that.");
    const report = payment?.pendingCash;
    if (!payment || !report) throw new UserFacingError("There's no cash payment waiting for an answer. Refresh to see the latest.");
    if (report.id !== input.reportId) {
      throw new UserFacingError(`The cash report has changed. It now says ${formatLkr(report.amountLkr)}. Check it, then answer again.`);
    }

    if (input.decision === "confirm") {
      const payable = payableNow(payment, booking.status, env);
      if (!payable || report.amountLkr > payable.amountLkr) {
        throw new UserFacingError("That's more than is owed now. Say it isn't right, so your technician can correct it.");
      }
      saveAccount(tx, payment, env, { cashPaidLkr: (payment.cashPaidLkr ?? 0) + report.amountLkr, pendingCash: null });
      appendLedger(tx, input.bookingId, `cash_${report.id}`, {
        type: "cash_payment",
        amountLkr: report.amountLkr,
        effectLkr: report.amountLkr,
        environment: null,
        note: "Reported by the technician and confirmed by the customer",
        actorId: actor.uid,
        actorRole: "customer",
      });
    } else {
      tx.update(paymentSnap.ref, { pendingCash: null, updatedAt: FieldValue.serverTimestamp() });
      if (input.decision === "withdraw") return;
      appendLedger(tx, input.bookingId, `cash_${report.id}`, {
        type: "cash_disputed",
        amountLkr: report.amountLkr,
        effectLkr: 0,
        environment: null,
        note: input.note,
        actorId: actor.uid,
        actorRole: "customer",
      });
    }
    notify(tx, booking.technicianId, {
      type: "payment",
      title:
        input.decision === "confirm"
          ? `The customer confirmed ${formatLkr(report.amountLkr)} in cash`
          : `The customer didn't confirm ${formatLkr(report.amountLkr)} in cash`,
      body: `${booking.summary.title}${input.note ? `: ${input.note}` : ""}`,
      link: technicianLinks.job(input.bookingId),
      ...aboutBooking(input.bookingId, booking.requestId),
    });
  });
}
