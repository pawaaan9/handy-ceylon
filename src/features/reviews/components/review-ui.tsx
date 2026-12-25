import { Star } from "lucide-react";

import { ActionForm, type ActionField } from "@/components/forms/action-form";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

import { reportReviewAction } from "../server/actions";
import {
  MAX_REVIEW_LENGTH,
  ratingLabels,
  ratings,
  reviewReportReasonLabels,
  reviewReportReasons,
  type MyReviewView,
  type PublicReviewView,
  type Rating,
} from "../types";

export function Stars({ rating, className }: { rating: Rating; className?: string }) {
  const t = useT();
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)} role="img" aria-label={t("{rating} out of 5 stars", { rating })}>
      {ratings.map((n) => (
        <Star key={n} className={cn("size-4", n <= rating ? "fill-clay text-clay" : "text-muted-foreground/40")} aria-hidden="true" />
      ))}
    </span>
  );
}

/** The average with how many reviews gave each number of stars, all from published reviews. */
export function RatingBreakdown({ average, count, counts }: { average: number; count: number; counts: readonly number[] }) {
  const t = useT();
  if (count === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
      <div>
        <p className="text-4xl font-semibold text-foreground tabular-nums">{average.toFixed(1)}</p>
        <p className="text-sm text-muted-foreground">
          {t.n(count, "{n} review", "{n} reviews")}
        </p>
      </div>
      <ul className="min-w-52 flex-1 space-y-1.5 text-sm" aria-label={t("Reviews by number of stars")}>
        {[...ratings].reverse().map((n) => {
          const amount = counts[n - 1] ?? 0;
          return (
            <li key={n} className="flex items-center gap-2">
              <span className="flex w-8 items-center gap-1 text-muted-foreground tabular-nums">
                {n}
                <Star className="size-3.5 fill-clay text-clay" aria-hidden="true" />
              </span>
              <span className="h-2 flex-1 overflow-hidden rounded-sm bg-muted" aria-hidden="true">
                <span className="block h-full rounded-sm bg-clay" style={{ width: `${(amount / count) * 100}%` }} />
              </span>
              <span className="w-8 text-right text-muted-foreground tabular-nums">
                {amount}
                <span className="sr-only">{" "}{t("with {n} stars", { n })}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Published reviews. `reported` holds the ones this viewer has already reported. */
export function ReviewList({ reviews, reported }: { reviews: PublicReviewView[]; reported: Set<string> }) {
  const t = useT();
  return (
    <ul className="divide-y">
      {reviews.map((r) => (
        <li key={r.id} className="space-y-2 py-4 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Stars rating={r.rating} />
            <span className="text-sm font-medium text-foreground">{r.customerFirstName}</span>
            <span className="text-sm text-muted-foreground">
              {t(r.serviceName)} · {formatDate(r.createdAt, t.locale)}
              {r.edited ? t(" · edited") : ""}
            </span>
          </div>
          {r.comment ? <p className="text-sm break-words whitespace-pre-line text-foreground">{r.comment}</p> : null}
          {reported.has(r.id) ? (
            <p className="text-xs text-muted-foreground">{t("You reported this review.")}</p>
          ) : (
            <ActionForm
              action={reportReviewAction}
              values={{ reviewId: r.id }}
              openLabel={t("Report#action")}
              title={t("Report this review")}
              openSize="sm"
              submitLabel={t("Send report")}
              tone="outline"
              intro={t("Handy Ceylon checks reported reviews. A review stays up if it's an honest account, even a critical one.")}
              fields={[
                {
                  name: "reason",
                  label: t("What's wrong with it?"),
                  type: "select",
                  options: reviewReportReasons.map((value) => ({ value, label: reviewReportReasonLabels[value] })),
                },
                { name: "details", label: t("Details (optional)"), type: "textarea" },
              ]}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

export const reviewFields = (review?: Pick<MyReviewView, "rating" | "comment">): ActionField[] => [
  {
    name: "rating",
    label: "Your rating",
    type: "rating",
    defaultValue: review ? String(review.rating) : undefined,
    options: ratings.map((n) => ({ value: String(n), label: ratingLabels[n] })),
  },
  {
    name: "comment",
    label: "Your review (optional)",
    type: "textarea",
    maxLength: MAX_REVIEW_LENGTH,
    defaultValue: review?.comment ?? undefined,
    description: "Shown on the technician's profile with your first name. Leave out phone numbers and addresses.",
  },
];
