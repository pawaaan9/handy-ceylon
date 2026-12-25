import type { Locale } from "@/i18n/config";
import type { AccountStatus, UserRole } from "@/features/auth/roles";
import type { AuditAction, AuditChange, AuditTargetType } from "@/features/admin/audit";

import type {
  BookingMode,
  BookingStatus,
  CompletionStatus,
  OfferStatus,
  QuotationLineKind,
  QuotationStatus,
  ServiceRequestStatus,
} from "@/features/bookings/types";
import type { sriLankaDistricts } from "@/features/bookings/schemas";
import type { QuotationDifferences } from "@/features/bookings/quotation";
import type { RescheduleStatus } from "@/features/bookings/reschedule";
import type { CompletionPhotoKind, VisitSlot } from "@/features/bookings/schemas";
import type {
  AttachmentKind,
  StoredCancellationReason,
  PreferredSchedule,
  Urgency,
} from "@/features/requests/types";
import type { TimeSlot } from "@/features/requests/types";
import type { AttachmentType } from "@/features/attachments/types";
import type { Rating, ReviewReportReason, ReviewStatus } from "@/features/reviews/types";
import type { CaseKind, CaseResolution, CaseStatus, SupportCategory, SupportEventType } from "@/features/support/types";
import type { ReportDecision, ReportReason } from "@/features/messages/types";
import type { ChannelName, DeliveryStatus, NotificationEntity, NotificationType } from "@/features/notifications/types";
import type {
  AccountStatus as PaymentAccountStatus,
  AttemptStatus,
  LedgerType,
  PaymentEnvironment,
  PaymentPurpose,
  RefundStatus,
} from "@/features/payments/types";
import type {
  Certification,
  Language,
  TechnicianApplicationStatus,
  VerificationStatus,
  Weekday,
} from "@/features/technicians/types";

/**
 * Firestore document shapes. Field-level write ownership is noted per field:
 *   [server]  — written only via the Admin SDK (rules deny client writes)
 *   [owner]   — the document owner may update it directly (rules enforce the field list)
 * Full relationships and rules: README.md.
 */

/** Works for both the web SDK and Admin SDK Timestamp classes. */
export type Timestamp = { toDate(): Date; toMillis(): number };
export type District = (typeof sriLankaDistricts)[number];
/** Whole Sri Lankan rupees, always an integer. */
export type Lkr = number;

export type GeoLocation = { lat: number; lng: number; geohash: string };

