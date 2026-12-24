import "server-only";

import { getPaymentConfig } from "@/config/payments.server";
import { assertAdmin, type AdminActor } from "@/features/admin/server/actor";
import { jobTarget, recordAudit } from "@/features/admin/server/audit";
import { aboutBooking, customerLinks, technicianLinks } from "@/features/bookings/server/shared";
import { notify } from "@/features/notifications/server/notify";
import { addCaseEvent, addInternalNote } from "@/features/support/server/records";
import { adminDb } from "@/lib/firebase/admin";
import type { BookingDoc, PaymentAttemptDoc, PaymentDoc, SettlementDoc } from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";
import { formatLkr } from "@/lib/format";
import { keyedId } from "@/lib/keyed-id";

import { amountOwed, isClosed, netPaid } from "../account";
import type { ReducePriceInput } from "../schemas";
import { PAYMENT_NOT_FOUND, appendLedger, refs, requireOpenCase, saveAccount } from "./shared";

/**
 * Lowers what a customer still owes on a finished job, as decided in a support
 * case. It only ever reduces an unpaid balance: money already paid goes back
 * through a refund. The accepted quotation stays as it was agreed; the
 * reduction is a separate, permanent entry in the job's transaction history.
 */
export async function reducePrice(actor: AdminActor, input: ReducePriceInput): Promise<void> {
  assertAdmin(actor);
  const { bookingId, caseId, amountLkr, reason } = input;
  const env = getPaymentConfig().environment;
  const entryId = `adjustment_${keyedId(`${caseId}:${actor.uid}`, input.submissionKey)}`;

  await adminDb().runTransaction(async (tx) => {
    const [bookingSnap, paymentSnap, entrySnap, settlementSnap] = await tx.getAll(
      refs.booking(bookingId),
      refs.payment(bookingId),
      refs.ledger(bookingId).doc(entryId),
      refs.settlement(bookingId),
    );
    if (entrySnap.exists) return; // a retry
    const booking = bookingSnap.data() as BookingDoc | undefined;
    const payment = paymentSnap.data() as PaymentDoc | undefined;
    if (!booking || !payment) throw new UserFacingError(PAYMENT_NOT_FOUND);
    await requireOpenCase(tx, caseId, bookingId);
    if (!isClosed(payment)) throw new UserFacingError("The price can be reduced once the job is finished. Decide the job first.");
    if ((settlementSnap.data() as SettlementDoc | undefined)?.environment === env) {
      throw new UserFacingError("This job is already settled with the technician. Use a refund instead.");
    }
    if (payment.pendingCash) throw new UserFacingError("A cash payment is waiting for the customer's answer. Wait for that first.");
    const open = payment.openAttemptId
      ? ((await tx.get(refs.attempt(payment.openAttemptId))).data() as PaymentAttemptDoc | undefined)
      : undefined;
    if (open?.status === "pending" && open.providerPending) {
      throw new UserFacingError("The customer's online payment is being processed. Wait for it to finish.");
    }
    const balanceLkr = amountOwed(payment) - netPaid(payment, env);
    if (balanceLkr <= 0) throw new UserFacingError("Nothing is owed on this job. To give money back, issue a refund.");
    if (amountLkr > balanceLkr) {
      throw new UserFacingError(`Only ${formatLkr(balanceLkr)} is still owed. To give back money already paid, issue a refund.`, "amountLkr");
    }

    saveAccount(tx, payment, env, { waivedLkr: (payment.waivedLkr ?? 0) + amountLkr });
    appendLedger(tx, bookingId, entryId, {
      type: "adjustment",
      amountLkr,
      effectLkr: 0, // no money moved
      environment: null,
      note: reason,
      actorId: actor.uid,
      actorRole: "admin",
    });
    recordAudit(tx, actor, {
      action: "price_reduced",
      target: jobTarget(bookingId, booking.summary.title, "payment"),
      reason,
      changes: [
        { field: "Still owed", from: formatLkr(balanceLkr), to: formatLkr(balanceLkr - amountLkr) },
        { field: "Support case", from: null, to: caseId },
      ],
    });
    addCaseEvent(tx, caseId, { uid: actor.uid, role: "admin" }, { type: "adjustment", body: `The price was reduced by ${formatLkr(amountLkr)}.` });
    addInternalNote(tx, caseId, actor.uid, "adjustment", `Price reduced by ${formatLkr(amountLkr)}: ${reason}`);
    const about = aboutBooking(bookingId, booking.requestId);
    const left = `${booking.summary.title}: ${formatLkr(balanceLkr - amountLkr)} left to pay.`;
    const title = `Price reduced by ${formatLkr(amountLkr)}`;
    notify(tx, booking.customerId, { type: "payment", title, body: left, link: customerLinks.booking(bookingId), ...about });
    notify(tx, booking.technicianId, { type: "payment", title: `${title} by Handy Ceylon`, body: left, link: technicianLinks.job(bookingId), ...about });
  });
}
