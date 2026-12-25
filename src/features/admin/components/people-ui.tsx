import { FileText } from "lucide-react";
import Link from "next/link";

import { BookingStatusBadge } from "@/features/bookings/components/booking-display";
import { CaseStatusBadge, caseTopic } from "@/features/support/components/case-ui";
import type { CaseSummaryView } from "@/features/support/schemas";
import type { DocumentView } from "@/features/technicians/server/documents";
import { formatDate } from "@/lib/format";
import type { Locale } from "@/i18n/config";
import { useT } from "#i18n";

import { adminLinks } from "../links";
import type { AdminJobSummary } from "../server/people";

export { Facts } from "@/components/app-shell/facts";

export function RecordList({ items, empty }: { items: { key: string; href: string; title: string; sub: string; badge: React.ReactNode }[]; empty: string }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y text-sm">
      {items.map((i) => (
        <li key={i.key} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-2.5 first:pt-0 last:pb-0">
          <div className="min-w-0">
            <Link href={i.href} className="font-medium break-words text-foreground hover:text-primary hover:underline">
              {i.title}
            </Link>
            <p className="text-muted-foreground">{i.sub}</p>
          </div>
          {i.badge}
        </li>
      ))}
    </ul>
  );
}

const when = (iso: string | null, locale: Locale) => (iso ? formatDate(iso, locale) : "—");

export const JobList = ({ jobs, empty }: { jobs: AdminJobSummary[]; empty: string }) => {
  const t = useT();
  return (
  <RecordList
    empty={empty}
    items={jobs.map((j) => ({
      key: j.id,
      href: adminLinks.job(j.id),
      title: j.title,
      sub: t("{serviceName} · with {otherName} · {updatedAt}", { serviceName: t(j.serviceName), otherName: j.otherName, updatedAt: when(j.updatedAt, t.locale) }),
      badge: <BookingStatusBadge status={j.status} />,
    }))}
  />
);
};

export const AdminCaseList = ({ cases, empty }: { cases: CaseSummaryView[]; empty: string }) => {
  const t = useT();
  return (
  <RecordList
    empty={empty}
    items={cases.map((c) => ({
      key: c.id,
      href: adminLinks.supportCase(c.id),
      title: t(caseTopic(c)),
      sub: `${c.title} · ${when(c.createdAt, t.locale)}`,
      badge: <CaseStatusBadge status={c.status} />,
    }))}
  />
);
};

const sourceLabels: Record<DocumentView["source"], string> = { application: "Sent with the application", profile: "Added after approval" };

/** Private documents. Plain links, never prefetched: opening one is recorded. */
export function DocumentList({ documents }: { documents: DocumentView[] }) {
  const t = useT();
  if (documents.length === 0) return <p className="text-sm text-muted-foreground">{t("No documents attached.")}</p>;
  return (
    <ul className="divide-y rounded-md border">
      {documents.map((doc) => (
        <li key={doc.href} className="flex items-center gap-3 px-3 py-2.5 text-sm">
          <FileText className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-foreground">{doc.name}</p>
            <p className="text-xs text-muted-foreground">{t(sourceLabels[doc.source])}</p>
          </div>
          <a href={doc.href} target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">
            {t("Open")}<span className="sr-only"> {doc.name}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
