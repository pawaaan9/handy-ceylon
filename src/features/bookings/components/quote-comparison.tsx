import { Clock, Inbox } from "lucide-react";

import { FoldedConversation } from "@/features/messages/components/conversation";
import type { ConversationView } from "@/features/messages/schemas";
import { formatDate, formatLkr } from "@/lib/format";
import { useT } from "#i18n";

import type { RemoteQuotationView, VisitOfferView } from "../views";
import { QuotationCard, TechnicianCard } from "./booking-display";
import { SelectOfferForm, SelectQuotationButton } from "./quote-selection";

/** Conversations by id. */
type Threads = Record<string, ConversationView | null>;

function EmptyResponses({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex flex-col items-center rounded-lg border border-dashed bg-card px-6 py-12 text-center">
      <span className="flex size-12 items-center justify-center rounded-md bg-brand-soft text-primary">
        <Inbox className="size-6" aria-hidden="true" />
      </span>
      <h3 className="mt-4 font-semibold text-foreground">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>
    </div>
  );
}

function Thread({ conversationId, threads, name }: { conversationId: string | null; threads: Threads; name: string }) {
  const t = useT();
  const conversation = conversationId ? threads[conversationId] : null;
  if (!conversation) return null;
  return (
    <FoldedConversation
      conversation={conversation}
      otherName={name}
      emptyHint={t("Ask about the scope, materials or timing before you choose.")}
    />
  );
}

/** Technician Visit: compare visit offers (fee, times, profile) and choose one. */
export function VisitOffersComparison({
  requestId,
  offers,
  threads,
  canSelect,
}: {
  requestId: string;
  offers: VisitOfferView[];
  threads: Threads;
  canSelect: boolean;
}) {
  const t = useT();
  if (offers.length === 0) {
    return (
      <EmptyResponses
        title={t("No visit offers yet")}
        description={t("Technicians who cover your area will offer a visit fee and times. New offers appear here by themselves.")}
      />
    );
  }
  return (
    <ul className="space-y-4" aria-label={t("Visit offers, lowest fee first")}>
      {offers.map((offer) => {
        const name = offer.technician?.displayName ?? t("This technician");
        return (
          <li key={offer.technicianId} className="space-y-4 rounded-lg border bg-card p-5">
            {offer.technician ? <TechnicianCard technician={offer.technician} compact /> : null}
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-t pt-4">
              <p className="text-sm text-muted-foreground">
                {t("Visit fee")}{" "}<span className="text-xs">{t("(visit and inspection only — repairs are quoted after)")}</span>
              </p>
              <p className="text-2xl font-semibold text-foreground tabular-nums">
                {offer.inspectionFeeLkr > 0 ? formatLkr(offer.inspectionFeeLkr) : t("Free")}
              </p>
            </div>
            {offer.message ? <p className="border-l-2 pl-3 text-sm text-muted-foreground italic">“{offer.message}”</p> : null}
            {canSelect && offer.status === "pending" && offer.technician?.verified ? (
              <SelectOfferForm
                requestId={requestId}
                technicianId={offer.technicianId}
                technicianName={name}
                proposedVisits={offer.proposedVisits}
                inspectionFeeLkr={offer.inspectionFeeLkr}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                {offer.status === "selected" ? t("You chose this offer.") : t("This offer can't be selected right now.")}
              </p>
            )}
            <Thread conversationId={offer.conversationId} threads={threads} name={name} />
          </li>
        );
      })}
    </ul>
  );
}

/** Quote Online: compare sealed quotations (price, timeline, scope, profile) and select one. */
export function RemoteQuotationsComparison({
  quotations,
  threads,
  canSelect,
}: {
  quotations: RemoteQuotationView[];
  threads: Threads;
  canSelect: boolean;
}) {
  const t = useT();
  if (quotations.length === 0) {
    return (
      <EmptyResponses
        title={t("No quotations yet")}
        description={t("Technicians who cover your area will quote from your description, photos and measurements. New quotations appear here by themselves.")}
      />
    );
  }
  return (
    <ul className="space-y-5" aria-label={t("Quotations, lowest price first")}>
      {quotations.map((q) => {
        const name = q.technician?.displayName ?? t("This technician");
        const selectable = canSelect && q.status === "submitted" && Boolean(q.technician?.verified);
        return (
          <li key={q.id} className="space-y-4 rounded-lg border bg-card p-5">
            {q.technician ? <TechnicianCard technician={q.technician} compact /> : null}
            <div className="flex flex-wrap gap-x-6 gap-y-1 border-t pt-4 text-sm">
              <p>
                <span className="text-muted-foreground">{t("Total")}{" "}</span>
                <span className="text-xl font-semibold text-foreground tabular-nums">{formatLkr(q.totalLkr)}</span>
              </p>
              {q.estimatedDurationHours ? (
                <p className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <Clock className="size-4" aria-hidden="true" />
                  {t("About {estimatedDurationHours} hours of work", { estimatedDurationHours: q.estimatedDurationHours })}
                </p>
              ) : null}
              <p className="text-muted-foreground">
                {q.status === "expired" ? t("Expired") : t("Valid until {validUntil}", { validUntil: formatDate(q.validUntil, t.locale) })}
              </p>
            </div>
            <QuotationCard quotation={q} audience="customer" />
            {selectable ? (
              <SelectQuotationButton quotationId={q.id} technicianName={name} totalLkr={q.totalLkr} />
            ) : q.status === "expired" ? (
              <p className="text-sm text-muted-foreground">{t("This quotation expired. Message {name} to ask for a new one.", { name })}</p>
            ) : null}
            <Thread conversationId={q.conversationId} threads={threads} name={name} />
          </li>
        );
      })}
    </ul>
  );
}
