export const MAX_MESSAGE_LENGTH = 2000;
export const MAX_MESSAGE_ATTACHMENTS = 3;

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
