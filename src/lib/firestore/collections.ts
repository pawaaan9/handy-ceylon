/**
 * Single source of truth for Firestore paths. Keep in sync with
 * firestore.rules and the data model in README.md.
 */
export const collections = {
  /** One collection per role; a uid's role is the collection its account lives in. */
  customers: "customers",
  technicians: "technicians",
  admins: "admins",
  technicianApplications: "technicianApplications",
  /** phoneIndex/{E.164} → { uid }; enforces one account per mobile number. */
  phoneIndex: "phoneIndex",
  serviceCategories: "serviceCategories",
  /** services/{serviceId} — top level so search and selection can span categories. */
  services: "services",
  serviceRequests: "serviceRequests",
  quotations: "quotations",
  bookings: "bookings",
  conversations: "conversations",
  /** reviews/{bookingId} — one per completed booking. */
  reviews: "reviews",
  /** reviewReports/{bookingId}_{reporterUid} */
  reviewReports: "reviewReports",
  supportCases: "supportCases",
  notifications: "notifications",
  /** payments/{bookingId} — the job's account: what is owed, paid and refunded. */
  payments: "payments",
  /** paymentAttempts/{orderId} — one online checkout each. */
  paymentAttempts: "paymentAttempts",
  /** paymentEvents/{hash} — verified provider statements, de-duplicated. */
  paymentEvents: "paymentEvents",
  refunds: "refunds",
  /** settlements/{bookingId} — technician payouts recorded by an administrator. */
  settlements: "settlements",
  /** notificationDeliveries/{id} — email (and other channels) waiting, sent or failed. */
  notificationDeliveries: "notificationDeliveries",
  messageReports: "messageReports",
  /** messageBlocks/{blockerId}_{blockedId} */
  messageBlocks: "messageBlocks",
  conversationAccessLog: "conversationAccessLog",
  rateLimits: "rateLimits",
  /** adminAuditLog/{id} — every sensitive thing an administrator did. Only ever added to. */
  adminAuditLog: "adminAuditLog",
} as const;

/** Fixed document ids inside subcollections. */
export const docIds = {
  requestPrivateDetails: "details",
} as const;

export const subcollections = {
  /** customers/{uid}/addresses/{addressId} */
  addresses: "addresses",
  /** serviceRequests/{requestId}/offers/{technicianId} */
  offers: "offers",
  /** serviceRequests/{requestId}/private/details */
  requestPrivate: "private",
  /** serviceRequests/{requestId}/history/{eventId} */
  requestHistory: "history",
  /** bookings/{bookingId}/statusHistory/{eventId} */
  statusHistory: "statusHistory",
  /** conversations/{conversationId}/messages/{messageId} */
  messages: "messages",
  /** notifications/{uid}/items/{notificationId} */
  notificationItems: "items",
  /** technicians/{uid}/calendar/{date}_{timeSlot} */
  technicianCalendar: "calendar",
  /** bookings/{bookingId}/reschedules/{rescheduleId} */
  reschedules: "reschedules",
  /** bookings/{bookingId}/completions/{completionId} */
  completions: "completions",
  /** reviews/{bookingId}/history/{eventId} */
  reviewHistory: "history",
  /** supportCases/{caseId}/events/{eventId} — what the people in the case see. */
  supportEvents: "events",
  /** supportCases/{caseId}/internal/{noteId} — administrators only. */
  supportInternal: "internal",
  /** payments/{bookingId}/ledger/{entryId} */
  ledger: "ledger",
} as const;

/** Cloud Storage paths. Keep in sync with storage.rules. */
export const storagePaths = {
  avatarPrefix: (uid: string) => `avatars/${uid}/`,
  technicianDocumentPrefix: (uid: string) => `technicianDocuments/${uid}/`,
  /** Customer-owned uploads for a request that hasn't been submitted yet. */
  requestDraftPrefix: (uid: string, submissionKey: string) => `requestMedia/${uid}/${submissionKey}/`,
  /** Server-owned copies attached to a submitted request. */
  requestMediaPrefix: (requestId: string) => `serviceRequests/${requestId}/media/`,
  /** Sender-owned uploads for a message that hasn't been sent yet. */
  messageDraftPrefix: (uid: string, clientKey: string) => `messageDrafts/${uid}/${clientKey}/`,
  /** Server-owned files of a sent message. */
  messageMediaPrefix: (conversationId: string, messageId: string) => `conversations/${conversationId}/${messageId}/`,
  /** Sender-owned uploads for a completion request or support case that hasn't been sent yet. */
  evidenceDraftPrefix: (uid: string, submissionKey: string) => `evidenceDrafts/${uid}/${submissionKey}/`,
  /** Server-owned photos of a completion request. */
  completionMediaPrefix: (bookingId: string, completionId: string) => `completionMedia/${bookingId}/${completionId}/`,
  /** Server-owned files of one support case entry. */
  supportMediaPrefix: (eventId: string) => `supportMedia/${eventId}/`,
  /** Server-owned category pictures. */
  catalogueImagePrefix: (categoryId: string, imageId: string) => `catalogueImages/${categoryId}/${imageId}/`,
} as const;

import type { UserRole } from "@/features/auth/roles";

export const roleCollections = {
  customer: collections.customers,
  technician: collections.technicians,
  admin: collections.admins,
} as const satisfies Record<UserRole, string>;

/** Rejects anything outside the caller's own folder (no traversal, no other users). */
export function isOwnedPath(path: string, prefix: string): boolean {
  return (
    path.startsWith(prefix) &&
    path.length > prefix.length &&
    !path.includes("..") &&
    !path.slice(prefix.length).includes("/")
  );
}
