import "server-only";

import { FieldValue, type DocumentSnapshot, type Transaction } from "firebase-admin/firestore";

import { iso, refs, requireParticipant } from "@/features/bookings/server/shared";
import { notify } from "@/features/notifications/server/notify";
import { adminDb } from "@/lib/firebase/admin";
import { collections, subcollections } from "@/lib/firestore/collections";
import type { BookingDoc, ReviewDoc, ReviewEventDoc, TechnicianDoc } from "@/lib/firestore/models";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import type { Page, PageRequest } from "@/lib/pagination";
import { UserFacingError } from "@/lib/errors";

import { changeRating, editWindow, ratingSummary, reviewWindow, toRatingCounts } from "../rules";
import type { MyReviewView, PublicReviewView, Rating, WriteReviewInput } from "../types";

/**
 * Reviews: one per completed booking, written only by that booking's customer.
 * The document id is the booking id, so a second one can't exist. Every change
 * updates the technician's rating in the same transaction, worked out from the
 * published reviews — nothing accepts an average from outside.
 */
export const reviewsRef = () => adminDb().collection(collections.reviews);
export const reviewRef = (bookingId: string) => reviewsRef().doc(bookingId);
export const reviewHistory = (bookingId: string) => reviewRef(bookingId).collection(subcollections.reviewHistory);

export const technicianReviewsLink = "/technician/reviews";
export const aboutReview = (bookingId: string, requestId: string | null = null) => ({
  entity: { type: "review" as const, id: bookingId },
  requestId,
});

/** Applies a change to a technician's rating. Write-only: `technician` was read earlier in the transaction. */
export function writeRating(tx: Transaction, technician: DocumentSnapshot, change: { remove?: Rating; add?: Rating }) {
  if (!technician.exists) return;
  const counts = toRatingCounts((technician.data() as TechnicianDoc).ratingCounts);
  tx.update(technician.ref, ratingSummary(changeRating(counts, change)));
}

export function recordReviewEvent(tx: Transaction, bookingId: string, event: Omit<ReviewEventDoc, "at">) {
  tx.create(reviewHistory(bookingId).doc(), { ...event, at: FieldValue.serverTimestamp() } satisfies Record<keyof ReviewEventDoc, unknown>);
}

// ── The customer ────────────────────────────────────────────────────────────

export async function submitReview(customerUid: string, input: WriteReviewInput): Promise<{ created: boolean }> {
  const { bookingId, rating, comment } = input;
  const actor = { uid: customerUid, role: "customer" as const };
  return adminDb().runTransaction(async (tx) => {
    const [bookingSnap, existing] = await tx.getAll(refs.booking(bookingId), reviewRef(bookingId));
    const booking = requireParticipant(bookingSnap.data() as BookingDoc | undefined, actor);
    const open = reviewWindow({ status: booking.status, completedAtMs: booking.completedAt?.toMillis() ?? null }, Date.now());
    if (!open.open) throw new UserFacingError(open.reason);
    if (existing.exists) {
      const saved = existing.data() as ReviewDoc;
      if (saved.rating === rating && saved.comment === comment) return { created: false }; // a retry
      throw new UserFacingError("You've already reviewed this job. You can change that review instead.");
    }
    const technician = await tx.get(refs.technician(booking.technicianId));
    const now = FieldValue.serverTimestamp();
    tx.create(existing.ref, {
      bookingId,
      customerId: customerUid,
      technicianId: booking.technicianId,
      categoryId: booking.categoryId,
      serviceName: booking.summary.serviceName,
      rating,
      comment,
      status: "published",
      editCount: 0,
      reported: false,
      moderation: null,
      createdAt: now,
      updatedAt: now,
    } satisfies Record<keyof ReviewDoc, unknown>);
    recordReviewEvent(tx, bookingId, { type: "created", rating, comment, actorId: customerUid, actorRole: "customer", reason: null });
    writeRating(tx, technician, { add: rating });
    notify(tx, booking.technicianId, {
      type: "review_received",
      title: `You received a ${rating}-star review`,
      body: `${booking.summary.title}${comment ? `: ${comment.slice(0, 200)}` : ""}`,
      link: technicianReviewsLink,
      ...aboutReview(bookingId, booking.requestId),
    });
    return { created: true };
  });
}

