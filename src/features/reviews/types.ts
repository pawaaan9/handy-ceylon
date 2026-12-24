import { z } from "zod";

import { bookingIdSchema } from "@/features/bookings/schemas";

export const ratings = [1, 2, 3, 4, 5] as const;
export type Rating = (typeof ratings)[number];
export const ratingLabels: Record<Rating, string> = { 1: "Poor", 2: "Fair", 3: "Good", 4: "Very good", 5: "Excellent" };

export const reviewStatuses = ["published", "hidden"] as const;
export type ReviewStatus = (typeof reviewStatuses)[number];

export const MAX_REVIEW_LENGTH = 1000;

/** The booking id is the review id, so a booking can't have two. */
export const reviewIdSchema = bookingIdSchema;
export const writeReviewSchema = z.object({
  bookingId: bookingIdSchema,
  rating: z.coerce
    .number<string | number>({ error: "Choose a rating" })
    .refine((v): v is Rating => (ratings as readonly number[]).includes(v), "Choose from 1 to 5 stars"),
  comment: z
    .string()
    .trim()
    .max(MAX_REVIEW_LENGTH, `Keep it under ${MAX_REVIEW_LENGTH.toLocaleString("en-LK")} characters`)
    .default("")
    .transform((v) => v || null),
});
export type WriteReviewInput = z.output<typeof writeReviewSchema>;

export const reviewReportReasons = ["abusive", "fake", "wrong_job", "privacy", "spam", "other"] as const;
export type ReviewReportReason = (typeof reviewReportReasons)[number];
export const reviewReportReasonLabels: Record<ReviewReportReason, string> = {
  abusive: "Abusive or threatening",
  fake: "Dishonest or not about a real experience",
  wrong_job: "About a different job or person",
  privacy: "Shares personal details",
  spam: "Spam or advertising",
  other: "Something else",
};
export const reviewReportLimits = [{ name: "day", limit: 10, windowMs: 86_400_000 }] as const;

export const reportReviewSchema = z.object({
  reviewId: reviewIdSchema,
  reason: z.enum(reviewReportReasons, "Choose a reason"),
  details: z
    .string()
    .trim()
    .max(500, "Keep it under 500 characters")
    .default("")
    .transform((v) => v || null),
});
export type ReportReviewInput = z.output<typeof reportReviewSchema>;

export const moderationDecisions = ["keep", "hide"] as const;
export const moderateReviewSchema = z.object({
  reviewId: reviewIdSchema,
  decision: z.enum(moderationDecisions, "Choose a decision"),
  reason: z.string().trim().min(5, "Give a reason (at least 5 characters)").max(500, "Keep it under 500 characters"),
});
export type ModerateReviewInput = z.output<typeof moderateReviewSchema>;

// ── Views ───────────────────────────────────────────────────────────────────

/** A review as other customers and the technician see it: first name only, no ids. */
export type PublicReviewView = {
  id: string;
  rating: Rating;
  comment: string | null;
  customerFirstName: string;
  serviceName: string;
  edited: boolean;
  createdAt: string;
};

/** The customer's own review of a booking, with what they can still do. */
export type MyReviewView = {
  rating: Rating;
  comment: string | null;
  status: ReviewStatus;
  hiddenReason: string | null;
  createdAt: string;
  /** Null when it can't be changed any more. */
  editableUntil: string | null;
  editsLeft: number;
};
