import "server-only";

import {
  FieldValue,
  type DocumentReference,
  type DocumentSnapshot,
  type Timestamp,
  type Transaction,
} from "firebase-admin/firestore";

import { adminDb } from "@/lib/firebase/admin";
import { paymentEnvironment } from "@/config/payments.server";
import { derivedFields } from "@/features/payments/account";
import { calendarSlotId } from "@/features/technicians/availability";
import { collections, subcollections } from "@/lib/firestore/collections";
import type {
  BookingDoc,
  BookingStatusEventDoc,
  RescheduleDoc,
  ConversationDoc,
  PaymentDoc,
  QuotationDoc,
  ServiceRequestDoc,
  ServiceRequestEventDoc,
  TechnicianDoc,
} from "@/lib/firestore/models";
import { AuthError, UserFacingError } from "@/lib/errors";

import { accountReadiness } from "../eligibility";
import { canReschedule } from "../reschedule";
import type { VisitSlot } from "../schemas";
import { bookingTransitions, canTransition } from "../state-machine";
import { bookingStatusLabels, type BookingStatus, type ServiceRequestStatus } from "../types";
import type { TechnicianPublicView } from "../views";

/**
 * Building blocks shared by the Get Help Now and Get a Quote workflows. Every
 * write goes through a Firestore transaction with the actor taken from the
 * verified session; Security Rules deny these collections to clients.
 */
export type Actor = { uid: string; role: "customer" | "technician" | "admin" };

const db = () => adminDb();
export const refs = {
  request: (id: string) => db().collection(collections.serviceRequests).doc(id),
  requestHistory: (id: string) => refs.request(id).collection(subcollections.requestHistory),
  offers: (requestId: string) => refs.request(requestId).collection(subcollections.offers),
  offer: (requestId: string, technicianId: string) => refs.offers(requestId).doc(technicianId),
  technician: (uid: string) => db().collection(collections.technicians).doc(uid),
  /** One booked visit slot: technicians/{uid}/calendar/{date}_{timeSlot}. */
  calendarSlot: (uid: string, slot: VisitSlot) =>
    refs.technician(uid).collection(subcollections.technicianCalendar).doc(calendarSlotId(slot.date, slot.timeSlot)),
  bookings: () => db().collection(collections.bookings),
  booking: (id: string) => refs.bookings().doc(id),
  bookingHistory: (id: string) => refs.booking(id).collection(subcollections.statusHistory),
  completion: (bookingId: string, id: string) => refs.booking(bookingId).collection(subcollections.completions).doc(id),
  reschedules: (bookingId: string) => refs.booking(bookingId).collection(subcollections.reschedules),
  reschedule: (bookingId: string, id: string) => refs.reschedules(bookingId).doc(id),
  quotations: () => db().collection(collections.quotations),
  quotation: (id: string) => refs.quotations().doc(id),
  payment: (bookingId: string) => db().collection(collections.payments).doc(bookingId),
  conversation: (id: string) => db().collection(collections.conversations).doc(id),
};

export const BOOKING_NOT_FOUND = "This job could not be found.";

/**
 * Sensitive technician operations (job steps, quotations) re-read the
 * profile on the server: a suspension takes effect immediately.
 */
export async function assertTechnicianActive(tx: Transaction, technicianUid: string): Promise<void> {
  const snap = await tx.get(refs.technician(technicianUid));
  if (!snap.exists) throw new AuthError("Your technician profile could not be found.", 403);
  const ready = accountReadiness(snap.data() as TechnicianDoc);
  if (!ready.eligible) throw new UserFacingError(ready.reason);
}

/** Where notifications send people. */
export const customerLinks = {
  request: (requestId: string) => `/customer/requests/${requestId}`,
  booking: (bookingId: string) => `/customer/bookings/${bookingId}`,
};
export const technicianLinks = {
  request: (requestId: string) => `/technician/requests/${requestId}`,
  job: (bookingId: string) => `/technician/jobs/${bookingId}`,
};

/** What a notification is about: a booking or request, plus the request it belongs to. */
export const aboutBooking = (bookingId: string, requestId: string) => ({
  entity: { type: "booking" as const, id: bookingId },
  requestId,
});
export const aboutRequest = (requestId: string) => ({ entity: { type: "request" as const, id: requestId }, requestId });

/**
 * Closes a reschedule request left pending when the booking moves to a
 * status where the visit can no longer be moved (travel started, cancelled…).
 * Write-only: call after the transaction's reads.
 */
export function closePendingReschedule(
  tx: Transaction,
  bookingId: string,
  booking: Pick<BookingDoc, "mode" | "pendingRescheduleId">,
  nextStatus: BookingStatus,
) {
  if (!booking.pendingRescheduleId || canReschedule(booking.mode, nextStatus)) return;
  const now = FieldValue.serverTimestamp();
  tx.update(refs.reschedule(bookingId, booking.pendingRescheduleId), {
    status: "closed",
    responseNote: "The job moved on before a decision was made.",
    decidedAt: now,
  } satisfies Partial<Record<keyof RescheduleDoc, unknown>>);
  tx.update(refs.booking(bookingId), { pendingRescheduleId: null });
}
export const REQUEST_GONE = "This request is no longer available.";

