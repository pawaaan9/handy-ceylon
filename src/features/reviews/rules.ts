import type { BookingStatus } from "@/features/bookings/types";

import type { Rating, ReviewStatus } from "./types";

/** The review rules as pure functions, so the page, the server and the tests share one definition. */
const DAY_MS = 86_400_000;
export const REVIEW_DAYS = 90;
export const REVIEW_EDIT_DAYS = 14;
export const MAX_REVIEW_EDITS = 2;

export type ReviewWindow = { open: true; until: number } | { open: false; reason: string };

/** Whether this booking can be reviewed. Only a completed job can, for a limited time. */
export function reviewWindow(booking: { status: BookingStatus; completedAtMs: number | null }, now: number): ReviewWindow {
  if (booking.status !== "completed" || booking.completedAtMs === null) {
    return { open: false, reason: "You can review a job once it's completed." };
  }
  const until = booking.completedAtMs + REVIEW_DAYS * DAY_MS;
  return now < until
    ? { open: true, until }
    : { open: false, reason: `Reviews close ${REVIEW_DAYS} days after a job is completed.` };
}

export type EditWindow = { open: true; until: number; editsLeft: number } | { open: false; reason: string };

/** Whether the customer can still change their review. */
export function editWindow(review: { status: ReviewStatus; createdAtMs: number; editCount: number }, now: number): EditWindow {
  if (review.status === "hidden") return { open: false, reason: "Handy Ceylon took this review down, so it can't be changed." };
  const until = review.createdAtMs + REVIEW_EDIT_DAYS * DAY_MS;
  if (now >= until) return { open: false, reason: `Reviews can be changed for ${REVIEW_EDIT_DAYS} days after posting.` };
  const editsLeft = MAX_REVIEW_EDITS - review.editCount;
  if (editsLeft <= 0) return { open: false, reason: `You've already changed this review ${MAX_REVIEW_EDITS} times.` };
  return { open: true, until, editsLeft };
}

// ── Rating summary ──────────────────────────────────────────────────────────

/** How many published reviews gave 1, 2, 3, 4 and 5 stars. */
export type RatingCounts = [number, number, number, number, number];

export const toRatingCounts = (stored: readonly number[] | undefined): RatingCounts =>
  [0, 1, 2, 3, 4].map((i) => Math.max(0, Math.trunc(stored?.[i] ?? 0))) as RatingCounts;

/** The counts after one review stops counting, starts counting, or both (an edit). */
export function changeRating(counts: RatingCounts, change: { remove?: Rating; add?: Rating }): RatingCounts {
  const next = [...counts] as RatingCounts;
  if (change.remove) next[change.remove - 1] = Math.max(0, next[change.remove - 1] - 1);
  if (change.add) next[change.add - 1] += 1;
  return next;
}

/** What technician profiles store and show. Always worked out from the counts, never passed in. */
export function ratingSummary(counts: RatingCounts) {
  const ratingCount = counts.reduce((sum, n) => sum + n, 0);
  const total = counts.reduce((sum, n, i) => sum + n * (i + 1), 0);
  return { ratingCounts: counts, ratingCount, ratingAverage: ratingCount === 0 ? 0 : Math.round((total / ratingCount) * 100) / 100 };
}
