import { z } from "zod";

import {
  MAX_MESSAGE_ATTACHMENTS,
  MAX_MESSAGE_LENGTH,
  reportDecisions,
  reportReasons,
  type MessageAttachmentType,
  type PostingState,
  type ReportDecision,
  type ReportReason,
} from "./types";

export const conversationIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/, "Invalid conversation");
export const messageIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid message");
export const reportIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid report");

export const sendMessageSchema = z
  .object({
    conversationId: conversationIdSchema,
    /** Per-message key so a retried send doesn't post twice. Also names the upload folder. */
    clientKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "Invalid message"),
    body: z.string().trim().max(MAX_MESSAGE_LENGTH, `Keep messages under ${MAX_MESSAGE_LENGTH} characters`),
    /** Uploads in the sender's own draft folder. Type and size are read from storage, not from here. */
    attachments: z
      .array(z.object({ storagePath: z.string().min(1).max(400), name: z.string().trim().min(1).max(120) }))
      .max(MAX_MESSAGE_ATTACHMENTS, `Attach up to ${MAX_MESSAGE_ATTACHMENTS} files`)
      .default([]),
  })
  .refine((m) => m.body.length > 0 || m.attachments.length > 0, { message: "Write a message", path: ["body"] });
export type SendMessageInput = z.output<typeof sendMessageSchema>;

export const conversationOnlySchema = z.object({ conversationId: conversationIdSchema });

export const setBlockSchema = z.object({ conversationId: conversationIdSchema, blocked: z.boolean() });

export const reportConversationSchema = z.object({
  conversationId: conversationIdSchema,
  reason: z.enum(reportReasons, "Choose a reason"),
  details: z
    .string()
    .trim()
    .max(1000, "Keep this under 1,000 characters")
    .default("")
    .transform((v) => v || null),
});
export type ReportConversationInput = z.output<typeof reportConversationSchema>;

export const decideReportSchema = z.object({
  reportId: reportIdSchema,
  decision: z.enum(reportDecisions, "Choose a decision"),
  note: z.string().trim().min(3, "Explain the decision").max(500, "Keep this under 500 characters"),
});
export type DecideReportInput = z.output<typeof decideReportSchema>;

// ── Views ───────────────────────────────────────────────────────────────────

export type MessageAttachmentView = {
  name: string;
  contentType: MessageAttachmentType;
  sizeBytes: number;
  /** A path in this app that checks access before sending the file. */
  href: string;
};

export type MessageView = {
  id: string;
  mine: boolean;
  sender: "customer" | "technician";
  body: string;
  attachments: MessageAttachmentView[];
  at: string;
};

export type ConversationView = {
  id: string;
  viewerUid: string;
  viewerRole: "customer" | "technician";
  messages: MessageView[];
  /** Whether this person can write now, and if not, why. */
  posting: PostingState;
  blockedByMe: boolean;
  /** Messages have arrived since this person last looked. */
  unread: boolean;
  /** This person already reported the conversation and it hasn't been decided. */
  reported: boolean;
};

export type MessageReportView = {
  id: string;
  conversationId: string;
  requestId: string;
  bookingId: string | null;
  reporterId: string;
  reporterRole: "customer" | "technician";
  reportedId: string;
  reason: ReportReason;
  details: string | null;
  status: "open" | "resolved";
  decision: ReportDecision | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
};