export const iso = (t: unknown) => (t as Timestamp | null | undefined)?.toDate().toISOString() ?? null;

export function recordBookingEvent(
  tx: Transaction,
  bookingId: string,
  from: BookingStatus | null,
  to: BookingStatus,
  actor: Actor | null,
  note: string | null = null,
) {
  tx.create(refs.bookingHistory(bookingId).doc(), {
    from,
    to,
    actorId: actor?.uid ?? "system",
    actorRole: actor?.role ?? "system",
    note,
    at: FieldValue.serverTimestamp(),
  } satisfies Record<keyof BookingStatusEventDoc, unknown>);
}

export function recordRequestEvent(
  tx: Transaction,
  requestId: string,
  from: ServiceRequestStatus,
  to: ServiceRequestStatus,
  actor: Actor | null,
  note: string | null = null,
) {
  tx.create(refs.requestHistory(requestId).doc(), {
    from,
    to,
    actorId: actor?.uid ?? null,
    actorRole: actor?.role ?? "system",
    note,
    at: FieldValue.serverTimestamp(),
  } satisfies Record<keyof ServiceRequestEventDoc, unknown>);
}

/** A friendly error instead of the raw state-machine message. */
export function assertBookingStep(booking: Pick<BookingDoc, "status" | "mode">, to: BookingStatus, role: Actor["role"]) {
  if (!canTransition(bookingTransitions, booking.status, to, role, booking.mode)) {
    throw new UserFacingError(
      `This job is now "${bookingStatusLabels[booking.status].toLowerCase()}", so that step isn't available. Refresh to see the latest.`,
    );
  }
}

/** Only the booking's own customer or technician (or an admin) may touch it. */
export function requireParticipant(booking: BookingDoc | undefined, actor: Actor): BookingDoc {
  if (!booking) throw new UserFacingError(BOOKING_NOT_FOUND);
  const isParticipant =
    (actor.role === "customer" && booking.customerId === actor.uid) ||
    (actor.role === "technician" && booking.technicianId === actor.uid) ||
    actor.role === "admin";
  if (!isParticipant) throw new UserFacingError(BOOKING_NOT_FOUND);
  return booking;
}

// ── Conversations ───────────────────────────────────────────────────────────

/** One thread per request and responding technician, reused by the booking. */
export const conversationIdFor = (requestId: string, technicianId: string) => `${requestId}_${technicianId}`;

/** Creates the thread if the pre-read snapshot shows it missing; links a booking when given. */
export function writeConversation(
  tx: Transaction,
  existing: DocumentSnapshot,
  data: { requestId: string; customerId: string; technicianId: string; bookingId?: string },
) {
  if (!existing.exists) {
    tx.create(existing.ref, {
      participantIds: [data.customerId, data.technicianId],
      customerId: data.customerId,
      technicianId: data.technicianId,
      requestId: data.requestId,
      bookingId: data.bookingId ?? null,
      lastMessagePreview: null,
      lastMessageAt: null,
      closedByAdmin: false,
      createdAt: FieldValue.serverTimestamp(),
    } satisfies Record<keyof ConversationDoc, unknown>);
  } else if (data.bookingId) {
    tx.update(existing.ref, { bookingId: data.bookingId });
  }
}

// ── Bookings and payment records ────────────────────────────────────────────

/** The quotation accepted at booking time (Quote Online selection). */
type AcceptedAtCreation = { quotationId: string; quotation: Pick<QuotationDoc, "totalLkr" | "inspectionFeeLkr"> };

