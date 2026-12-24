import "server-only";

import { FieldValue, type Query } from "firebase-admin/firestore";

import { adminLinks } from "@/features/admin/links";
import { assertAdmin, type AdminActor } from "@/features/admin/server/actor";
import { recordAudit } from "@/features/admin/server/audit";
import { customerLinks, iso, refs } from "@/features/bookings/server/shared";
import { notify, notifyAdmins } from "@/features/notifications/server/notify";
import { adminDb } from "@/lib/firebase/admin";
import { collections } from "@/lib/firestore/collections";
import type { ReviewDoc, ReviewEventDoc, ReviewReportDoc } from "@/lib/firestore/models";
import { displayNames } from "@/lib/firestore/names";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import type { Page, PageRequest } from "@/lib/pagination";
import { UserFacingError } from "@/lib/errors";
import { countAgainstLimit, rateLimitRef } from "@/lib/rate-limit";

import {
  reviewReportLimits,
  reviewReportReasonLabels,
  type ModerateReviewInput,
  type Rating,
  type ReportReviewInput,
  type ReviewReportReason,
  type ReviewStatus,
} from "../types";
import { aboutReview, recordReviewEvent, reviewHistory, reviewRef, reviewsRef, technicianReviewsLink, writeRating } from "./repository";

/**
 * Reporting and moderating reviews. Nobody but the customer can change what a
 * review says. An administrator can only take it down or put it back, always
 * with a reason, and the rating follows in the same transaction.
 */
const REVIEW_NOT_FOUND = "This review could not be found.";
const reportsRef = () => adminDb().collection(collections.reviewReports);

/** Asks administrators to look at a published review. Once per person and review. */
export async function reportReview(reporter: { uid: string; role: "customer" | "technician" }, input: ReportReviewInput): Promise<{ created: boolean }> {
  const ref = reportsRef().doc(`${input.reviewId}_${reporter.uid}`);
  const created = await adminDb().runTransaction(async (tx) => {
    const [reviewSnap, existing, usage] = await tx.getAll(reviewRef(input.reviewId), ref, rateLimitRef("review-reports", reporter.uid));
    const review = reviewSnap.data() as ReviewDoc | undefined;
    if (!review || review.status !== "published") throw new UserFacingError(REVIEW_NOT_FOUND);
    // Technicians act on their own reviews only; customers don't report themselves.
    if (reporter.role === "technician" && review.technicianId !== reporter.uid) throw new UserFacingError(REVIEW_NOT_FOUND);
    if (review.customerId === reporter.uid) throw new UserFacingError("This is your own review. You can change it on the booking's page.");
    if (existing.exists) return false;
    countAgainstLimit(tx, usage, reviewReportLimits, "You've sent several reports today. We'll look at those first.");
    tx.create(ref, {
      reviewId: input.reviewId,
      technicianId: review.technicianId,
      reporterId: reporter.uid,
      reporterRole: reporter.role,
      reason: input.reason,
      details: input.details,
      status: "open",
      createdAt: FieldValue.serverTimestamp(),
      resolvedAt: null,
    } satisfies Record<keyof ReviewReportDoc, unknown>);
    tx.update(reviewSnap.ref, { reported: true });
    return true;
  });
  if (created) {
    await notifyAdmins(`review-report:${ref.id}`, {
      type: "admin_alert",
      title: "A review was reported",
      body: reviewReportReasonLabels[input.reason],
      link: `/admin/reviews/${input.reviewId}`,
      entity: { type: "review", id: input.reviewId },
    });
  }
  return { created };
}

/** Which of these reviews this person has already reported. */
export async function reportedBy(uid: string, reviewIds: string[]): Promise<Set<string>> {
  if (reviewIds.length === 0) return new Set();
  const snaps = await adminDb().getAll(...reviewIds.map((id) => reportsRef().doc(`${id}_${uid}`)));
  return new Set(snaps.filter((s) => s.exists).map((s) => s.get("reviewId") as string));
}

// ── Administrators ──────────────────────────────────────────────────────────

