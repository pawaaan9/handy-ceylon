export const MAX_MESSAGE_LENGTH = 2000;

// ── Attachments ─────────────────────────────────────────────────────────────

/** Approved file types. Anything that can run or hide a script (SVG, HTML, Office files) is left out. */
export const messageAttachmentTypes = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export type MessageAttachmentType = (typeof messageAttachmentTypes)[number];
export const MAX_MESSAGE_ATTACHMENTS = 3;
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export const isApprovedType = (type: string): type is MessageAttachmentType =>
  (messageAttachmentTypes as readonly string[]).includes(type);
export const isImageType = (type: string) => type.startsWith("image/");

/** Why a file can't be attached, or null. Used in the browser and again on the server. */
export function attachmentProblem(file: { type: string; size: number }): string | null {
  if (!isApprovedType(file.type)) return "Attach JPG, PNG or WebP photos, or PDF files.";
  if (file.size <= 0) return "This file is empty.";
  if (file.size > MAX_ATTACHMENT_BYTES) return "Files must be 10 MB or smaller.";
  return null;
}

/** The type a file's first bytes show, whatever its name or declared type says. */
export function sniffAttachmentType(bytes: Uint8Array): MessageAttachmentType | null {
  const starts = (offset: number, ...values: number[]) => values.every((v, i) => bytes[offset + i] === v);
  if (starts(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (starts(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  return null;
}

export const attachmentExtensions: Record<MessageAttachmentType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

// ── Who may write, and when ─────────────────────────────────────────────────

/** Questions about finished work are common, so a thread stays open this long after the job ends. */
export const MESSAGE_DAYS_AFTER_JOB = 14;

export const messageLimits = {
  /** Per sender, across all their conversations. */
  messages: [
    { name: "minute", limit: 15, windowMs: 60_000 },
    { name: "day", limit: 300, windowMs: 86_400_000 },
  ],
  reports: [{ name: "day", limit: 10, windowMs: 86_400_000 }],
} as const;

/** Why the viewer can't write right now, in words they can act on; null when they can. */
export type PostingState = { canPost: true } | { canPost: false; reason: string };

// ── Reports ─────────────────────────────────────────────────────────────────

export const reportReasons = ["abusive", "scam", "off_platform", "spam", "privacy", "other"] as const;
export type ReportReason = (typeof reportReasons)[number];
export const reportReasonLabels: Record<ReportReason, string> = {
  abusive: "Abusive or threatening messages",
  scam: "Scam or dishonest behaviour",
  off_platform: "Asked to pay or deal outside Handy Ceylon",
  spam: "Spam or unrelated messages",
  privacy: "Misused my personal details",
  other: "Something else",
};

export const reportDecisions = ["no_action", "close_conversation"] as const;
export type ReportDecision = (typeof reportDecisions)[number];
export const reportDecisionLabels: Record<ReportDecision, string> = {
  no_action: "No action — messages stay open",
  close_conversation: "Stop messages in this conversation",
};
