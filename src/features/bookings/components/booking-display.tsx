import { BadgeCheck, Briefcase, Check, MapPin, Phone, Star } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { TableScroll } from "@/components/ui/table-scroll";
import { formatDate, formatLkr, formatLocalMobile, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Translator } from "@/i18n/translate";
import { useT } from "#i18n";

import {
  bookingStatusLabels,
  quotationLineKindLabels,
  quotationStatusLabels,
  type BookingMode,
  type BookingStatus,
} from "../types";
import type { QuotationView, TechnicianPublicView } from "../views";

export { formatVisitSlot } from "./visit-slot";

const statusTones: Partial<Record<BookingStatus, string>> = {
  awaiting_customer_approval: "bg-urgent-soft text-urgent",
  quote_rejected: "bg-sand text-urgent",
  confirmed: "bg-success/10 text-success",
  work_in_progress: "bg-success/10 text-success",
  completion_requested: "bg-urgent-soft text-urgent",
  completion_disputed: "bg-destructive/10 text-destructive",
  completed: "bg-success/10 text-success",
  cancelled: "bg-muted text-muted-foreground",
};

export function BookingStatusBadge({ status, className }: { status: BookingStatus; className?: string }) {
  const t = useT();
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-sm px-2 py-0.5 text-xs font-semibold whitespace-nowrap as-cards:shrink as-cards:whitespace-normal",
        statusTones[status] ?? "bg-brand-soft text-primary",
        className,
      )}
    >
      {t(bookingStatusLabels[status])}
    </span>
  );
}

type Stage = { label: string; statuses: BookingStatus[] };
const stages: Record<BookingMode, Stage[]> = {
  urgent: [
    { label: "Technician assigned", statuses: ["technician_assigned"] },
    { label: "Visit confirmed", statuses: ["visit_scheduled"] },
    { label: "On the way", statuses: ["en_route"] },
    { label: "Inspection", statuses: ["inspecting"] },
    { label: "Quotation", statuses: ["awaiting_customer_approval", "quote_rejected"] },
    { label: "Job confirmed", statuses: ["confirmed"] },
    { label: "Work in progress", statuses: ["work_in_progress"] },
    { label: "Customer check", statuses: ["completion_requested", "completion_disputed"] },
    { label: "Completed", statuses: ["completed"] },
  ],
  quote_visit: [
    { label: "Visit booked", statuses: ["visit_scheduled"] },
    { label: "On the way", statuses: ["en_route"] },
    { label: "Inspection", statuses: ["inspecting"] },
    { label: "Final quotation", statuses: ["awaiting_customer_approval", "quote_rejected"] },
    { label: "Job confirmed", statuses: ["confirmed"] },
    { label: "Work in progress", statuses: ["work_in_progress"] },
    { label: "Customer check", statuses: ["completion_requested", "completion_disputed"] },
    { label: "Completed", statuses: ["completed"] },
  ],
  quote_online: [
    { label: "Quotation selected", statuses: ["confirmed"] },
    { label: "On the way", statuses: ["en_route"] },
    { label: "On site", statuses: ["inspecting", "awaiting_customer_approval", "quote_rejected"] },
    { label: "Work in progress", statuses: ["work_in_progress"] },
    { label: "Customer check", statuses: ["completion_requested", "completion_disputed"] },
    { label: "Completed", statuses: ["completed"] },
  ],
};

/** Which step an unfinished or completed job is on, counted from 0. */
export function bookingStage({ mode, status }: { mode: BookingMode; status: BookingStatus }) {
  const list = stages[mode];
  const index = Math.max(0, list.findIndex((p) => p.statuses.includes(status)));
  return { index, count: list.length, label: list[index].label };
}

