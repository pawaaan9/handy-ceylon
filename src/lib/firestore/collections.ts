/**
 * Single source of truth for Firestore paths. Keep in sync with
 * firestore.rules and docs/ARCHITECTURE.md.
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
  reviews: "reviews",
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
} as const;

import type { UserRole } from "@/features/auth/roles";

export const roleCollections = {
  customer: collections.customers,
  technician: collections.technicians,
  admin: collections.admins,
} as const satisfies Record<UserRole, string>;
