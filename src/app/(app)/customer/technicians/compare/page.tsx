import { ArrowLeft, Check, Minus, X } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { EmptyState } from "@/components/app-shell/states";
import { TableScroll } from "@/components/ui/table-scroll";
import { requireRole } from "@/features/auth/server/dal";
import { getCatalogue } from "@/features/catalogue/server/queries";
import { RatingSummary, TechnicianAvatar, scheduleSummary } from "@/features/technicians/components/directory-ui";
import { MAX_COMPARE, directoryContext, offersService, parseCompareIds, parseDirectoryFilters } from "@/features/technicians/directory";
import { getDirectoryTechnicians, type DirectoryTechnicianView } from "@/features/technicians/server/directory";
import { languageLabels } from "@/features/technicians/types";
import { formatDate, formatLkr } from "@/lib/format";

export const metadata: Metadata = { title: "Compare technicians" };

export default function CompareTechniciansPage(props: PageProps<"/customer/technicians/compare">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

type Row = { label: string; value: (t: DirectoryTechnicianView) => React.ReactNode };

async function Content({ searchParams }: PageProps<"/customer/technicians/compare">) {
  await requireRole(["customer"], { from: "/customer/technicians/compare" });
  const params = await searchParams;
  const ids = parseCompareIds(params);
  const filters = parseDirectoryFilters(params);
  const [technicians, catalogue] = await Promise.all([getDirectoryTechnicians(ids, filters.date), getCatalogue()]);
  const categories = catalogue.status === "ok" ? catalogue.catalogue.categories : [];
  const services = catalogue.status === "ok" ? catalogue.catalogue.services : [];
  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name ?? id;
  const serviceName = (id: string) => services.find((s) => s.id === id)?.name ?? id;
  const back = `/customer/technicians${directoryContext(filters).length ? `?${new URLSearchParams(directoryContext(filters))}` : ""}`;

  // Rows that answer "can they do my job?" come first, when the customer's job is known.
  const fit: Row[] = [];
  if (filters.categoryId) {
    const what = filters.serviceId ? serviceName(filters.serviceId) : categoryName(filters.categoryId);
    fit.push({ label: `Offers ${what}`, value: (t) => <YesNo value={offersService(t, filters.categoryId!, filters.serviceId)} /> });
  }
  if (filters.area) fit.push({ label: `Serves ${filters.area}`, value: (t) => <YesNo value={t.serviceDistricts.includes(filters.area!)} /> });
  if (filters.date) {
    fit.push({
      label: `Works on ${formatDate(`${filters.date}T00:00:00+05:30`)}`,
      value: (t) => <YesNo value={t.worksOnDate} unknown="Hours not set" />,
    });
  }

  const rows: Row[] = [
    ...fit,
    { label: "Rating", value: (t) => <RatingSummary t={t} /> },
    { label: "Jobs completed here", value: (t) => (t.completedJobs > 0 ? t.completedJobs : "None yet") },
    { label: "Experience", value: (t) => `${t.yearsOfExperience} years` },
    { label: "Based in", value: (t) => `${t.city}, ${t.district}` },
    { label: "Service area", value: (t) => t.serviceDistricts.join(", ") },
    {
      label: "Services",
      value: (t) => (
        <ul className="space-y-1">
          {t.categoryIds.map((c) => {
            const chosen = t.servicesByCategory[c] ?? [];
            return (
              <li key={c}>
                <span className="font-medium">{categoryName(c)}</span>
                {chosen.length ? `: ${chosen.map(serviceName).join(", ")}` : " (all)"}
              </li>
            );
          })}
        </ul>
      ),
    },
    { label: "Online for urgent jobs", value: (t) => <YesNo value={t.online} /> },
    { label: "Usual working hours", value: (t) => scheduleSummary(t) },
    {
      label: "Usual visit fee",
      value: (t) => (t.baseVisitFeeLkr === null ? "Not set" : t.baseVisitFeeLkr > 0 ? formatLkr(t.baseVisitFeeLkr) : "Free"),
    },
    { label: "Languages", value: (t) => (t.languages.length ? t.languages.map((l) => languageLabels[l]).join(", ") : "—") },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href={back} className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Back to technicians
      </Link>
      <PageHeader
        title="Compare technicians"
        description="Side by side, from their verified profiles. The actual price is in each technician's offer or quotation."
      />
      {technicians.length < 2 ? (
        <EmptyState icon={X} title={technicians.length === 0 ? "No technicians to compare" : "Choose one more technician"}>
          <p>
            Go back to the list and tick two or three technicians (up to {MAX_COMPARE}), then choose “Compare selected”.
            {ids.length > technicians.length ? " Some of the ones you picked are no longer listed." : ""}
          </p>
        </EmptyState>
      ) : (
        <TableScroll label="Technicians compared side by side" className="rounded-xl border bg-card">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="sr-only">Technicians compared side by side</caption>
            <thead>
              <tr className="border-b align-top">
                <td className="w-44 p-4" />
                {technicians.map((t) => (
                  <th key={t.uid} scope="col" className="p-4 font-normal">
                    <div className="flex flex-col items-start gap-2">
                      <TechnicianAvatar t={t} />
                      <Link href={`/customer/technicians/${t.uid}`} className="text-base font-semibold text-foreground hover:underline">
                        {t.displayName}
                      </Link>
                      <span className="text-xs font-semibold text-success">Verified by Handy Ceylon</span>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={row.label} className={`border-b align-top last:border-0 ${i < fit.length ? "bg-brand-soft/40" : ""}`}>
                  <th scope="row" className="p-4 font-medium text-foreground">
                    {row.label}
                  </th>
                  {technicians.map((t) => (
                    <td key={t.uid} className="p-4 text-muted-foreground">
                      {row.value(t)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      <p className="text-sm text-muted-foreground">
        Ready to go ahead?{" "}
        <Link
          className="font-medium text-primary underline"
          href={filters.categoryId ? `/customer/requests/new?category=${filters.categoryId}${filters.serviceId ? `&service=${filters.serviceId}` : ""}` : "/customer/requests/new"}
        >
          Send a request
        </Link>{" "}
        — the technicians who cover it can then reply with offers for you to choose from.
      </p>
    </div>
  );
}

function YesNo({ value, unknown = "Unknown" }: { value: boolean | null; unknown?: string }) {
  if (value === null) {
    return (
      <span className="inline-flex items-center gap-1">
        <Minus className="size-4" aria-hidden="true" /> {unknown}
      </span>
    );
  }
  return value ? (
    <span className="inline-flex items-center gap-1 font-medium text-success">
      <Check className="size-4" aria-hidden="true" /> Yes
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-destructive">
      <X className="size-4" aria-hidden="true" /> No
    </span>
  );
}
