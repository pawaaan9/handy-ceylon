import "server-only";

import { FieldValue, type Transaction } from "firebase-admin/firestore";

import { refs as bookingRefs } from "@/features/bookings/server/shared";
import { caseRef } from "@/features/support/server/records";
import { adminDb } from "@/lib/firebase/admin";
import { collections, subcollections } from "@/lib/firestore/collections";
import type { LedgerEntryDoc, PaymentDoc, SupportCaseDoc } from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";
import { formatLkr } from "@/lib/format";

import { derivedFields } from "../account";
import type { PaymentEnvironment } from "../types";

const db = () => adminDb();
export const refs = {
  booking: bookingRefs.booking,
  payment: bookingRefs.payment,
  ledger: (bookingId: string) => bookingRefs.payment(bookingId).collection(subcollections.ledger),
  attempts: () => db().collection(collections.paymentAttempts),
  attempt: (orderId: string) => refs.attempts().doc(orderId),
  events: () => db().collection(collections.paymentEvents),
  refunds: () => db().collection(collections.refunds),
  refund: (id: string) => refs.refunds().doc(id),
  settlement: (bookingId: string) => db().collection(collections.settlements).doc(bookingId),
};

export const PAYMENT_NOT_FOUND = "This payment could not be found.";

/** A money decision can only be made in an open case about the same job. */
export async function requireOpenCase(tx: Transaction, caseId: string, bookingId: string): Promise<void> {
  const found = (await tx.get(caseRef(caseId))).data() as SupportCaseDoc | undefined;
  if (!found || found.bookingId !== bookingId) throw new UserFacingError("That support case isn't about this job.");
  if (found.status === "resolved") throw new UserFacingError("That support case is resolved. Reopen it first.");
}

/** Marks messages about money that isn't real. */
export const testLabel = (env: PaymentEnvironment) => (env === "live" ? "" : "[Test] ");
export const money = (env: PaymentEnvironment, lkr: number) => `${testLabel(env)}${formatLkr(lkr)}`;

/** Appends to the job's transaction history. Entries are created once and never changed. */
export function appendLedger(
  tx: Transaction,
  bookingId: string,
  entryId: string,
  entry: Pick<LedgerEntryDoc, "type" | "amountLkr" | "effectLkr" | "environment" | "actorId" | "actorRole"> &
    Partial<Pick<LedgerEntryDoc, "attemptId" | "refundId" | "reference" | "note">>,
) {
  tx.create(refs.ledger(bookingId).doc(entryId), {
    type: entry.type,
    amountLkr: entry.amountLkr,
    effectLkr: entry.effectLkr,
    environment: entry.environment,
    attemptId: entry.attemptId ?? null,
    refundId: entry.refundId ?? null,
    reference: entry.reference ?? null,
    note: entry.note ?? null,
    actorId: entry.actorId,
    actorRole: entry.actorRole,
    at: FieldValue.serverTimestamp(),
  } satisfies Record<keyof LedgerEntryDoc, unknown>);
}

type Online = NonNullable<PaymentDoc["online"]>;

/** Online totals to add to: this environment's, or fresh ones if the record holds another's. */
export function onlineTotals(payment: PaymentDoc, env: PaymentEnvironment): Online {
  return payment.online?.environment === env
    ? payment.online
    : { environment: env, paidLkr: 0, refundedLkr: 0, chargedBackLkr: 0 };
}

/** Saves money changes and everything derived from them. Returns the updated record. */
export function saveAccount(
  tx: Transaction,
  payment: PaymentDoc,
  env: PaymentEnvironment,
  changes: Partial<
    Pick<PaymentDoc, "online" | "cashPaidLkr" | "waivedLkr" | "pendingCash" | "openAttemptId" | "openRefundId">
  >,
): PaymentDoc {
  const next = { ...payment, ...changes };
  const derived = derivedFields(next, env);
  tx.update(refs.payment(payment.bookingId), { ...changes, ...derived, updatedAt: FieldValue.serverTimestamp() });
  return { ...next, ...derived };
}
