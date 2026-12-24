import type { Transition } from "@/lib/state-machine";

/** Where money moved: "live" is real; "sandbox" (PayHere's) and "test" (built in) never are. */
export const paymentEnvironments = ["test", "sandbox", "live"] as const;
export type PaymentEnvironment = (typeof paymentEnvironments)[number];

/** payments/{bookingId}.status — the job's account as a whole. */
export const accountStatuses = ["due", "refund_due", "awaiting_completion", "paid", "void"] as const;
export type AccountStatus = (typeof accountStatuses)[number];

export const accountStatusLabels: Record<AccountStatus, string> = {
  awaiting_completion: "Job in progress",
  due: "Payment due",
  paid: "Paid in full",
  refund_due: "Refund owed",
  void: "Nothing owed",
};

/** What one online payment is for. No deposit is taken: customers never pay before an inspection. */
export const paymentPurposes = ["visit_fee", "final_balance"] as const;
export type PaymentPurpose = (typeof paymentPurposes)[number];
export const paymentPurposeLabels: Record<PaymentPurpose, string> = {
  visit_fee: "Visit / inspection fee",
  final_balance: "Final balance",
};

/** paymentAttempts/{orderId}.status — one checkout with the payment provider. */
export const attemptStatuses = [
  "pending",
  "successful",
  "failed",
  "cancelled",
  "partially_refunded",
  "refunded",
  "charged_back",
] as const;
export type AttemptStatus = (typeof attemptStatuses)[number];

export const attemptStatusLabels: Record<AttemptStatus, string> = {
  pending: "Waiting for confirmation",
  successful: "Paid",
  failed: "Failed",
  cancelled: "Cancelled",
  partially_refunded: "Partly refunded",
  refunded: "Refunded",
  charged_back: "Reversed by the bank",
};

/**
 * Only the server moves an attempt, and only on the provider's verified word
 * ("system") or an administrator's refund. A failed or abandoned checkout can
 * still succeed later (the customer retried on the provider's page), so that
 * money is recorded instead of being lost.
 */
export const attemptTransitions: readonly Transition<AttemptStatus>[] = [
  { from: "pending", to: "successful", actors: ["system"] },
  { from: "pending", to: "failed", actors: ["system"] },
  { from: "pending", to: "cancelled", actors: ["system"] },
  { from: "failed", to: "successful", actors: ["system"] },
  { from: "cancelled", to: "successful", actors: ["system"] },
  { from: "successful", to: "partially_refunded", actors: ["admin"] },
  { from: "successful", to: "refunded", actors: ["admin"] },
  { from: "partially_refunded", to: "partially_refunded", actors: ["admin"] },
  { from: "partially_refunded", to: "refunded", actors: ["admin"] },
  { from: "successful", to: "charged_back", actors: ["system"] },
  { from: "partially_refunded", to: "charged_back", actors: ["system"] },
];

/** refunds/{refundId}.status */
export const refundStatuses = ["requested", "processing", "needs_review", "completed", "failed", "rejected"] as const;
export type RefundStatus = (typeof refundStatuses)[number];

export const refundStatusLabels: Record<RefundStatus, string> = {
  requested: "Requested",
  processing: "Being processed",
  needs_review: "Needs checking",
  completed: "Refunded",
  failed: "Failed",
  rejected: "Declined",
};

export const refundTransitions: readonly Transition<RefundStatus>[] = [
  { from: "requested", to: "processing", actors: ["admin"] },
  { from: "requested", to: "rejected", actors: ["admin"] },
  { from: "processing", to: "completed", actors: ["admin"] },
  { from: "processing", to: "failed", actors: ["admin"] },
  // The provider didn't give a clear answer: an administrator checks before anything is retried.
  { from: "processing", to: "needs_review", actors: ["system"] },
  { from: "needs_review", to: "completed", actors: ["admin"] },
  { from: "needs_review", to: "failed", actors: ["admin"] },
];

/** payments/{bookingId}/ledger entries. Append-only. */
export const ledgerTypes = [
  "online_payment",
  "cash_payment",
  "refund",
  "chargeback",
  "cash_disputed",
  "adjustment",
  "settlement",
] as const;
export type LedgerType = (typeof ledgerTypes)[number];

export const ledgerTypeLabels: Record<LedgerType, string> = {
  online_payment: "Online payment",
  cash_payment: "Cash payment",
  refund: "Refund",
  chargeback: "Payment reversed by the bank",
  cash_disputed: "Cash payment not confirmed",
  adjustment: "Price reduced by Handy Ceylon",
  settlement: "Settled with the technician",
};

export type SettlementState = "not_ready" | "commission_unset" | "pending" | "settled";
export const settlementStateLabels: Record<SettlementState, string> = {
  not_ready: "Not ready",
  commission_unset: "Commission not set",
  pending: "Pending settlement",
  settled: "Settled",
};
