import { z } from "zod";

import { uploadsSchema, type AttachmentView } from "@/features/attachments/types";
import { bookingIdSchema } from "@/features/bookings/schemas";
import type { BookingStatus } from "@/features/bookings/types";

import {
  MAX_SUPPORT_FILES,
  adminResolutions,
  supportCategories,
  type CaseKind,
  type CaseResolution,
  type CaseStatus,
  type SupportCategory,
  type SupportEventType,
} from "./types";

export const caseIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid case");
export const caseEventIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid entry");
const submissionKey = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "Invalid submission");
const text = (min: number, max: number, message: string) =>
  z.string().trim().min(min, message).max(max, `Keep it under ${max.toLocaleString("en-LK")} characters`);

export const openCaseSchema = z.object({
  bookingId: bookingIdSchema,
  category: z.enum(supportCategories, "Choose what this is about"),
  description: text(20, 2000, "Describe what happened (at least 20 characters)"),
  attachments: uploadsSchema(MAX_SUPPORT_FILES),
  submissionKey,
});
export type OpenCaseInput = z.output<typeof openCaseSchema>;

export const caseOnlySchema = z.object({ caseId: caseIdSchema });

export const replySchema = z.object({
  caseId: caseIdSchema,
  body: text(2, 2000, "Write a message"),
  attachments: uploadsSchema(MAX_SUPPORT_FILES),
  submissionKey,
});
export type ReplyInput = z.output<typeof replySchema>;

export const adminReplySchema = z.object({
  caseId: caseIdSchema,
  body: text(2, 2000, "Write a message"),
  /** What happens next. */
  next: z.enum(["investigating", "waiting_for_customer"], "Choose what happens next"),
  submissionKey,
});
export type AdminReplyInput = z.output<typeof adminReplySchema>;

export const internalNoteSchema = z.object({ caseId: caseIdSchema, body: text(2, 2000, "Write a note"), submissionKey });
export type InternalNoteInput = z.output<typeof internalNoteSchema>;

export const resolveCaseSchema = z.object({
  caseId: caseIdSchema,
  resolution: z.enum(adminResolutions, "Choose the outcome"),
  note: text(10, 500, "Explain the outcome (at least 10 characters)"),
});
export type ResolveCaseInput = z.output<typeof resolveCaseSchema>;

export const reopenCaseSchema = z.object({ caseId: caseIdSchema, reason: text(5, 500, "Give a reason (at least 5 characters)") });

// ── Views ───────────────────────────────────────────────────────────────────

export type CaseSummaryView = {
  id: string;
  kind: CaseKind;
  category: SupportCategory;
  status: CaseStatus;
  title: string;
  bookingId: string;
  resolution: CaseResolution | null;
  createdAt: string;
  updatedAt: string;
};

export type CaseEventView = {
  id: string;
  type: SupportEventType;
  by: "you" | "customer" | "technician" | "support";
  from: CaseStatus | null;
  to: CaseStatus | null;
  body: string | null;
  attachments: AttachmentView[];
  at: string;
};

/** What the customer (or, in a completion dispute, the technician) sees. */
export type CaseView = CaseSummaryView & {
  description: string;
  bookingStatus: BookingStatus | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  events: CaseEventView[];
  allowed: { reply: boolean; withdraw: boolean };
};

export type InternalNoteView = { id: string; type: "note" | "assigned" | "refund" | "adjustment"; adminName: string; body: string; at: string };

/** The administrators' view: the same case plus everything the others never receive. */
export type AdminCaseView = CaseView & {
  customer: { uid: string; name: string };
  technician: { uid: string; name: string };
  assignedTo: { uid: string; name: string } | null;
  internal: InternalNoteView[];
};
