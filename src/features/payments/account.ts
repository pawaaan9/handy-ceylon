import type { BookingStatus } from "@/features/bookings/types";
import type { PaymentDoc } from "@/lib/firestore/models";

import type { AccountStatus, PaymentEnvironment, PaymentPurpose } from "./types";

/**
 * The money rules for one job, as pure integer-rupee arithmetic. The server
 * is authoritative; nothing here trusts an amount from the browser.
 */
export type AccountFacts = Pick<PaymentDoc, "status" | "visitFeeLkr" | "totalDueLkr"> &
  Partial<Pick<PaymentDoc, "waivedLkr" | "online" | "cashPaidLkr">>;

/** Online money kept (paid − refunded − reversed) in this environment. Test money never counts as real. */
export function onlineNet(p: Pick<AccountFacts, "online">, env: PaymentEnvironment): number {
  if (!p.online || p.online.environment !== env) return 0;
  return p.online.paidLkr - p.online.refundedLkr - p.online.chargedBackLkr;
}

export const netPaid = (p: AccountFacts, env: PaymentEnvironment) => onlineNet(p, env) + (p.cashPaidLkr ?? 0);

/** What the job costs after any amount waived by a refund. */
export const amountOwed = (p: AccountFacts) => Math.max(0, p.totalDueLkr - (p.waivedLkr ?? 0));

export function accountStatus(closed: boolean, owedLkr: number, paidLkr: number): AccountStatus {
  if (!closed) return "awaiting_completion";
  if (paidLkr > owedLkr) return "refund_due";
  if (paidLkr < owedLkr) return "due";
  return owedLkr === 0 ? "void" : "paid";
}

export const isClosed = (p: Pick<AccountFacts, "status">) => p.status !== "awaiting_completion";

/** Status recalculated for an environment, so sandbox money never makes a live job look paid. */
export const statusIn = (p: AccountFacts, env: PaymentEnvironment) =>
  accountStatus(isClosed(p), amountOwed(p), netPaid(p, env));

/** The stored fields that follow from the others. */
export function derivedFields(p: AccountFacts, env: PaymentEnvironment, closed = isClosed(p)) {
  const paid = netPaid(p, env);
  return {
    status: accountStatus(closed, amountOwed(p), paid),
    /** totalDueLkr − creditedLkr = what is still owed; summed for the admin totals. */
    creditedLkr: paid + Math.min(p.waivedLkr ?? 0, p.totalDueLkr),
  };
}

/** The inspection is done and its fee can no longer be waived by a technician pulling out. */
const VISIT_FEE_PAYABLE: readonly BookingStatus[] = [
  "awaiting_customer_approval",
  "quote_rejected",
  "confirmed",
  "work_in_progress",
  "completion_requested",
  "completion_disputed",
];

export type Payable = { purpose: PaymentPurpose; amountLkr: number };

/**
 * What the customer can pay now: the visit fee once the inspection is done,
 * then the rest when the job closes. Null when nothing is payable.
 */
export function payableNow(p: AccountFacts, bookingStatus: BookingStatus, env: PaymentEnvironment): Payable | null {
  const paid = netPaid(p, env);
  if (isClosed(p)) {
    const amountLkr = amountOwed(p) - paid;
    if (amountLkr <= 0) return null;
    return { purpose: bookingStatus === "cancelled" ? "visit_fee" : "final_balance", amountLkr };
  }
  if (!VISIT_FEE_PAYABLE.includes(bookingStatus)) return null;
  const amountLkr = Math.min(Math.max(0, p.visitFeeLkr - (p.waivedLkr ?? 0)), amountOwed(p)) - paid;
  return amountLkr > 0 ? { purpose: "visit_fee", amountLkr } : null;
}

/**
 * A refund first returns anything overpaid; the rest is waived, so refunding
 * poor work doesn't put the job back to "payment due".
 */
export function waivedByRefund(p: AccountFacts, env: PaymentEnvironment, refundLkr: number): number {
  const overpaid = Math.max(0, netPaid(p, env) - amountOwed(p));
  return Math.max(0, refundLkr - overpaid);
}

export type SettlementAmounts = {
  collectedLkr: number;
  commissionLkr: number;
  technicianShareLkr: number;
  /** Positive: Handy Ceylon pays the technician. Negative: the technician holds cash and owes this. */
  payoutLkr: number;
};

/** Commission in basis points (1250 = 12.5%) on everything collected for the job. */
export function settlementAmounts(onlineLkr: number, cashLkr: number, commissionBps: number): SettlementAmounts {
  const collectedLkr = onlineLkr + cashLkr;
  const commissionLkr = Math.round((collectedLkr * commissionBps) / 10_000);
  const technicianShareLkr = collectedLkr - commissionLkr;
  return { collectedLkr, commissionLkr, technicianShareLkr, payoutLkr: technicianShareLkr - cashLkr };
}