/** Keeps a review up or takes it down, and answers every open report about it. */
export async function moderateReview(actor: AdminActor, input: ModerateReviewInput): Promise<void> {
  assertAdmin(actor);
  const { reviewId, decision, reason } = input;
  await adminDb().runTransaction(async (tx) => {
    const snap = await tx.get(reviewRef(reviewId));
    const review = snap.data() as ReviewDoc | undefined;
    if (!review) throw new UserFacingError(REVIEW_NOT_FOUND);
    const to: ReviewStatus = decision === "hide" ? "hidden" : "published";
    const changed = review.status !== to;
    if (!changed && !review.reported) return; // nothing to decide
    const [technician, openReports] = await Promise.all([
      tx.get(refs.technician(review.technicianId)),
      tx.get(reportsRef().where("reviewId", "==", reviewId).where("status", "==", "open")),
    ]);
    const now = FieldValue.serverTimestamp();
    tx.update(snap.ref, {
      status: to,
      reported: false,
      moderation: { by: actor.uid, reason, at: now },
      updatedAt: now,
    });
    recordReviewEvent(tx, reviewId, {
      type: changed ? (to === "hidden" ? "hidden" : "restored") : "kept",
      rating: review.rating,
      comment: review.comment,
      actorId: actor.uid,
      actorRole: "admin",
      reason,
    });
    recordAudit(tx, actor, {
      action: changed ? (to === "hidden" ? "review_hidden" : "review_restored") : "review_kept",
      target: { type: "review", id: reviewId, label: `${review.rating}-star review of ${review.serviceName}`, link: adminLinks.review(reviewId) },
      reason,
    });
    if (changed) {
      writeRating(tx, technician, to === "hidden" ? { remove: review.rating } : { add: review.rating });
      notify(tx, review.customerId, {
        type: "account",
        title: to === "hidden" ? "We took down your review" : "Your review is visible again",
        body: reason,
        link: customerLinks.booking(reviewId),
        ...aboutReview(reviewId),
      });
    }
    for (const d of openReports.docs) {
      const report = d.data() as ReviewReportDoc;
      tx.update(d.ref, { status: "resolved", resolvedAt: now });
      notify(tx, report.reporterId, {
        type: "account",
        title: "We've looked at the review you reported",
        body: to === "hidden" ? "We took it down." : "It follows our rules, so it stays up.",
        link: report.reporterRole === "technician" ? technicianReviewsLink : `/customer/technicians/${review.technicianId}`,
        ...aboutReview(reviewId),
      });
    }
  });
}

export const reviewFilters = ["reported", "published", "hidden"] as const;
export type ReviewFilter = (typeof reviewFilters)[number];

export type AdminReviewRow = {
  id: string;
  rating: Rating;
  comment: string | null;
  status: ReviewStatus;
  reported: boolean;
  serviceName: string;
  customerName: string;
  technicianName: string;
  createdAt: string;
};

async function toRows(reviews: { id: string; r: ReviewDoc }[]): Promise<AdminReviewRow[]> {
  const [customers, technicians] = await Promise.all([
    displayNames(collections.customers, reviews.map(({ r }) => r.customerId)),
    displayNames(collections.technicians, reviews.map(({ r }) => r.technicianId)),
  ]);
  return reviews.map(({ id, r }) => ({
    id,
    rating: r.rating,
    comment: r.comment,
    status: r.status,
    reported: r.reported,
    serviceName: r.serviceName,
    customerName: customers.get(r.customerId) ?? "Unknown",
    technicianName: technicians.get(r.technicianId) ?? "Unknown",
    createdAt: iso(r.createdAt)!,
  }));
}

export async function listReviewsPage(actor: AdminActor, filter: ReviewFilter, page: PageRequest): Promise<Page<AdminReviewRow>> {
  assertAdmin(actor);
  const query: Query = filter === "reported" ? reviewsRef().where("reported", "==", true) : reviewsRef().where("status", "==", filter);
  return scanPage({
    query: query.orderBy("createdAt", "desc"),
    after: await resolveCursor(reviewsRef(), page.after),
    keep: (docs) => toRows(docs.map((d) => ({ id: d.id, r: d.data() as ReviewDoc }))),
  });
}

export async function countReportedReviews(actor: AdminActor): Promise<number> {
  assertAdmin(actor);
  return (await reviewsRef().where("reported", "==", true).count().get()).data().count;
}

export type AdminReviewView = AdminReviewRow & {
  technicianId: string;
  history: { type: ReviewEventDoc["type"]; rating: Rating; comment: string | null; reason: string | null; by: "customer" | "admin"; at: string }[];
  reports: { id: string; reporterRole: "customer" | "technician"; reason: ReviewReportReason; details: string | null; status: "open" | "resolved"; createdAt: string }[];
};

/** One review with every version of it, every decision and every report. */
export async function getAdminReview(actor: AdminActor, reviewId: string): Promise<AdminReviewView | null> {
  assertAdmin(actor);
  const review = (await reviewRef(reviewId).get()).data() as ReviewDoc | undefined;
  if (!review) return null;
  const [[row], history, reports] = await Promise.all([
    toRows([{ id: reviewId, r: review }]),
    reviewHistory(reviewId).orderBy("at", "asc").get(),
    reportsRef().where("reviewId", "==", reviewId).get(),
  ]);
  return {
    ...row,
    technicianId: review.technicianId,
    history: history.docs.map((d) => {
      const e = d.data() as ReviewEventDoc;
      return { type: e.type, rating: e.rating, comment: e.comment, reason: e.reason, by: e.actorRole, at: iso(e.at)! };
    }),
    reports: reports.docs
      .map((d) => {
        const r = d.data() as ReviewReportDoc;
        return { id: d.id, reporterRole: r.reporterRole, reason: r.reason, details: r.details, status: r.status, createdAt: iso(r.createdAt)! };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}