/** Where the job is in its option's lifecycle. */
export function BookingProgress({
  mode,
  status,
  cancelledFrom,
}: {
  mode: BookingMode;
  status: BookingStatus;
  cancelledFrom?: BookingStatus;
}) {
  const t = useT();
  const list = stages[mode];
  const effective = status === "cancelled" ? cancelledFrom : status;
  const currentIndex = list.findIndex((p) => effective && p.statuses.includes(effective));
  return (
    // As many columns as fit, because the card is narrower than the screen.
    <ol className="grid gap-x-2 gap-y-3 sm:grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))]" aria-label={t("Job progress")}>
      {list.map((p, i) => {
        const done = status === "completed" || i < currentIndex;
        const current = i === currentIndex && status !== "completed";
        return (
          <li key={p.label} className="flex items-center gap-2 sm:flex-col sm:items-start" aria-current={current ? "step" : undefined}>
            <span
              className={cn(
                "h-1.5 w-6 shrink-0 rounded-sm sm:w-full",
                done ? "bg-primary" : current ? (status === "cancelled" ? "bg-destructive" : "bg-urgent") : "bg-muted",
              )}
              aria-hidden="true"
            />
            <span className={cn("flex items-center gap-1 text-xs", current ? "font-semibold text-foreground" : "text-muted-foreground")}>
              {done ? <Check className="size-3 text-primary" aria-hidden="true" /> : null}
              {t(p.label)}
              {done ? <span className="sr-only">{" "}{t("(done)")}</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** A verified technician's profile, as customers see it when comparing or booking. */
export function TechnicianCard({ technician, compact }: { technician: TechnicianPublicView; compact?: boolean }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
      <Avatar className={cn("border", compact ? "size-12" : "size-16")}>
        {technician.photoURL ? <AvatarImage src={technician.photoURL} alt="" className="object-cover" /> : null}
        <AvatarFallback className="bg-brand-soft text-lg font-semibold text-primary">
          {initials(technician.displayName)}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-base font-semibold text-foreground">{technician.displayName}</p>
          {technician.verified ? (
            <span className="inline-flex items-center gap-1 rounded-sm bg-success/10 px-2.5 py-0.5 text-xs font-semibold text-success">
              <BadgeCheck className="size-3.5" aria-hidden="true" />
              {t("Verified by Handy Ceylon")}
            </span>
          ) : (
            <span className="rounded-sm bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
              {t("Account not active")}
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Star className="size-4 text-clay" aria-hidden="true" />
            {technician.ratingCount > 0
              ? t.n(technician.ratingCount, "{ratingAverage} ({n} review)", "{ratingAverage} ({n} reviews)", { ratingAverage: technician.ratingAverage.toFixed(1) })
              : t("No reviews yet")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Briefcase className="size-4" aria-hidden="true" />
            {t.n(technician.completedJobs, "{yearsOfExperience} years’ experience · {n} job completed", "{yearsOfExperience} years’ experience · {n} jobs completed", { yearsOfExperience: technician.yearsOfExperience })}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="size-4" aria-hidden="true" />
            {technician.city}, {t(technician.district)}
          </span>
          {technician.phoneNumber ? (
            <a
              href={`tel:${technician.phoneNumber}`}
              className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
            >
              <Phone className="size-4" aria-hidden="true" />
              {formatLocalMobile(technician.phoneNumber)}
            </a>
          ) : null}
        </div>
        {!compact && technician.skills.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5" aria-label={t("Skills")}>
            {technician.skills.slice(0, 8).map((skill) => (
              <li key={skill} className="rounded-sm bg-brand-soft px-2.5 py-1 text-xs font-medium text-primary">
                {skill}
              </li>
            ))}
          </ul>
        ) : null}
        {!compact && technician.approvedAt ? (
          <p className="text-xs text-muted-foreground">{t("Verified since {approvedAt}", { approvedAt: formatDate(technician.approvedAt, t.locale) })}</p>
        ) : null}
      </div>
    </div>
  );
}

function quotationTitle(q: QuotationView, t: Translator): string {
  if (q.revisionOfQuotationId) return t("Revised quotation (v{version})", { version: q.version });
  if (q.mode === "quote_online") return q.version > 1 ? t("Online quotation (v{version})", { version: q.version }) : t("Online quotation");
  return q.version > 1 ? t("Quotation (revision {number})", { number: q.version - 1 }) : t("Quotation");
}

/**
 * Itemized quotation with server-computed totals. The visit/inspection fee
 * is shown apart from repair charges; a price change shows its reason and
 * exactly what changed from the accepted quotation.
 */
export function QuotationCard({ quotation: q, audience }: { quotation: QuotationView; audience: "customer" | "technician" }) {
  const t = useT();
  const status = audience === "technician" && q.status === "submitted" ? t("Waiting for the customer") : t(quotationStatusLabels[q.status]);
  const repairLkr = q.labourLkr + q.materialsLkr + q.additionalLkr;
  return (
    <article className="rounded-md border" aria-label={quotationTitle(q, t)}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h3 className="font-semibold text-foreground">{quotationTitle(q, t)}</h3>
        <span className="text-sm text-muted-foreground">
          {status} · {formatDate(q.createdAt, t.locale)}
          {q.status === "submitted" ? t(" · valid until {validUntil}", { validUntil: formatDate(q.validUntil, t.locale) }) : ""}
        </span>
      </header>
      <div className="space-y-4 p-4 text-sm">
        {q.revisionReason ? (
          <div className="rounded-md border border-urgent/30 bg-urgent-soft px-3 py-2">
            <p className="font-medium text-foreground">{t("Why the price changed")}</p>
            <p className="mt-0.5 break-words whitespace-pre-line text-foreground">{q.revisionReason}</p>
          </div>
        ) : null}
        {q.differences ? (
          <div>
            <p className="font-medium text-foreground">
              {t("Change from the accepted quotation: ")}
              <span className={q.differences.totalChangeLkr > 0 ? "text-urgent" : "text-success"}>
                {q.differences.totalChangeLkr >= 0 ? "+" : "−"}
                {formatLkr(Math.abs(q.differences.totalChangeLkr))}
              </span>
            </p>
            <ul className="mt-1 space-y-0.5 text-muted-foreground">
              {q.differences.added.map((l, i) => (
                <li key={`a${i}`}>{t("Added: {description} ({amount})", { description: l.description, amount: formatLkr(l.amountLkr) })}</li>
              ))}
              {q.differences.removed.map((l, i) => (
                <li key={`r${i}`}>{t("Removed: {description} ({amount})", { description: l.description, amount: formatLkr(l.amountLkr) })}</li>
              ))}
              {q.differences.changed.map((l, i) => (
                <li key={`c${i}`}>
                  {t("Changed: {description} ({before} → {after})", { description: l.description, before: formatLkr(l.beforeLkr), after: formatLkr(l.afterLkr) })}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {q.inspectionFindings ? (
          <div>
            <p className="font-medium text-foreground">{q.mode === "quote_online" ? t("On-site findings") : t("Inspection findings")}</p>
            <p className="mt-1 break-words whitespace-pre-line text-muted-foreground">{q.inspectionFindings}</p>
          </div>
        ) : null}
        <TableScroll label={t("Quotation items")} className="@container">
          <table className="w-full text-left">
            <caption className="sr-only">{t("Quotation items")}</caption>
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b">
                <th scope="col" className="py-2 pr-2 font-medium">{t("Item")}</th>
                <th scope="col" className="py-2 pr-2 font-medium @max-sm:hidden">{t("Type")}</th>
                <th scope="col" className="py-2 pr-2 text-right font-medium @max-sm:hidden">{t("Qty")}</th>
                <th scope="col" className="py-2 pr-2 text-right font-medium @max-sm:hidden">{t("Unit price")}</th>
                <th scope="col" className="py-2 text-right font-medium">{t("Amount")}</th>
              </tr>
            </thead>
            <tbody>
              {q.lineItems.map((line, i) => (
                <tr key={i} className="border-b align-top last:border-0">
                  <td className="py-2 pr-2 text-foreground">
                    {line.description}
                    <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums @sm:hidden">
                      {t(quotationLineKindLabels[line.kind])} · {line.quantity} × {formatLkr(line.unitPriceLkr)}
                    </span>
                  </td>
                  <td className="py-2 pr-2 text-muted-foreground @max-sm:hidden">{t(quotationLineKindLabels[line.kind])}</td>
                  <td className="py-2 pr-2 text-right tabular-nums @max-sm:hidden">{line.quantity}</td>
                  <td className="py-2 pr-2 text-right whitespace-nowrap tabular-nums @max-sm:hidden">{formatLkr(line.unitPriceLkr)}</td>
                  <td className="py-2 text-right whitespace-nowrap tabular-nums">{formatLkr(line.amountLkr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        <dl className="ml-auto max-w-xs space-y-1.5">
          <TotalRow label={t("Labour")} value={q.labourLkr} />
          <TotalRow label={t("Materials")} value={q.materialsLkr} />
          <TotalRow label={t("Additional charges")} value={q.additionalLkr} />
          <div className="flex justify-between border-t pt-1.5 font-medium text-foreground">
            <dt>{t("Repair charges")}</dt>
            <dd className="tabular-nums">{formatLkr(repairLkr)}</dd>
          </div>
          {q.mode !== "quote_online" ? (
            <TotalRow label={q.mode === "urgent" ? t("Inspection fee (agreed)") : t("Visit fee (agreed)")} value={q.inspectionFeeLkr} />
          ) : null}
          <div className="flex justify-between border-t pt-2 text-base font-semibold text-foreground">
            <dt>{t("Total price")}</dt>
            <dd className="tabular-nums">{formatLkr(q.totalLkr)}</dd>
          </div>
        </dl>
        <dl className="grid gap-3 sm:grid-cols-2">
          {q.estimatedDurationHours ? <Detail label={t("Estimated time")} value={t("About {estimatedDurationHours} hours", { estimatedDurationHours: q.estimatedDurationHours })} /> : null}
          {q.exclusions ? <Detail label={t("Not included")} value={q.exclusions} /> : null}
          {q.assumptions ? <Detail label={t("Based on")} value={q.assumptions} /> : null}
          {q.notes ? <Detail label={t("Notes")} value={q.notes} /> : null}
        </dl>
        {q.decisionReason ? (
          <p className="rounded-md bg-sand/50 px-3 py-2 text-foreground">
            <span className="font-medium">
              {q.status === "revision_requested" ? t("Customer asked for a revision:") : t("Customer's reason:")}
            </span>{" "}
            {q.decisionReason}
          </p>
        ) : null}
      </div>
    </article>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words whitespace-pre-line text-foreground">{value}</dd>
    </div>
  );
}

function TotalRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between text-muted-foreground">
      <dt>{label}</dt>
      <dd className="tabular-nums">{formatLkr(value)}</dd>
    </div>
  );
}

type Audience = "customer" | "technician";
const nextSteps: Record<BookingStatus, Record<Audience, string>> = {
  technician_assigned: {
    customer: "Check the inspection fee and arrival time below, then confirm the visit.",
    technician: "Waiting for the customer to confirm the visit and your inspection fee. Don't travel yet.",
  },
  visit_scheduled: {
    customer: "Your technician will come at the agreed time. Keep your phone nearby.",
    technician: "The visit is confirmed. Tap “I'm on my way” when you leave.",
  },
  en_route: {
    customer: "Your technician is on the way.",
    technician: "Tap “I've arrived” when you reach the address.",
  },
  inspecting: {
    customer: "The technician is inspecting. You'll receive an itemized quotation to approve before any repair starts.",
    technician: "Inspect the job, then send your findings with an itemized quotation. Don't start repairs yet.",
  },
  awaiting_customer_approval: {
    customer: "Review the quotation. Paid work starts only after you approve it.",
    technician: "Waiting for the customer to approve your quotation. Don't start paid work until they do.",
  },
  quote_rejected: {
    customer: "You asked for a revision. The technician can send a new quotation, or either of you can cancel.",
    technician: "The customer asked for a revision. Send a revised quotation, or cancel if you can't agree.",
  },
  confirmed: {
    customer: "The job is confirmed at the agreed price. Your technician will start the work.",
    technician: "The customer approved the price. You can start the work.",
  },
  work_in_progress: {
    customer: "Work is under way. Any price change needs your approval before extra work.",
    technician: "When you've finished, ask the customer to confirm below. If the scope changes, send a revised quotation first.",
  },
  completion_requested: {
    customer: "The technician says the work is done. Check it, then confirm it or report a problem below.",
    technician: "Waiting for the customer to check the work and confirm it.",
  },
  completion_disputed: {
    customer: "You reported a problem. The technician can put it right and ask you again; Handy Ceylon can step in.",
    technician: "The customer reported a problem. Put it right, then ask them to check again. Handy Ceylon can step in.",
  },
  completed: {
    customer: "The job is complete. See Payment below for anything left to pay.",
    technician: "Job complete. See Payment below for what the customer still owes.",
  },
  cancelled: { customer: "This job was cancelled.", technician: "This job was cancelled." },
};

/** Quote Online differs before work: the price is already agreed, and the site may change it. */
const onlineSteps: Partial<Record<BookingStatus, Record<Audience, string>>> = {
  confirmed: {
    customer: "You selected this quotation. The technician will arrange the visit with you to do the work.",
    technician: "The customer selected your quotation. Arrange the visit, then tap “I'm on my way”.",
  },
  inspecting: {
    customer: "The technician is checking the site against the quoted scope. Any price change needs your approval.",
    technician:
      "Check the site matches the quoted scope. Start work if it does; if not, send a revised quotation with the reason before doing extra work.",
  },
};

export const nextStepText = (status: BookingStatus, audience: Audience, mode: BookingMode) =>
  (mode === "quote_online" ? onlineSteps[status]?.[audience] : undefined) ?? nextSteps[status][audience];

export function NextSteps({ status, audience, mode }: { status: BookingStatus; audience: Audience; mode: BookingMode }) {
  const t = useT();
  return (
    <p className="rounded-md bg-sand/50 px-4 py-3 text-sm text-foreground">
      <span className="font-semibold">{t("Next:")}{" "}</span>
      {t(nextStepText(status, audience, mode))}
    </p>
  );
}
