import { Panel } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { FormAlert } from "@/components/forms/form-alert";
import { formatDate } from "@/lib/format";

import { editReviewAction, submitReviewAction } from "../server/actions";
import { getBookingReview } from "../server/repository";
import { Stars, reviewFields } from "./review-ui";

/** The customer's review of a completed booking: write it, see it, or change it while that's allowed. */
export async function BookingReviewPanel({ bookingId, customerUid, technicianName }: { bookingId: string; customerUid: string; technicianName: string }) {
  const found = await getBookingReview(customerUid, bookingId);
  if (!found || (!found.review && !found.canReviewUntil)) return null;
  const { review, canReviewUntil } = found;
  if (!review) {
    return (
      <Panel title={`How did ${technicianName} do?`} description={`Your review helps others choose. You can write one until ${formatDate(canReviewUntil!)}.`}>
        <ActionForm action={submitReviewAction} values={{ bookingId }} fields={reviewFields()} openLabel="Write a review" submitLabel="Post review" />
      </Panel>
    );
  }
  return (
    <Panel title="Your review">
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <Stars rating={review.rating} />
          <span className="text-muted-foreground">{formatDate(review.createdAt)}</span>
        </div>
        {review.comment ? <p className="break-words whitespace-pre-line text-foreground">{review.comment}</p> : null}
        {review.status === "hidden" ? (
          <FormAlert tone="info" title="Handy Ceylon took this review down">
            <p className="break-words">{review.hiddenReason}</p>
          </FormAlert>
        ) : null}
        {review.editableUntil ? (
          <ActionForm
            action={editReviewAction}
            values={{ bookingId }}
            fields={reviewFields(review)}
            openLabel="Change my review"
            title="Change your review"
            submitLabel="Save changes"
            tone="outline"
            intro={`You can change it ${review.editsLeft === 1 ? "once more" : `${review.editsLeft} more times`}, until ${formatDate(review.editableUntil)}.`}
          />
        ) : null}
      </div>
    </Panel>
  );
}
