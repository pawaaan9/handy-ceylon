import { z } from "zod";

import { bookingIdSchema } from "@/features/bookings/schemas";

const id = (message: string) => z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, message);
export const orderIdSchema = id("Invalid payment");
const refundId = id("Invalid refund");
const caseId = id("Invalid case");
const submissionKey = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "Invalid submission");
const reason = z.string().trim().min(5, "Give a reason (at least 5 characters)").max(500, "Keep it under 500 characters");
const note = z
  .string()
  .trim()
  .max(500, "Keep it under 500 characters")
  .optional()
  .transform((v) => v || null);
const reference = z.string().trim().min(3, "Enter the reference").max(80, "Keep it under 80 characters");
const amountLkr = z.coerce
  .number<string | number>({ error: "Enter an amount in rupees" })
  .int("Use whole rupees, without cents")
  .min(1, "Enter an amount above zero")
  .max(10_000_000, "That amount is too large");

/**
 * The amount shown to the customer when they pressed Pay. It is only compared
 * with the server's own figure — it never sets what is charged.
 */
export const startCheckoutSchema = z.object({ bookingId: bookingIdSchema, expectedAmountLkr: amountLkr });
export const orderOnlySchema = z.object({ orderId: orderIdSchema });
export const simulatePaymentSchema = z.object({
  orderId: orderIdSchema,
  outcome: z.enum(["successful", "failed", "cancelled", "pending"]),
});

export const reportCashSchema = z.object({ bookingId: bookingIdSchema, amountLkr });
/** `reportId` is the cash report the person was shown: a newer one, for another amount, needs its own answer. */
export const respondCashSchema = z
  .object({ bookingId: bookingIdSchema, reportId: id("Invalid cash report"), decision: z.enum(["confirm", "dispute", "withdraw"]), note })
  .superRefine((v, ctx) => {
    if (v.decision === "dispute" && (v.note ?? "").length < 5) {
      ctx.addIssue({ code: "custom", path: ["note"], message: "Tell us what happened (at least 5 characters)" });
    }
  });

export const requestRefundSchema = z.object({ bookingId: bookingIdSchema, reason });
export const issueRefundSchema = z.object({
  attemptId: orderIdSchema,
  amountLkr,
  reason,
  submissionKey,
  /** The customer's request this answers, if any. */
  requestId: refundId.optional(),
  /** The support case this was decided in, if any. */
  caseId: caseId.optional(),
});
/** Lowers what the customer still owes. Always decided in a support case. */
export const reducePriceSchema = z.object({ bookingId: bookingIdSchema, caseId, amountLkr, reason, submissionKey });
export const rejectRefundSchema = z.object({ refundId, reason });
export const resolveRefundSchema = z
  .object({ refundId, outcome: z.enum(["completed", "failed"]), reference: z.string().trim().max(80).optional(), note })
  .superRefine((v, ctx) => {
    if (v.outcome === "completed" && (v.reference ?? "").length < 3) {
      ctx.addIssue({ code: "custom", path: ["reference"], message: "Enter PayHere's refund reference" });
    }
  });
export const recordSettlementSchema = z.object({
  bookingId: bookingIdSchema,
  expectedPayoutLkr: z.coerce.number<string | number>().int(),
  reference,
  note,
});
export const resolveReviewSchema = z.object({ attemptId: orderIdSchema, reason });

export type StartCheckoutInput = z.output<typeof startCheckoutSchema>;
export type RespondCashInput = z.output<typeof respondCashSchema>;
export type ReducePriceInput = z.output<typeof reducePriceSchema>;
export type IssueRefundInput = z.output<typeof issueRefundSchema>;
export type ResolveRefundInput = z.output<typeof resolveRefundSchema>;
export type RecordSettlementInput = z.output<typeof recordSettlementSchema>;
