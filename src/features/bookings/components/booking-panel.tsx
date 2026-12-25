import Link from "next/link";

import { Panel } from "@/components/app-shell/page-header";
import { FormAlert } from "@/components/forms/form-alert";
import { Conversation } from "@/features/messages/components/conversation";
import { getConversation } from "@/features/messages/server/repository";
import { PaymentPanel } from "@/features/payments/components/payment-panel";
import { BookingReviewPanel } from "@/features/reviews/components/booking-review-panel";
import { BookingSupportPanel } from "@/features/support/components/booking-support-panel";
import { formatDateTime, formatLkr } from "@/lib/format";
import { getT } from "@/i18n/server";

import { bookingModeLabels, bookingStatusLabels } from "../types";
import type { BookingView } from "../views";
import { canReschedule } from "../reschedule";
import { BookingActions } from "./booking-actions";
import {
  BookingProgress,
  BookingStatusBadge,
  formatVisitSlot,
  NextSteps,
  QuotationCard,
  TechnicianCard,
} from "./booking-display";
import { CompletionPanel } from "./completion-panel";
import { ReschedulePanel } from "./reschedule-panel";

const roleNames = { customer: "the customer", technician: "the technician", admin: "Handy Ceylon", system: "Handy Ceylon" };

/** The job as one party sees it: status, next steps, people, quotations, payment, messages and history. */
export async function BookingPanel({
  booking,
  audience,
  viewerUid,
}: {
  booking: BookingView;
  /** Admins see everything read-only, plus cancellation when the state machine allows it. */
  audience: "customer" | "technician" | "admin";
  viewerUid: string;
}) {
  const t = await getT();
  // Only the customer and the technician: for an administrator this is null (see features/messages/server/moderation.ts).
  const conversation = booking.conversationId ? await getConversation(viewerUid, booking.conversationId) : null;
  const visitFeeLabel = booking.mode === "urgent" ? t("Inspection fee") : t("Visit fee");

  return (
    <div className="min-w-0 space-y-5">
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-foreground">
            {t("Job status")}{" "}<span className="font-normal text-muted-foreground">· {t(bookingModeLabels[booking.mode])}</span>
          </h2>
          <BookingStatusBadge status={booking.status} className="px-3 py-1 text-sm" />
        </div>
        <div className="mt-5 space-y-5">
          <BookingProgress mode={booking.mode} status={booking.status} cancelledFrom={booking.cancellation?.fromStatus} />
          {audience === "admin" ? null : <NextSteps status={booking.status} audience={audience} mode={booking.mode} />}
          {booking.cancellation ? (
            <FormAlert tone="info" title={t("Cancelled by {role}", { role: t(roleNames[booking.cancellation.by]) })}>
              <p>{booking.cancellation.reason}</p>
              {booking.cancellation.inspectionFeeDue ? (
                <p className="mt-1">
                  {t("The agreed {visitFeeLabel} of {inspectionFee} is due.", { visitFeeLabel: visitFeeLabel.toLowerCase(), inspectionFee: formatLkr(booking.inspectionFeeLkr) })}
                </p>
              ) : null}
            </FormAlert>
          ) : null}
          <dl className="grid gap-4 text-sm sm:grid-cols-3">
            {booking.mode !== "quote_online" ? (
              <div>
                <dt className="text-muted-foreground">{visitFeeLabel}</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {booking.inspectionFeeLkr > 0 ? formatLkr(booking.inspectionFeeLkr) : t("Free")}
                </dd>
              </div>
            ) : null}
            {booking.scheduledVisit ? (
              <div>
                <dt className="text-muted-foreground">{t("Agreed visit")}</dt>
                <dd className="mt-0.5 font-medium text-foreground">{formatVisitSlot(booking.scheduledVisit, t)}</dd>
              </div>
            ) : null}
            {booking.etaMinutes && !booking.arrivedAt ? (
              <div>
                <dt className="text-muted-foreground">{t("Arrival estimate")}</dt>
                <dd className="mt-0.5 font-medium text-foreground">{t("About {etaMinutes} minutes after confirming", { etaMinutes: booking.etaMinutes })}</dd>
              </div>
            ) : null}
            {booking.agreedTotalLkr !== null ? (
              <div>
                <dt className="text-muted-foreground">{t("Agreed price")}</dt>
                <dd className="mt-0.5 font-medium text-foreground">{formatLkr(booking.agreedTotalLkr)}</dd>
              </div>
            ) : null}
          </dl>
          {booking.technicianMessage ? (
            <p className="border-l-2 pl-3 text-sm text-muted-foreground italic">“{booking.technicianMessage}”</p>
          ) : null}
          <BookingActions booking={booking} audience={audience === "technician" ? "technician" : "customer"} />
        </div>
      </Panel>

      <CompletionPanel booking={booking} audience={audience} viewerUid={viewerUid} />
      {audience === "customer" && booking.status === "completed" ? (
        <BookingReviewPanel bookingId={booking.id} customerUid={viewerUid} technicianName={booking.technician?.displayName ?? t("the technician")} />
      ) : null}

      {booking.reschedules.length > 0 || canReschedule(booking.mode, booking.status) ? (
        <Panel
          title={t("Visit time")}
          description={
            booking.scheduledVisit
              ? t("Booked for {scheduledVisit}. Either side can ask to move it until the technician sets off; the other side approves.", { scheduledVisit: formatVisitSlot(booking.scheduledVisit, t) })
              : t("No visit time is booked yet. Either side can propose one; the other side approves.")
          }
        >
          <ReschedulePanel booking={booking} audience={audience} />
        </Panel>
      ) : null}

      {audience !== "technician" && booking.technician ? (
        <Panel title={audience === "admin" ? t("Technician") : t("Your technician")}>
          <TechnicianCard technician={booking.technician} />
        </Panel>
      ) : null}

      <PaymentPanel viewer={{ uid: viewerUid, role: audience }} bookingId={booking.id} />

      {booking.quotations.length > 0 ? (
        <Panel title={t("Quotations")} description={t("Every version is kept, including any accepted earlier.")}>
          <div className="space-y-4">
            {booking.quotations.map((q) => (
              <QuotationCard key={q.id} quotation={q} audience={audience === "technician" ? "technician" : "customer"} />
            ))}
          </div>
        </Panel>
      ) : null}

      {conversation ? (
        <Panel title={t("Messages")}>
          <Conversation
            conversation={conversation}
            otherName={audience === "customer" ? (booking.technician?.displayName ?? t("your technician")) : t("the customer")}
            emptyHint={t("Use messages to agree details about the job's scope and timing.")}
          />
        </Panel>
      ) : null}

      {audience === "customer" ? <BookingSupportPanel bookingId={booking.id} customerUid={viewerUid} /> : null}

      {audience === "admin" ? (
        <Panel title={t("Messages")}>
          <p className="text-sm text-muted-foreground">
            {t.rich("Messages are private to the customer and the technician. If one of them reports the conversation, you can read it under <a>Message reports</a>.", { a: (text) => <Link href="/admin/reports" className="font-medium text-primary hover:underline">{text}</Link> })}
          </p>
        </Panel>
      ) : null}

      <Panel title={t("Job history")}>
        <ol className="space-y-3">
          {booking.history.map((event, i) => (
            <li key={`${event.at}-${i}`} className="flex gap-3 text-sm">
              <span className="mt-1.5 size-2 shrink-0 rounded-[2px] bg-primary" aria-hidden="true" />
              <div>
                <p className="font-medium text-foreground">
                  {event.from === event.to ? t("Visit time") : t(bookingStatusLabels[event.to])}{" "}
                  <span className="font-normal text-muted-foreground">{t("by {role}", { role: t(roleNames[event.actorRole]) })}</span>
                </p>
                <p className="text-muted-foreground">{formatDateTime(new Date(event.at), t.locale)}</p>
                {event.note ? <p className="mt-0.5 text-muted-foreground">{t.message(event.note)}</p> : null}
              </div>
            </li>
          ))}
        </ol>
      </Panel>
    </div>
  );
}
