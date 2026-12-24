/** What a notification is about. Older documents only use some of these. */
export const notificationTypes = [
  "request_submitted",
  "request_cancelled",
  "request_offer",
  "technician_accepted",
  "quotation_received",
  "quotation_revised",
  "quotation_decided",
  "visit_confirmed",
  "visit_rescheduled",
  "booking_status",
  "booking_cancelled",
  "completion_requested",
  "completion_disputed",
  "support",
  "payment",
  "payment_failed",
  "refund",
  "message",
  "review_received",
  "account",
  "admin_alert",
] as const;
export type NotificationType = (typeof notificationTypes)[number];

/** The record a notification points to. */
export const entityTypes = [
  "request",
  "booking",
  "conversation",
  "application",
  "technician",
  "message_report",
  "support_case",
  "review",
] as const;
export type NotificationEntity = { type: (typeof entityTypes)[number]; id: string };

/**
 * Types also sent outside the app when a channel is configured. Messages are
 * in-app only: one email per chat message would be noise.
 */
export const isDeliverable = (type: NotificationType) => type !== "message";

// ── Outside channels ────────────────────────────────────────────────────────

export const channelNames = ["email", "sms", "whatsapp", "push"] as const;
export type ChannelName = (typeof channelNames)[number];
export const channelLabels: Record<ChannelName, string> = {
  email: "Email",
  sms: "SMS",
  whatsapp: "WhatsApp",
  push: "Push notifications",
};

/**
 * queued  → waiting for its first try or a retry
 * sending → claimed by one worker
 * sent    → the provider accepted it (not proof that it reached an inbox)
 * failed  → the provider refused it, or every retry failed
 * skipped → never handed to a provider (no verified address, account disabled, too old)
 */
export const deliveryStatuses = ["queued", "sending", "sent", "failed", "skipped"] as const;
export type DeliveryStatus = (typeof deliveryStatuses)[number];
export const deliveryStatusLabels: Record<DeliveryStatus, string> = {
  queued: "Waiting",
  sending: "Sending",
  sent: "Accepted by provider",
  failed: "Failed",
  skipped: "Not sent",
};

/** Unread counts above this are shown as "99+". */
export const MAX_SHOWN_UNREAD = 99;
export const formatUnread = (count: number) => (count > MAX_SHOWN_UNREAD ? `${MAX_SHOWN_UNREAD}+` : String(count));