/** Changes the customer's own review, within the edit policy. The earlier version stays in its history. */
export async function editReview(customerUid: string, input: WriteReviewInput): Promise<void> {
  const { bookingId, rating, comment } = input;
  await adminDb().runTransaction(async (tx) => {
    const snap = await tx.get(reviewRef(bookingId));
    const review = snap.data() as ReviewDoc | undefined;
    if (!review || review.customerId !== customerUid) throw new UserFacingError("This review could not be found.");
    if (review.rating === rating && review.comment === comment) return;
    const open = editWindow({ status: review.status, createdAtMs: review.createdAt.toMillis(), editCount: review.editCount }, Date.now());
    if (!open.open) throw new UserFacingError(open.reason);
    const technician = await tx.get(refs.technician(review.technicianId));
    tx.update(snap.ref, { rating, comment, editCount: review.editCount + 1, updatedAt: FieldValue.serverTimestamp() });
    recordReviewEvent(tx, bookingId, { type: "edited", rating, comment, actorId: customerUid, actorRole: "customer", reason: null });
    writeRating(tx, technician, { remove: review.rating, add: rating });
  });
}

export type BookingReviewView = {
  review: MyReviewView | null;
  /** When a review can still be written; null if one exists or it's too late or too early. */
  canReviewUntil: string | null;
};

/** The customer's side of reviewing one booking; null if the booking isn't theirs. */
export async function getBookingReview(customerUid: string, bookingId: string): Promise<BookingReviewView | null> {
  const [bookingSnap, reviewSnap] = await adminDb().getAll(refs.booking(bookingId), reviewRef(bookingId));
  const booking = bookingSnap.data() as BookingDoc | undefined;
  if (!booking || booking.customerId !== customerUid) return null;
  const review = reviewSnap.data() as ReviewDoc | undefined;
  if (!review) {
    const open = reviewWindow({ status: booking.status, completedAtMs: booking.completedAt?.toMillis() ?? null }, Date.now());
    return { review: null, canReviewUntil: open.open ? new Date(open.until).toISOString() : null };
  }
  const edit = editWindow({ status: review.status, createdAtMs: review.createdAt.toMillis(), editCount: review.editCount }, Date.now());
  return {
    review: {
      rating: review.rating,
      comment: review.comment,
      status: review.status,
      hiddenReason: review.status === "hidden" ? (review.moderation?.reason ?? null) : null,
      createdAt: iso(review.createdAt)!,
      editableUntil: edit.open ? new Date(edit.until).toISOString() : null,
      editsLeft: edit.open ? edit.editsLeft : 0,
    },
    canReviewUntil: null,
  };
}

// ── Published reviews ───────────────────────────────────────────────────────

/** First names for a set of customers. Full names never leave the server. */
async function firstNames(uids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(uids)];
  if (unique.length === 0) return new Map();
  const snaps = await adminDb().getAll(...unique.map((uid) => adminDb().collection(collections.customers).doc(uid)));
  return new Map(snaps.map((s) => [s.id, String(s.get("displayName") ?? "").trim().split(/\s+/)[0] || "Customer"]));
}

/** A technician's published reviews, newest first. */
export async function listTechnicianReviews(technicianId: string, page: PageRequest, pageSize = 10): Promise<Page<PublicReviewView>> {
  const after = await resolveCursor(reviewsRef(), page.after);
  return scanPage({
    query: reviewsRef().where("technicianId", "==", technicianId).where("status", "==", "published").orderBy("createdAt", "desc"),
    after: after && after.get("technicianId") === technicianId ? after : null,
    pageSize,
    keep: async (docs) => {
      const reviews = docs.map((d) => ({ id: d.id, r: d.data() as ReviewDoc }));
      const names = await firstNames(reviews.map(({ r }) => r.customerId));
      return reviews.map(({ id, r }) => ({
        id,
        rating: r.rating,
        comment: r.comment,
        customerFirstName: names.get(r.customerId) ?? "Customer",
        serviceName: r.serviceName,
        edited: r.editCount > 0,
        createdAt: iso(r.createdAt)!,
      }));
    },
  });
}

export type RatingView = { average: number; count: number; counts: number[] };

/** The stored rating of one technician, kept up to date by every review change. */
export async function getRating(technicianId: string): Promise<RatingView> {
  const t = (await refs.technician(technicianId).get()).data() as TechnicianDoc | undefined;
  const { ratingAverage, ratingCount, ratingCounts } = ratingSummary(toRatingCounts(t?.ratingCounts));
  return { average: ratingAverage, count: ratingCount, counts: ratingCounts };
}
