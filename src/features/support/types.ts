import type { Transition } from "@/lib/state-machine";

/** What a customer's report is about. */
export const supportCategories = ["booking", "work", "payment", "technician", "other"] as const;
export type SupportCategory = (typeof supportCategories)[number];
export const supportCategoryLabels: Record<SupportCategory, string> = {
  booking: "The booking or visit",
  work: "The work or its quality",
  payment: "A payment, charge or refund",
  technician: "The technician's behaviour",
  other: "Something else",
};

/**
 * report — the customer writes to Handy Ceylon; the technician isn't told.
 * completion_dispute — the customer didn't agree the job was finished; the
 * technician sees it and can answer, because they have to put it right.
 */
export const caseKinds = ["report", "completion_dispute"] as const;
export type CaseKind = (typeof caseKinds)[number];

/** supportCases/{id}.status */
export const caseStatuses = ["open", "investigating", "waiting_for_customer", "resolved"] as const;
export type CaseStatus = (typeof caseStatuses)[number];
export const openCaseStatuses: readonly CaseStatus[] = ["open", "investigating", "waiting_for_customer"];
export const caseStatusLabels: Record<CaseStatus, string> = {
  open: "Received",
  investigating: "Being looked into",
  waiting_for_customer: "Waiting for the customer",
  resolved: "Resolved",
};

export const caseTransitions: readonly Transition<CaseStatus>[] = [
  { from: "open", to: "investigating", actors: ["admin"] },
  { from: "open", to: "waiting_for_customer", actors: ["admin"] },
  { from: "investigating", to: "waiting_for_customer", actors: ["admin"] },
  { from: "waiting_for_customer", to: "investigating", actors: ["admin", "customer"] }, // the customer answered
  // The customer withdraws a report, or confirms the job after all.
  { from: "open", to: "resolved", actors: ["admin", "customer"] },
  { from: "investigating", to: "resolved", actors: ["admin", "customer"] },
  { from: "waiting_for_customer", to: "resolved", actors: ["admin", "customer"] },
  { from: "resolved", to: "investigating", actors: ["admin"] },
];

/** How a case ended. */
export const caseResolutions = [
  "refunded",
  "price_reduced",
  "put_right",
  "advice",
  "no_action",
  // Recorded by what happened to the job or by the customer, never chosen by an administrator.
  "customer_confirmed",
  "job_completed",
  "job_cancelled",
  "withdrawn",
] as const;
export type CaseResolution = (typeof caseResolutions)[number];
export const caseResolutionLabels: Record<CaseResolution, string> = {
  refunded: "Refunded",
  price_reduced: "Price reduced",
  put_right: "The technician put it right",
  advice: "Answered",
  no_action: "No action needed",
  customer_confirmed: "The customer confirmed the job",
  job_completed: "Handy Ceylon decided the job is complete",
  job_cancelled: "The job was cancelled",
  withdrawn: "Withdrawn by the customer",
};
export const adminResolutions = ["refunded", "price_reduced", "put_right", "advice", "no_action"] as const;
export type AdminResolution = (typeof adminResolutions)[number];

export const supportEventTypes = ["opened", "message", "status", "completion", "refund", "adjustment", "resolved", "reopened"] as const;
export type SupportEventType = (typeof supportEventTypes)[number];

export const MAX_SUPPORT_FILES = 5;

export const supportLimits = {
  cases: [{ name: "day", limit: 5, windowMs: 86_400_000 }],
  replies: [
    { name: "minute", limit: 5, windowMs: 60_000 },
    { name: "day", limit: 50, windowMs: 86_400_000 },
  ],
} as const;
