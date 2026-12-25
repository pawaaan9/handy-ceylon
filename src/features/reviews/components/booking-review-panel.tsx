import { Panel } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { FormAlert } from "@/components/forms/form-alert";
import { formatDate } from "@/lib/format";
import { getT } from "@/i18n/server";

import { editReviewAction, submitReviewAction } from "../server/actions";
import { getBookingReview } from "../server/repository";
import { Stars, reviewFields } from "./review-ui";

/** The customer's review of a completed booking: write it, see it, or change it while that's allowed. */
export async function BookingReviewPanel({ bookingId, customerUid, technicianName }: { bookingId: string; customerUid: string; technicianName: string }) {
  const t = await getT();
  const found = await getBookingReview(customerUid, bookingId);
  if (!found || (!found.review && !found.canReviewUntil)) return null;
  const { review, canReviewUntil } = found;
  if (!review) {
    return (
      <Panel title={t("How did {technicianName} do?", { technicianName })} description={t("Your review helps others choose. You can write one until {canReviewUntil}.", { canReviewUntil: formatDate(canReviewUntil!, t.locale) })}>
        <ActionForm action={submitReviewAction} values={{ bookingId }} fields={reviewFields()} openLabel={t("Write a review")} submitLabel={t("Post review")} />
      </Panel>
    );
  }
  return (
    <Panel title={t("Your review")}>
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <Stars rating={review.rating} />
          <span className="text-muted-foreground">{formatDate(review.createdAt, t.locale)}</span>
        </div>
        {review.comment ? <p className="break-words whitespace-pre-line text-foreground">{review.comment}</p> : null}
        {review.status === "hidden" ? (
          <FormAlert tone="info" title={t("Handy Ceylon took this review down")}>
            <p className="break-words">{review.hiddenReason}</p>
          </FormAlert>
        ) : null}
        {review.editableUntil ? (
          <ActionForm
            action={editReviewAction}
            values={{ bookingId }}
            fields={reviewFields(review)}
            openLabel={t("Change my review")}
            title={t("Change your review")}
            submitLabel={t("Save changes")}
            tone="outline"
            intro={t("You can change it {value}, until {editableUntil}.", { value: review.editsLeft === 1 ? t("once more") : t("{editsLeft} more times", { editsLeft: review.editsLeft }), editableUntil: formatDate(review.editableUntil, t.locale) })}
          />
        ) : null}
      </div>
    </Panel>
  );
}
