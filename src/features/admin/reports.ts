import { z } from "zod";

import { customRange } from "@/lib/date-range";

/** The CSV files administrators can export, and what is in each. */
export const reportKinds = ["transactions", "refunds", "settlements"] as const;
export type ReportKind = (typeof reportKinds)[number];

export const reportLabels: Record<ReportKind, string> = {
  transactions: "Transactions",
  refunds: "Refunds",
  settlements: "Settlements",
};

export const reportDescriptions: Record<ReportKind, string> = {
  transactions: "Every payment, refund, reversal, price reduction and settlement recorded between the dates.",
  refunds: "Refunds asked for between the dates, with where each one stands now.",
  settlements: "Jobs settled between the dates: what was collected, the commission, and what the technician earned.",
};

/** Everything is counted or nothing is: a longer list is refused, never cut short. */
export const MAX_REPORT_ROWS = 5_000;

export const exportReportSchema = z
  .object({
    from: z.string(),
    to: z.string(),
    reason: z.string().trim().min(5, "Say what the export is for").max(300, "Use 300 characters or fewer"),
  })
  .transform(({ from, to, reason }, ctx) => {
    const range = customRange(from, to);
    if ("start" in range) return { range, reason };
    ctx.addIssue({ code: "custom", path: ["from"], message: range.problem });
    return z.NEVER;
  });