/** Creates the booking and its payment record together. */
export function createBooking(
  tx: Transaction,
  ref: DocumentReference,
  params: {
    requestId: string;
    request: ServiceRequestDoc;
    technicianId: string;
    status: BookingStatus;
    inspectionFeeLkr: number;
    etaMinutes?: number | null;
    technicianMessage?: string | null;
    scheduledVisit?: VisitSlot | null;
    visitConfirmed?: boolean;
    accepted?: AcceptedAtCreation;
    conversationId: string;
  },
) {
  const now = FieldValue.serverTimestamp();
  const { request, accepted } = params;
  tx.create(ref, {
    requestId: params.requestId,
    customerId: request.customerId,
    technicianId: params.technicianId,
    participantIds: [request.customerId, params.technicianId],
    mode: request.mode,
    categoryId: request.categoryId,
    status: params.status,
    summary: {
      title: request.title,
      serviceName: request.catalogue.serviceName,
      city: request.city,
      district: request.district,
    },
    inspectionFeeLkr: params.inspectionFeeLkr,
    scheduledVisit: params.scheduledVisit ?? null,
    etaMinutes: params.etaMinutes ?? null,
    technicianMessage: params.technicianMessage ?? null,
    visitConfirmedAt: params.visitConfirmed ? now : null,
    enRouteAt: null,
    arrivedAt: null,
    currentQuotationId: accepted?.quotationId ?? null,
    quotationCount: accepted ? 1 : 0,
    acceptedQuotationId: accepted?.quotationId ?? null,
    agreedTotalLkr: accepted?.quotation.totalLkr ?? null,
    confirmedAt: accepted ? now : null,
    workStartedAt: null,
    completedAt: null,
    cancellation: null,
    conversationId: params.conversationId,
    pendingRescheduleId: null,
    currentCompletionId: null,
    completionCount: 0,
    disputeCaseId: null,
    createdAt: now,
    updatedAt: now,
  } satisfies Record<keyof BookingDoc, unknown>);

  tx.create(refs.payment(ref.id), {
    bookingId: ref.id,
    requestId: params.requestId,
    customerId: request.customerId,
    technicianId: params.technicianId,
    participantIds: [request.customerId, params.technicianId],
    currency: "LKR",
    status: "awaiting_completion",
    visitFeeLkr: params.inspectionFeeLkr,
    repairChargesLkr: accepted ? accepted.quotation.totalLkr - accepted.quotation.inspectionFeeLkr : 0,
    totalDueLkr: accepted ? accepted.quotation.totalLkr : params.inspectionFeeLkr,
    basisQuotationId: accepted?.quotationId ?? null,
    waivedLkr: 0,
    online: null,
    cashPaidLkr: 0,
    creditedLkr: 0,
    pendingCash: null,
    openAttemptId: null,
    openRefundId: null,
    createdAt: now,
    updatedAt: now,
  } satisfies Record<keyof PaymentDoc, unknown>);
}

/**
 * Payment record changes that follow the booking. Each takes the record read
 * earlier in the same transaction, so what is already paid is kept and the
 * status follows from it. Older bookings without a record keep working.
 */
function writeAccount(
  tx: Transaction,
  existing: DocumentSnapshot,
  closed: boolean,
  changes: Partial<Pick<PaymentDoc, "visitFeeLkr" | "repairChargesLkr" | "totalDueLkr" | "basisQuotationId">>,
) {
  const before = (existing.data() ?? {}) as Partial<PaymentDoc>;
  const next = { status: "awaiting_completion" as const, visitFeeLkr: 0, totalDueLkr: 0, ...before, ...changes };
  tx.set(
    existing.ref,
    { ...changes, ...derivedFields(next, paymentEnvironment(), closed), updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
}

export const paymentWrites = {
  accepted(tx: Transaction, payment: DocumentSnapshot, quotationId: string, q: Pick<QuotationDoc, "totalLkr" | "inspectionFeeLkr">) {
    writeAccount(tx, payment, false, {
      visitFeeLkr: q.inspectionFeeLkr,
      repairChargesLkr: q.totalLkr - q.inspectionFeeLkr,
      totalDueLkr: q.totalLkr,
      basisQuotationId: quotationId,
    });
  },
  completed(tx: Transaction, payment: DocumentSnapshot) {
    writeAccount(tx, payment, true, {});
  },
  /** Anything paid above the fee still due becomes a refund owed. */
  cancelled(tx: Transaction, payment: DocumentSnapshot, feeDueLkr: number) {
    writeAccount(tx, payment, true, { repairChargesLkr: 0, totalDueLkr: feeDueLkr });
  },
};

// ── Technician profile as shown to customers ────────────────────────────────

export function toTechnicianView(uid: string, t: TechnicianDoc, showPhone: boolean): TechnicianPublicView {
  return {
    uid,
    displayName: t.displayName,
    photoURL: t.photoURL ?? null,
    phoneNumber: showPhone ? t.phoneNumber : null,
    verified: t.verificationStatus === "approved" && t.accountStatus === "active",
    approvedAt: iso(t.approvedAt),
    yearsOfExperience: t.yearsOfExperience ?? 0,
    skills: t.skills ?? [],
    city: t.city,
    district: t.district,
    ratingAverage: t.ratingAverage ?? 0,
    ratingCount: t.ratingCount ?? 0,
    completedJobs: t.completedJobs ?? 0,
  };
}

/** Technician profiles by uid, for comparison screens. */
export async function loadTechnicianViews(uids: string[]): Promise<Map<string, TechnicianPublicView>> {
  const unique = [...new Set(uids)];
  if (unique.length === 0) return new Map();
  const snaps = await db().getAll(...unique.map((uid) => refs.technician(uid)));
  return new Map(
    snaps.filter((s) => s.exists).map((s) => [s.id, toTechnicianView(s.id, s.data() as TechnicianDoc, false)]),
  );
}