/** customers/{uid}/addresses/{addressId} — written only by the server. */
export type AddressDoc = {
  label: string;
  recipientName: string;
  contactNumber: string; // E.164 (+94…)
  houseOrBuilding: string;
  street: string;
  city: string;
  district: District;
  postalCode: string | null;
  directions: string | null;
  location: { lat: number; lng: number } | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

/**
 * Copy of an address stored on a service request when it is created, so the
 * request keeps working even if the customer later edits or deletes the
 * saved address.
 */
export type AddressSnapshot = Omit<AddressDoc, "createdAt" | "updatedAt"> & { addressId: string };

/**
 * Fields shared by every account document. Each role has its own collection
 * (customers, technicians, admins); all are written only by the server.
 * Email verification is NOT mirrored here — read it from Firebase Auth.
 */
export type AccountBase = {
  uid: string;
  accountStatus: AccountStatus;
  displayName: string;
  email: string | null; // null for mobile-only sign-ups until they link an email
  phoneNumber: string | null; // E.164; unique via phoneIndex
  photoURL: string | null; // download URL of avatars/{uid}/*, set by the server
  photoPath: string | null;
  /** The language chosen in settings, also used for emails. Missing on accounts from before there was a choice. */
  language?: Locale;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

/** customers/{uid} — every public sign-up starts here. */
export type CustomerDoc = AccountBase & {
  phoneNumber: string;
  defaultAddressId: string | null; // → ./addresses/{addressId}
  termsAcceptedAt: Timestamp;
};

/** admins/{uid} — created only by scripts/grant-admin.mjs. */
export type AdminDoc = AccountBase & {
  grantedAt: Timestamp;
  grantedBy: string; // "grant-admin-script"
};

/** phoneIndex/{E.164} — server-only uniqueness index. */
export type PhoneIndexDoc = { uid: string; createdAt: Timestamp };

/** technicianApplications/{uid} — one per applicant; written only by the server. */
export type TechnicianApplicationDoc = {
  uid: string;
  displayName: string;
  email: string;
  phoneNumber: string;
  photoURL: string;
  professionalIntroduction: string;
  yearsOfExperience: number;
  serviceCategoryIds: string[];
  skills: string[];
  qualifications: string | null;
  serviceAreas: District[];
  district: District;
  city: string;
  qualificationDocumentPaths: string[]; // Storage: technicianDocuments/{uid}/...
  applicationStatus: TechnicianApplicationStatus;
  submissionCount: number;
  submittedAt: Timestamp;
  reviewedAt: Timestamp | null;
  reviewedBy: string | null; // admin uid
  rejectionReason: string | null;
  /** What an administrator asked the applicant to add (status "info_requested"). */
  requestedInformation?: string | null;
  updatedAt: Timestamp;
};

/**
 * technicians/{uid} — created when an admin approves an application. Holds the
 * account and the professional profile; private (owner + admin). Public
 * technician details are served by the server with contact fields removed.
 * The approved person's customers/{uid} document is kept (addresses etc.).
 *
 * Every field is written by the server. [self] fields change only through the
 * technician's own validated Server Actions; [admin] fields only through an
 * administrator's. Optional fields were added in Phase 7 — older profiles
 * read them as "not set".
 */
export type TechnicianDoc = AccountBase & {
  phoneNumber: string;
  bio: string; // [self]
  categoryIds: string[]; // [self] → serviceCategories (active ones only)
  /** [self] Specific services per category; a category with no entry covers all of its services. */
  servicesByCategory?: Record<string, string[]>;
  serviceDistricts: District[]; // [self]
  skills: string[]; // [self]
  yearsOfExperience: number; // [self]
  district: District; // [self] home base
  city: string; // [self]
  languages?: Language[]; // [self]
  qualifications?: string | null; // [self]
  certifications?: Certification[]; // [self] as stated by the technician, not verified
  /** [self] Extra private documents (technicianDocuments/{uid}/…); application documents stay on the application. */
  documentPaths?: string[];
  /** [self] Days and hours the technician takes visits; unset = no restriction. */
  workingDays?: Weekday[];
  workingHours?: { start: string; end: string } | null; // "08:00"–"17:00", Asia/Colombo
  unavailableDates?: string[]; // [self] YYYY-MM-DD days off
  travelRadiusKm?: number | null; // [self] how far from home base they travel
  baseVisitFeeLkr?: Lkr | null; // [self] usual visit / inspection fee, pre-filled in offers
  availability: "online" | "offline"; // [self] online = taking urgent jobs now
  baseLocation?: GeoLocation; // [server] used for nearby matching
  verificationStatus: VerificationStatus; // [admin]
  suspension?: { reason: string; at: Timestamp; by: string } | null; // [admin]
  /** [server] Touched on every urgent acceptance so one technician's acceptances serialise. */
  lastUrgentAcceptedAt?: Timestamp;
  ratingAverage: number; // [server] aggregated from reviews
  ratingCount: number; // [server]
  /** [server] Published reviews with 1, 2, 3, 4 and 5 stars; the average and count follow from these. */
  ratingCounts?: number[];
  completedJobs: number; // [server]
  approvedAt: Timestamp;
  approvedBy: string; // admin uid
};

/**
 * technicians/{uid}/calendar/{date}_{timeSlot} — one booked visit slot. [server]
 * Created in the same transaction that books a Technician Visit, so two
 * customers can never book the same technician into the same slot; deleted
 * when that booking is cancelled.
 */
export type TechnicianCalendarDoc = {
  date: string; // YYYY-MM-DD, Asia/Colombo
  timeSlot: TimeSlot;
  bookingId: string;
  requestId: string;
  createdAt: Timestamp;
};

/** serviceCategories/{slug} — public when active; managed in the admin panel (first filled by the seed script). */
export type ServiceCategoryDoc = {
  slug: string;
  name: string;
  description: string;
  icon: string; // name from features/catalogue/icons.ts
  imageURL: string | null;
  keywords: string[];
  active: boolean;
  sortOrder: number;
  subcategories: { id: string; name: string; sortOrder: number; active: boolean }[];
  /** Stored picture behind imageURL, when it was uploaded in the admin panel. */
  imagePath?: string | null;
  /** The administrator who last changed it. The seed script then leaves the entry alone. */
  editedBy?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

/** services/{serviceId} — a bookable service within a category. */
export type ServiceDoc = {
  categoryId: string; // → serviceCategories
  subcategoryId: string | null; // → serviceCategories.subcategories[].id
  name: string;
  description: string;
  /** What the customer should have ready, one short line each. */
  requirements?: string[];
  active: boolean;
  sortOrder: number;
  editedBy?: string; // as on the category
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

/**
 * serviceRequests/{requestId} — all [server]. The id is derived on the server
 * from the customer's uid and a per-submission key, so a retried or
 * double-clicked submission resolves to the same document.
 *
 * Technicians may read open requests (to respond in later phases), so this
 * document holds only the area (city/district). The precise address snapshot
 * and access instructions live in ./private/details.
 */
export type ServiceRequestDoc = {
  customerId: string;
  /** Booking method: urgent = Get Help Now; quote_visit / quote_online = Get a Quote options. */
  mode: BookingMode;
  status: ServiceRequestStatus;
  categoryId: string; // → serviceCategories
  serviceId: string; // → services; validated as active at creation
  /** Readable names captured at creation, so renamed or retired services still display. */
  catalogue: { categoryName: string; serviceName: string; subcategoryName: string | null };
  addressId: string; // the saved address used (may later be edited or deleted)
  city: string;
  district: District;
  title: string;
  description: string;
  urgency: Urgency;
  preferredSchedule: PreferredSchedule;
  measurements: string | null; // quote_online only
  /** Quote modes: conditions that affect the price (floor, lift, parking…), visible to eligible technicians. */
  siteConditions: string | null;
  /** Copied out of the customer's draft folder into serviceRequests/{requestId}/media/. */
  attachments: RequestAttachment[];
  selectedTechnicianId: string | null; // [server] set only when a technician is assigned
  acceptedQuotationId: string | null;
  bookingId: string | null; // the current booking, while assigned
  /** Mirror of bookings/{bookingId}.status, so lists don't need a second read. */
  bookingStatus: BookingStatus | null;
  offerCount: number;
  quotationCount: number;
  cancellation: {
    by: "customer" | "technician" | "admin" | "system";
    actorId: string | null;
    reason: StoredCancellationReason;
    note: string | null;
    at: Timestamp;
  } | null;
  expiresAt: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

export type RequestAttachment = {
  storagePath: string; // serviceRequests/{requestId}/media/{file}
  contentType: string; // from the stored object's metadata, not the client
  sizeBytes: number;
  kind: AttachmentKind;
  name: string;
};

/** serviceRequests/{requestId}/private/details — customer, assigned technician and admins only. */
export type ServiceRequestPrivateDoc = {
  address: AddressSnapshot;
  accessInstructions: string | null;
};

/** serviceRequests/{requestId}/history/{eventId} — append-only audit log. */
export type ServiceRequestEventDoc = {
  from: ServiceRequestStatus | null; // null for creation
  to: ServiceRequestStatus;
  actorId: string | null; // null for system events
  actorRole: UserRole | "system";
  note: string | null;
  at: Timestamp;
};

/** serviceRequests/{requestId}/offers/{technicianId} — one technician's response (urgent: accept / decline). */
export type OfferDoc = {
  technicianId: string;
  status: OfferStatus;
  /** Visit / inspection fee only (never repair charges); shown before the customer confirms. */
  inspectionFeeLkr: Lkr | null;
  etaMinutes: number | null; // urgent
  proposedVisits: VisitSlot[]; // quote_visit: times the technician can come
  chosenVisit: VisitSlot | null; // quote_visit: the time the customer picked
  message: string | null;
  bookingId: string | null;
  conversationId: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

/**
 * quotations/{quotationId} — top level so technicians can list their own. All [server].
 * Never edited after it is decided: a price change is a new version that
 * links back to the accepted one, with a reason and itemized differences.
 */
export type QuotationDoc = {
  requestId: string;
  bookingId: string | null; // null for a Quote Online quotation until the customer selects it
  customerId: string;
  technicianId: string;
  mode: BookingMode;
  status: QuotationStatus;
  version: number; // per technician and request/job: 1, 2, 3
  previousQuotationId: string | null;
  inspectionFindings: string | null; // on-site quotations
  lineItems: {
    kind: QuotationLineKind;
    description: string;
    quantity: number;
    unitPriceLkr: Lkr;
    amountLkr: Lkr; // quantity × unitPriceLkr
  }[];
  labourLkr: Lkr; // [server] computed from lineItems, never trusted from the client
  materialsLkr: Lkr;
  additionalLkr: Lkr;
  inspectionFeeLkr: Lkr; // visit fee agreed before the visit (0 for Quote Online), kept separate from repairs
  totalLkr: Lkr; // labour + materials + additional + inspection fee
  estimatedDurationHours: number | null;
  exclusions: string | null; // Quote Online: what the price doesn't cover
  assumptions: string | null; // Quote Online: what the price is based on
  notes: string | null;
  /** The accepted quotation this one revises (a price change), with the technician's reason. */
  revisionOfQuotationId: string | null;
  revisionReason: string | null;
  differences: QuotationDifferences | null;
  /** Customer's reason when asking for a revision or rejecting. */
  decisionReason: string | null;
  validUntil: Timestamp;
  conversationId: string | null;
  createdAt: Timestamp;
  decidedAt: Timestamp | null;
  acceptedAt: Timestamp | null; // kept even if a later revision supersedes it
  supersededAt: Timestamp | null;
};

/**
 * payments/{bookingId} — the job's account, kept in step with the booking and
 * with confirmed payments by the server. Optional fields arrived in Phase 9;
 * older records read them as "nothing paid". All [server].
 */
export type PaymentDoc = {
  bookingId: string;
  requestId: string;
  customerId: string;
  technicianId: string;
  participantIds: [customerId: string, technicianId: string];
  currency: "LKR";
  /**
   * awaiting_completion — job under way; amounts may still change with approved quotations
   * due                 — the job closed and money is still owed
   * paid                — closed and settled in full by trusted confirmation
   * refund_due          — closed and the customer has paid more than is owed
   * void                — closed with nothing owed
   */
  status: PaymentAccountStatus;
  visitFeeLkr: Lkr; // inspection / visit fee
  repairChargesLkr: Lkr; // labour + materials + additional from the accepted quotation
  totalDueLkr: Lkr;
  basisQuotationId: string | null; // the accepted quotation the amount comes from
  /** Part of the total written off by refunds. */
  waivedLkr?: Lkr;
  /** Confirmed online money, in one environment; test and sandbox totals never count as live. */
  online?: { environment: PaymentEnvironment; paidLkr: Lkr; refundedLkr: Lkr; chargedBackLkr: Lkr } | null;
  /** Cash the technician reported and the customer confirmed. */
  cashPaidLkr?: Lkr;
  /** totalDueLkr − creditedLkr = still owed. Derived; see features/payments/account.ts. */
  creditedLkr?: Lkr;
  /** Cash the technician says they received, until the customer answers. */
  pendingCash?: { id: string; amountLkr: Lkr; reportedAt: Timestamp } | null;
  openAttemptId?: string | null; // → paymentAttempts
  openRefundId?: string | null; // → refunds: the customer's unanswered request
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

/**
 * paymentAttempts/{orderId} — one checkout. The id is the order id sent to
 * the provider. Marked successful only by a verified provider statement.
 */
export type PaymentAttemptDoc = {
  bookingId: string;
  requestId: string;
  customerId: string;
  technicianId: string;
  title: string; // job title, for lists
  provider: "payhere" | "test";
  environment: PaymentEnvironment;
  purpose: PaymentPurpose;
  amountLkr: Lkr;
  currency: "LKR";
  status: AttemptStatus;
  /** The provider says it is still processing: don't start another payment. */
  providerPending: boolean;
  providerPaymentId: string | null;
  method: string | null; // VISA, MASTER, FRIMI… — never card details
  statusMessage: string | null;
  refundedLkr: Lkr;
  /** Held by refunds in progress, so two refunds can't exceed the payment. */
  refundReservedLkr: Lkr;
  /** Something an administrator must look at (mismatch, duplicate, reversal…). */
  needsReview: boolean;
  reviewReason: string | null;
  reviewNote: string | null;
  reviewedBy: string | null;
  lastLookupAt: Timestamp | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  completedAt: Timestamp | null;
};

/** paymentEvents/{hash} — every distinct verified provider statement and what was done with it. */
export type PaymentEventDoc = {
  provider: "payhere" | "test";
  source: "webhook" | "lookup" | "simulator";
  orderId: string;
  bookingId: string | null;
  providerPaymentId: string | null;
  amount: string; // as sent by the provider
  currency: string;
  statusCode: string;
  method: string | null;
  message: string | null;
  outcome: "applied" | "ignored" | "mismatch" | "duplicate_payment" | "unknown_order";
  deliveries: number;
  receivedAt: Timestamp;
  lastReceivedAt: Timestamp;
};

/** payments/{bookingId}/ledger/{entryId} — append-only record of money moving. Never updated or deleted. */
export type LedgerEntryDoc = {
  type: LedgerType;
  amountLkr: Lkr;
  /** Effect on what the customer has paid: +payment, −refund, 0 for records only. */
  effectLkr: Lkr;
  environment: PaymentEnvironment | null; // null for cash
  attemptId: string | null;
  refundId: string | null;
  reference: string | null; // provider payment or refund id
  note: string | null;
  actorId: string | null; // null for the provider
  actorRole: UserRole | "system";
  at: Timestamp;
};

/** refunds/{refundId} */
export type RefundDoc = {
  bookingId: string;
  attemptId: string | null; // null until an administrator picks the payment
  customerId: string;
  technicianId: string;
  title: string;
  environment: PaymentEnvironment;
  amountLkr: Lkr | null;
  status: RefundStatus;
  /** api: sent to the provider. manual: made in the provider's dashboard, then recorded. */
  method: "api" | "manual" | null;
  reason: string;
  requestedBy: string;
  requestedByRole: "customer" | "admin";
  /** The support case this refund was decided in, if any. */
  caseId?: string | null;
  decidedBy: string | null;
  decisionReason: string | null;
  reference: string | null;
  statusMessage: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  completedAt: Timestamp | null;
};

/** settlements/{bookingId} — the technician's share, once an administrator records paying it. */
export type SettlementDoc = {
  bookingId: string;
  technicianId: string;
  environment: PaymentEnvironment;
  commissionBps: number;
  collectedLkr: Lkr;
  cashLkr: Lkr;
  commissionLkr: Lkr;
  technicianShareLkr: Lkr;
  payoutLkr: Lkr; // negative: the technician paid commission on cash
  reference: string;
  note: string | null;
  settledBy: string;
  settledAt: Timestamp;
};

/**
 * bookings/{bookingId} — one technician's job for one request, created when a
 * technician accepts. It becomes the confirmed job when the customer approves
 * a quotation. All [server]; status changes are appended to ./statusHistory.
 */
export type BookingDoc = {
  requestId: string;
  customerId: string;
  technicianId: string;
  participantIds: [customerId: string, technicianId: string];
  mode: BookingMode;
  categoryId: string;
  status: BookingStatus;
  /** Snapshot for lists. */
  summary: { title: string; serviceName: string; city: string; district: District };
  inspectionFeeLkr: Lkr; // visit / inspection fee; 0 = free (always 0 for Quote Online)
  scheduledVisit: VisitSlot | null; // quote_visit: the agreed visit time
  etaMinutes: number | null;
  technicianMessage: string | null;
  visitConfirmedAt: Timestamp | null;
  enRouteAt: Timestamp | null;
  arrivedAt: Timestamp | null;
  currentQuotationId: string | null;
  quotationCount: number;
  acceptedQuotationId: string | null;
  agreedTotalLkr: Lkr | null;
  confirmedAt: Timestamp | null;
  workStartedAt: Timestamp | null;
  completedAt: Timestamp | null;
  cancellation: {
    by: "customer" | "technician" | "admin";
    actorId: string;
    reason: string;
    fromStatus: BookingStatus;
    inspectionFeeDue: boolean;
    at: Timestamp;
  } | null;
  conversationId: string | null; // conversations/{requestId}_{technicianId}
  /** The reschedule request awaiting the other party, if any (bookings/{id}/reschedules/{id}). */
  pendingRescheduleId?: string | null;
  /** The latest request to confirm the work (bookings/{id}/completions/{id}). */
  currentCompletionId?: string | null;
  completionCount?: number;
  /** supportCases/{id} of the latest disagreement about completion. Both parties know about it. */
  disputeCaseId?: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

/**
 * bookings/{bookingId}/reschedules/{rescheduleId} — a request by one party to
 * move the visit, and the other party's decision. Kept as history. [server]
 */
export type RescheduleDoc = {
  requestedBy: "customer" | "technician";
  requesterId: string;
  /** The visit time when it was asked (null if none had been set yet). */
  from: VisitSlot | null;
  to: VisitSlot;
  reason: string;
  status: RescheduleStatus;
  responseNote: string | null;
  decidedBy: string | null;
  decidedAt: Timestamp | null;
  createdAt: Timestamp;
};

/** bookings/{bookingId}/statusHistory/{eventId} — append-only audit log. */
export type BookingStatusEventDoc = {
  from: BookingStatus | null;
  to: BookingStatus;
  actorId: string;
  actorRole: UserRole | "system";
  note: string | null;
  at: Timestamp;
};

/** conversations/{requestId}_{technicianId} — one thread per request and responding technician. [server] */
export type ConversationDoc = {
  participantIds: [customerId: string, technicianId: string];
  customerId: string;
  technicianId: string;
  bookingId: string | null;
  requestId: string;
  lastMessagePreview: string | null;
  lastMessageAt: Timestamp | null;
  /** An administrator stopped messages here after a report. */
  closedByAdmin?: boolean;
  createdAt: Timestamp;
};

/** A checked copy of something a person uploaded. */
export type StoredFile = {
  /** Server-owned object; people download it through the app, which checks access. */
  storagePath: string;
  name: string;
  contentType: AttachmentType;
  sizeBytes: number;
};

/** conversations/{conversationId}/messages/{messageId} — written only by the server, never edited. */
export type MessageDoc = {
  senderId: string;
  body: string;
  attachments?: StoredFile[];
  createdAt: Timestamp;
};

/**
 * notifications/{uid}/items/{notificationId} — any role; written only by the
 * server. The oldest notifications lack the optional fields.
 */
export type NotificationDoc = {
  recipientId?: string;
  type: NotificationType;
  title: string;
  body: string;
  /** Path inside the app, e.g. /customer/bookings/{id}. */
  link: string | null;
  entityType?: NotificationEntity["type"] | null;
  entityId?: string | null;
  /** The request it's about, so request and booking pages can show related updates. */
  requestId?: string | null;
  /** How many events this one stands for (e.g. unread messages in one conversation). */
  count?: number;
  read: boolean;
  readAt?: Timestamp | null;
  createdAt: Timestamp;
  updatedAt?: Timestamp;
};

/**
 * notificationDeliveries/{id} — one notification on one outside channel.
 * Server only. Never holds an address: it's looked up when sending.
 */
export type NotificationDeliveryDoc = {
  channel: ChannelName;
  recipientId: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  status: DeliveryStatus;
  attempts: number;
  /** Next try, or — while sending — when another worker may take over. */
  nextAttemptAt: Timestamp;
  provider: string | null;
  providerMessageId: string | null;
  /** Why it failed or was skipped, without addresses or credentials. */
  lastError: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  sentAt: Timestamp | null;
};

/** messageReports/{id} — someone reported a conversation. Server only. */
export type MessageReportDoc = {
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
  decidedBy: string | null;
  decidedAt: Timestamp | null;
  createdAt: Timestamp;
};

/** messageBlocks/{blockerId}_{blockedId} — stops messages both ways between two people. Server only. */
export type MessageBlockDoc = { blockerId: string; blockedId: string; createdAt: Timestamp };

/** conversationAccessLog/{id} — an administrator opened a reported conversation. Server only. */
export type ConversationAccessDoc = { adminId: string; conversationId: string; reportId: string; at: Timestamp };

/** rateLimits/{key} — fixed-window counters. Server only. */
export type RateLimitDoc = { windows: Record<string, { startedAt: number; count: number }>; updatedAt: Timestamp; expiresAt?: Timestamp };

/** reviews/{bookingId} — one per completed booking. Written only by the server. */
export type ReviewDoc = {
  bookingId: string;
  customerId: string;
  technicianId: string;
  categoryId: string;
  serviceName: string;
  rating: Rating;
  comment: string | null;
  /** hidden: taken down by an administrator; no longer shown or counted. */
  status: ReviewStatus;
  editCount: number;
  /** Someone reported it and no administrator has decided yet. */
  reported: boolean;
  moderation: { by: string; reason: string; at: Timestamp } | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

/** reviews/{bookingId}/history — append-only: what it said, and every moderation decision. */
export type ReviewEventDoc = {
  type: "created" | "edited" | "hidden" | "restored" | "kept";
  rating: Rating;
  comment: string | null;
  actorId: string;
  actorRole: "customer" | "admin";
  reason: string | null;
  at: Timestamp;
};

/** reviewReports/{bookingId}_{reporterUid} — one per person and review. */
export type ReviewReportDoc = {
  reviewId: string;
  technicianId: string;
  reporterId: string;
  reporterRole: "customer" | "technician";
  reason: ReviewReportReason;
  details: string | null;
  status: "open" | "resolved";
  createdAt: Timestamp;
  resolvedAt: Timestamp | null;
};

/** bookings/{bookingId}/completions/{completionId} — the technician's request to confirm the work. Server-only. */
export type CompletionDoc = {
  number: number;
  technicianId: string;
  status: CompletionStatus;
  notes: string;
  photos: (StoredFile & { kind: CompletionPhotoKind })[];
  /** The quotation and price agreed when this was sent. Completion never changes them. */
  quotationId: string;
  agreedTotalLkr: Lkr;
  requestedAt: Timestamp;
  decidedAt: Timestamp | null;
  decidedBy: string | null;
  decidedByRole: "customer" | "technician" | "admin" | null;
  decisionNote: string | null;
};

/** supportCases/{caseId} — a customer's report, or a disagreement about completion. Server-only. */
export type SupportCaseDoc = {
  kind: CaseKind;
  category: SupportCategory;
  description: string;
  bookingId: string;
  requestId: string;
  customerId: string;
  technicianId: string;
  title: string; // the job's title
  status: CaseStatus;
  assignedTo: string | null; // admin uid
  resolution: CaseResolution | null;
  /** Shown to everyone who can open the case. */
  resolutionNote: string | null;
  resolvedBy: string | null;
  resolvedAt: Timestamp | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

/** supportCases/{caseId}/events — append-only, seen by everyone who can open the case. */
export type SupportEventDoc = {
  type: SupportEventType;
  actorId: string;
  actorRole: UserRole | "system";
  from: CaseStatus | null;
  to: CaseStatus | null;
  body: string | null;
  attachments: StoredFile[];
  at: Timestamp;
};

/**
 * adminAuditLog/{id} — who did what to which record, when and why. Written in
 * the same transaction as the action. Never updated or deleted. Server only.
 */
export type AuditEntryDoc = {
  actorId: string; // admin uid, or "grant-admin-script"
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  /** Names the record as it was then, without contact details. */
  targetLabel: string;
  /** Page of the record in the admin panel. */
  link: string | null;
  reason: string | null;
  changes: AuditChange[];
  at: Timestamp;
};

/** supportCases/{caseId}/internal — administrators' notes and actions. Never sent to anyone else. */
export type SupportNoteDoc = {
  type: "note" | "assigned" | "refund" | "adjustment";
  adminId: string;
  body: string;
  at: Timestamp;
};
