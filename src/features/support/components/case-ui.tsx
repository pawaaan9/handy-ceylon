import { ChevronRight } from "lucide-react";
import Link from "next/link";

import { FileList } from "@/features/attachments/components/file-list";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

import type { CaseEventView, CaseSummaryView } from "../schemas";
import { caseResolutionLabels, caseStatusLabels, supportCategoryLabels, type CaseStatus, type SupportEventType } from "../types";

const tones: Record<CaseStatus, string> = {
  open: "bg-brand-soft text-primary",
  investigating: "bg-brand-soft text-primary",
  waiting_for_customer: "bg-urgent-soft text-urgent",
  resolved: "bg-success/10 text-success",
};

export function CaseStatusBadge({ status, forCustomer = false }: { status: CaseStatus; forCustomer?: boolean }) {
  const t = useT();
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded-sm px-2 py-0.5 text-xs font-semibold whitespace-nowrap as-cards:shrink as-cards:whitespace-normal", tones[status])}>
      {forCustomer && status === "waiting_for_customer" ? t("Waiting for your answer") : t(caseStatusLabels[status])}
    </span>
  );
}

/** "Problem with finished work" for a disagreement, or what the customer said it's about. */
export const caseTopic = (c: Pick<CaseSummaryView, "kind" | "category">) =>
  c.kind === "completion_dispute" ? "Problem with finished work" : supportCategoryLabels[c.category];

/** The customer's own cases, each linking to its page. */
export function CaseList({ cases }: { cases: CaseSummaryView[] }) {
  const t = useT();
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {cases.map((c) => (
        <li key={c.id}>
          <Link href={`/customer/support/${c.id}`} className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-muted/50">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-foreground">{t(caseTopic(c))}</span>
              <span className="block truncate text-sm text-muted-foreground">
                {t("{title} · updated {updatedAt}", { title: c.title, updatedAt: formatDateTime(new Date(c.updatedAt), t.locale) })}
              </span>
              {c.resolution ? <span className="block text-sm text-muted-foreground">{t(caseResolutionLabels[c.resolution])}</span> : null}
            </span>
            <CaseStatusBadge status={c.status} forCustomer />
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

const headings: Record<SupportEventType, string> = {
  opened: "reported a problem",
  message: "wrote",
  status: "started looking into this",
  completion: "updated the job",
  refund: "recorded a refund",
  adjustment: "reduced the price",
  resolved: "closed the case",
  reopened: "reopened the case",
};
const people: Record<CaseEventView["by"], string> = {
  you: "You",
  customer: "The customer",
  technician: "The technician",
  support: "Handy Ceylon",
};

/** Everything that happened on a case, oldest first. Internal notes are never part of it. */
export function CaseTimeline({ events }: { events: CaseEventView[] }) {
  const t = useT();
  return (
    <ol className="space-y-5" aria-label={t("What happened")}>
      {events.map((e) => (
        <li key={e.id} className="flex gap-3 text-sm">
          <span
            className={cn("mt-1.5 size-2 shrink-0 rounded-[2px]", e.by === "support" ? "bg-primary" : "bg-urgent")}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-foreground">
              <span className="font-semibold">{t(people[e.by])}</span> {t(headings[e.type])}
              <span className="block text-xs text-muted-foreground">{formatDateTime(new Date(e.at), t.locale)}</span>
            </p>
            {e.body ? <p className="break-words whitespace-pre-line text-foreground">{e.type === "message" ? e.body : t.message(e.body)}</p> : null}
            <FileList files={e.attachments} label={t("Attached files")} />
          </div>
        </li>
      ))}
    </ol>
  );
}
