import "server-only";

import { FieldValue } from "firebase-admin/firestore";

import { getPaymentConfig } from "@/config/payments.server";
import { assertAdmin, type AdminActor } from "@/features/admin/server/actor";
import { jobTarget, recordAudit } from "@/features/admin/server/audit";
import { aboutBooking, technicianLinks } from "@/features/bookings/server/shared";
import { notify } from "@/features/notifications/server/notify";
import { casesRef } from "@/features/support/server/records";
import { openCaseStatuses } from "@/features/support/types";
import { adminDb } from "@/lib/firebase/admin";
import type { BookingDoc, PaymentDoc, SettlementDoc } from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";
import { formatLkr } from "@/lib/format";

import { onlineNet, settlementAmounts, statusIn, type SettlementAmounts } from "../account";
import type { RecordSettlementInput } from "../schemas";
import type { PaymentEnvironment, SettlementState } from "../types";
import { PAYMENT_NOT_FOUND, appendLedger, money, refs } from "./shared";

export type SettlementPosition = { state: SettlementState; amounts: SettlementAmounts | null };

/**
 * Where a job stands between Handy Ceylon and the technician. Money collected
 * is "pending settlement" — never the technician's earnings — until an
 * administrator records settling it.
 */
export function settlementPosition(
  payment: PaymentDoc,
  settled: SettlementDoc | undefined,
  env: PaymentEnvironment,
  commissionBps: number | null,
): SettlementPosition {
  if (settled && settled.environment === env) return { state: "settled", amounts: settled };
  if (statusIn(payment, env) !== "paid" || payment.openRefundId || payment.pendingCash) return { state: "not_ready", amounts: null };
  if (commissionBps === null) return { state: "commission_unset", amounts: null };
  return { state: "pending", amounts: settlementAmounts(onlineNet(payment, env), payment.cashPaidLkr ?? 0, commissionBps) };
}

/** Records that the technician was paid their share (or paid commission on cash). Once per job. */
export async function recordSettlement(actor: AdminActor, input: RecordSettlementInput): Promise<void> {
  assertAdmin(actor);
  const { environment: env, commissionBps } = getPaymentConfig();
  await adminDb().runTransaction(async (tx) => {
    const [bookingSnap, paymentSnap, settlementSnap] = await tx.getAll(
      refs.booking(input.bookingId),
      refs.payment(input.bookingId),
      refs.settlement(input.bookingId),
    );
    const booking = bookingSnap.data() as BookingDoc | undefined;
    const payment = paymentSnap.data() as PaymentDoc | undefined;
    if (!booking || !payment) throw new UserFacingError(PAYMENT_NOT_FOUND);
    const recorded = settlementSnap.data() as SettlementDoc | undefined;
    // Test settlements may be replaced by a real one, never the other way round.
    if (recorded?.environment === "live" && env !== "live") throw new UserFacingError("This job has a real settlement, so a test one can't replace it.");
    const position = settlementPosition(payment, recorded, env, commissionBps);
    if (position.state === "settled") throw new UserFacingError("This job has already been settled.");
    if (position.state === "commission_unset") throw new UserFacingError("Set PLATFORM_COMMISSION_PERCENT before settling jobs.");
    if (position.state !== "pending" || !position.amounts || commissionBps === null) {
      throw new UserFacingError("This job isn't fully paid yet, or a refund or cash report is open.");
    }
    // A payout can't be undone, so it waits until any complaint about the job is settled.
    const openCases = await tx.get(casesRef().where("bookingId", "==", input.bookingId).where("status", "in", [...openCaseStatuses]).limit(1));
    if (!openCases.empty) throw new UserFacingError("This job has an open support case. Resolve it before settling with the technician.");
    const { amounts } = position;
    if (amounts.payoutLkr !== input.expectedPayoutLkr) {
      throw new UserFacingError("The amount has changed since this page loaded. Refresh and check it again.");
    }
    tx.set(settlementSnap.ref, {
      bookingId: input.bookingId,
      technicianId: payment.technicianId,
      environment: env,
      commissionBps,
      cashLkr: payment.cashPaidLkr ?? 0,
      ...amounts,
      reference: input.reference,
      note: input.note,
      settledBy: actor.uid,
      settledAt: FieldValue.serverTimestamp(),
    } satisfies Record<keyof SettlementDoc, unknown>);
    appendLedger(tx, input.bookingId, `settlement_${env}`, {
      type: "settlement",
      amountLkr: amounts.payoutLkr,
      effectLkr: 0,
      environment: env,
      reference: input.reference,
      note: input.note,
      actorId: actor.uid,
      actorRole: "admin",
    });
    recordAudit(tx, actor, {
      action: "settlement_recorded",
      target: jobTarget(input.bookingId, booking.summary.title, "payment"),
      reason: input.note,
      changes: [
        { field: amounts.payoutLkr >= 0 ? "Paid to the technician" : "Received from the technician", from: null, to: money(env, Math.abs(amounts.payoutLkr)) },
        { field: "Commission", from: null, to: money(env, amounts.commissionLkr) },
        { field: "Reference", from: null, to: input.reference },
      ],
    });
    notify(tx, payment.technicianId, {
      type: "payment",
      title:
        amounts.payoutLkr >= 0
          ? `Handy Ceylon settled ${money(env, amounts.payoutLkr)} with you`
          : `Commission of ${formatLkr(-amounts.payoutLkr)} recorded as received`,
      body: `${booking.summary.title}. Reference: ${input.reference}`,
      link: technicianLinks.job(input.bookingId),
      ...aboutBooking(input.bookingId, payment.requestId),
    });
  });
}
