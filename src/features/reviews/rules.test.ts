import { describe, expect, it } from "vitest";

import { bookingStatuses } from "@/features/bookings/types";

import { MAX_REVIEW_EDITS, REVIEW_DAYS, REVIEW_EDIT_DAYS, changeRating, editWindow, ratingSummary, reviewWindow, toRatingCounts } from "./rules";
import { writeReviewSchema, type Rating } from "./types";

const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 24);

describe("who can review", () => {
  it("only a completed job, for a limited time", () => {
    const open = bookingStatuses.filter((status) => reviewWindow({ status, completedAtMs: now - DAY }, now).open);
    expect(open).toEqual(["completed"]);
    expect(reviewWindow({ status: "completed", completedAtMs: null }, now).open).toBe(false);
    expect(reviewWindow({ status: "completed", completedAtMs: now - REVIEW_DAYS * DAY + 1 }, now).open).toBe(true);
    expect(reviewWindow({ status: "completed", completedAtMs: now - REVIEW_DAYS * DAY }, now).open).toBe(false);
  });

  it("allows a few early changes, and none once it's taken down", () => {
    const review = { status: "published" as const, createdAtMs: now - DAY, editCount: 0 };
    expect(editWindow(review, now)).toMatchObject({ open: true, editsLeft: MAX_REVIEW_EDITS });
    expect(editWindow({ ...review, editCount: MAX_REVIEW_EDITS }, now).open).toBe(false);
    expect(editWindow({ ...review, createdAtMs: now - REVIEW_EDIT_DAYS * DAY }, now).open).toBe(false);
    expect(editWindow({ ...review, status: "hidden" }, now).open).toBe(false);
  });

  it("accepts whole stars from 1 to 5 only, and ignores anything else sent along", () => {
    const parse = (rating: unknown) => writeReviewSchema.safeParse({ bookingId: "b1", rating, comment: " " });
    expect(parse("4")).toMatchObject({ success: true, data: { rating: 4, comment: null } });
    for (const bad of ["0", "6", "4.5", "", "five", null, -1]) expect(parse(bad).success, String(bad)).toBe(false);
    const sent = writeReviewSchema.parse({ bookingId: "b1", rating: 5, comment: "Great", ratingAverage: 5, technicianId: "tina", status: "published" });
    expect(Object.keys(sent).sort()).toEqual(["bookingId", "comment", "rating"]);
  });
});

describe("rating summary", () => {
  it("is worked out from the counts of published reviews", () => {
    expect(ratingSummary([0, 0, 0, 0, 0])).toEqual({ ratingCounts: [0, 0, 0, 0, 0], ratingCount: 0, ratingAverage: 0 });
    expect(ratingSummary([1, 0, 0, 0, 2])).toMatchObject({ ratingCount: 3, ratingAverage: 3.67 });
  });

  it("matches a full recount after any mix of new, changed and removed reviews", () => {
    let counts = toRatingCounts(undefined);
    const live: Rating[] = [];
    for (let i = 0; i < 200; i++) {
      const rating = ((i * 7) % 5) + 1 as Rating;
      if (i % 3 === 2) {
        const [removed] = live.splice(i % live.length, 1);
        counts = changeRating(counts, { remove: removed });
      } else if (i % 5 === 4) {
        const at = i % live.length;
        counts = changeRating(counts, { remove: live[at], add: rating });
        live[at] = rating;
      } else {
        live.push(rating);
        counts = changeRating(counts, { add: rating });
      }
      const mean = live.length === 0 ? 0 : live.reduce((a, b) => a + b, 0) / live.length;
      const summary = ratingSummary(counts);
      expect(summary.ratingCount).toBe(live.length);
      expect(summary.ratingAverage).toBeCloseTo(mean, 1);
    }
  });

  it("starts from nothing when a profile has no counts, whatever average it claims", () => {
    expect(toRatingCounts(undefined)).toEqual([0, 0, 0, 0, 0]);
    expect(toRatingCounts([2, -1, 1.9])).toEqual([2, 0, 1, 0, 0]);
  });
});
