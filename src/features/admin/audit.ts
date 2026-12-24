/**
 * Every administrator action worth answering for later, and how it reads in
 * the audit log. Shared by the server (which writes entries) and the pages.
 */
export const auditGroupLabels = {
  technicians: "Technicians",
  jobs: "Requests and jobs",
  money: "Money",
  support: "Support cases",
  moderation: "Reviews and messages",
  catalogue: "Service catalogue",
  privacy: "Private information",
  access: "Admin access",
} as const;
export type AuditGroup = keyof typeof auditGroupLabels;
export const auditGroups = Object.keys(auditGroupLabels) as AuditGroup[];

const actions = {
  application_under_review: ["technicians", "Started reviewing an application"],
  application_info_requested: ["technicians", "Asked an applicant for more"],
  application_approved: ["technicians", "Approved a technician"],
  application_rejected: ["technicians", "Rejected an application"],
  technician_suspended: ["technicians", "Suspended a technician"],
  technician_reactivated: ["technicians", "Reactivated a technician"],

  request_cancelled: ["jobs", "Cancelled a request"],
  job_cancelled: ["jobs", "Cancelled a job"],
  job_completed: ["jobs", "Decided a job is complete"],
  job_sent_back: ["jobs", "Sent a job back for more work"],

  refund_issued: ["money", "Approved a refund"],
  refund_confirmed: ["money", "Refund made"],
  refund_failed: ["money", "Refund not made"],
  refund_unclear: ["money", "Refund needs checking"],
  refund_rejected: ["money", "Declined a refund request"],
  price_reduced: ["money", "Reduced a price"],
  settlement_recorded: ["money", "Recorded a settlement"],
  payment_checked: ["money", "Checked a flagged payment"],

  case_resolved: ["support", "Resolved a support case"],
  case_reopened: ["support", "Reopened a support case"],

  review_hidden: ["moderation", "Took down a review"],
  review_restored: ["moderation", "Restored a review"],
  review_kept: ["moderation", "Kept a reported review"],
  report_decided: ["moderation", "Decided a message report"],

  category_created: ["catalogue", "Created a category"],
  category_updated: ["catalogue", "Edited a category"],
  category_activated: ["catalogue", "Made a category live"],
  category_deactivated: ["catalogue", "Hid a category"],
  service_created: ["catalogue", "Created a service"],
  service_updated: ["catalogue", "Edited a service"],
  service_activated: ["catalogue", "Made a service live"],
  service_deactivated: ["catalogue", "Hid a service"],

  contact_viewed: ["privacy", "Viewed contact details"],
  document_viewed: ["privacy", "Opened a technician's document"],
  conversation_viewed: ["privacy", "Read a reported conversation"],
  report_exported: ["privacy", "Exported a report"],

  admin_granted: ["access", "Granted administrator access"],
  admin_revoked: ["access", "Removed administrator access"],
} as const satisfies Record<string, readonly [AuditGroup, string]>;

export type AuditAction = keyof typeof actions;
export const auditActions = Object.keys(actions) as AuditAction[];
export const auditActionLabel = (action: AuditAction): string => actions[action]?.[1] ?? action;
export const auditActionGroup = (action: AuditAction): AuditGroup | null => actions[action]?.[0] ?? null;

export type AuditTargetType =
  | "application"
  | "technician"
  | "customer"
  | "request"
  | "booking"
  | "support_case"
  | "review"
  | "message_report"
  | "category"
  | "service"
  | "report"
  | "admin";

export const auditTargetLabels: Record<AuditTargetType, string> = {
  application: "Application",
  technician: "Technician",
  customer: "Customer",
  request: "Request",
  booking: "Job",
  support_case: "Support case",
  review: "Review",
  message_report: "Message report",
  category: "Category",
  service: "Service",
  report: "Report",
  admin: "Administrator",
};

/** One value before and after. `from` is null when there was nothing to replace. */
export type AuditChange = { field: string; from: string | null; to: string | null };

/** What an edit really changed, as text. Unchanged fields are left out. */
export function describeChanges<T extends Record<string, unknown>>(labels: { [K in keyof T]?: string }, before: Partial<T> | null, after: Partial<T>): AuditChange[] {
  return Object.entries(labels as Record<string, string>).flatMap(([key, field]) => {
    if (!(key in after)) return [];
    const from = before ? asText(before[key]) : null;
    const to = asText(after[key]);
    return from === to ? [] : [{ field, from, to }];
  });
}

function asText(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? value.map(String).join("; ") : null;
  return String(value);
}

export type AuditFilters = { group: AuditGroup | null; adminId: string | null; target: string | null };

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || null;
const recordId = /^[A-Za-z0-9_-]{1,128}$/;

/** Filters from the URL. Anything unrecognised is ignored, so an edited link still works. */
export function parseAuditFilters(params: Params): AuditFilters {
  const group = one(params.group);
  const adminId = one(params.admin);
  const target = one(params.record);
  return {
    group: auditGroups.find((g) => g === group) ?? null,
    adminId: adminId && recordId.test(adminId) ? adminId : null,
    target: target && recordId.test(target) ? target : null,
  };
}
