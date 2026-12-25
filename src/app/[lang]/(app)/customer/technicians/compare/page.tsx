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
import { getT } from "@/i18n/server";
import { useT } from "#i18n";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Compare technicians") };
}

export default function CompareTechniciansPage(props: PageProps<"/[lang]/customer/technicians/compare">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

type Row = { label: string; value: (tech: DirectoryTechnicianView) => React.ReactNode };

async function Content({ searchParams }: PageProps<"/[lang]/customer/technicians/compare">) {
  const t = await getT();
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
    const what = t(filters.serviceId ? serviceName(filters.serviceId) : categoryName(filters.categoryId));
    fit.push({ label: t("Offers {what}", { what }), value: (tech) => <YesNo value={offersService(tech, filters.categoryId!, filters.serviceId)} /> });
  }
  if (filters.area) fit.push({ label: t("Serves {area}", { area: t(filters.area) }), value: (tech) => <YesNo value={tech.serviceDistricts.includes(filters.area!)} /> });
  if (filters.date) {
    fit.push({
      label: t("Works on {value}", { value: formatDate(`${filters.date}T00:00:00+05:30`, t.locale) }),
      value: (tech) => <YesNo value={tech.worksOnDate} unknown={t("Hours not set")} />,
    });
  }

  const rows: Row[] = [
    ...fit,
    { label: t("Rating"), value: (tech) => <RatingSummary tech={tech} /> },
    { label: t("Jobs completed here"), value: (tech) => (tech.completedJobs > 0 ? tech.completedJobs : t("None yet")) },
    { label: t("Experience"), value: (tech) => t("{yearsOfExperience} years", { yearsOfExperience: tech.yearsOfExperience }) },
    { label: t("Based in"), value: (tech) => `${tech.city}, ${t(tech.district)}` },
    { label: t("Service area"), value: (tech) => tech.serviceDistricts.map((d) => t(d)).join(", ") },
    {
      label: t("Services"),
      value: (tech) => (
        <ul className="space-y-1">
          {tech.categoryIds.map((c) => {
            const chosen = tech.servicesByCategory[c] ?? [];
            return (
              <li key={c}>
                <span className="font-medium">{t(categoryName(c))}</span>
                {chosen.length ? `: ${chosen.map((id) => t(serviceName(id))).join(", ")}` : t(" (all)")}
              </li>
            );
          })}
        </ul>
      ),
    },
    { label: t("Online for urgent jobs"), value: (tech) => <YesNo value={tech.online} /> },
    { label: t("Usual working hours"), value: (tech) => scheduleSummary(tech, t) },
    {
      label: t("Usual visit fee"),
      value: (tech) => (tech.baseVisitFeeLkr === null ? t("Not set") : tech.baseVisitFeeLkr > 0 ? formatLkr(tech.baseVisitFeeLkr) : t("Free")),
    },
    { label: t("Languages"), value: (tech) => (tech.languages.length ? tech.languages.map((l) => t(languageLabels[l])).join(", ") : "—") },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href={back} className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />{" "}{t("Back to technicians")}
      </Link>
      <PageHeader
        title={t("Compare technicians")}
        description={t("Side by side, from their verified profiles. The actual price is in each technician's offer or quotation.")}
      />
      {technicians.length < 2 ? (
        <EmptyState icon={X} title={technicians.length === 0 ? t("No technicians to compare") : t("Choose one more technician")}>
          <p>
            {t("Go back to the list and tick two or three technicians (up to {MAX_COMPARE}), then choose “Compare selected”.{value}", { MAX_COMPARE, value: ids.length > technicians.length ? t(" Some of the ones you picked are no longer listed.") : "" })}
          </p>
        </EmptyState>
      ) : (
        <TableScroll label={t("Technicians compared side by side")} className="@container/table rounded-lg border bg-card">
          <table role="table" className="w-full text-left text-sm as-cards:block" style={{ "--people": technicians.length } as React.CSSProperties}>
            <caption className="sr-only">{t("Technicians compared side by side")}</caption>
            <thead role="rowgroup" className="as-cards:block">
              <tr role="row" className="border-b align-top as-cards:grid as-cards:grid-cols-[repeat(var(--people),minmax(0,1fr))]">
                <td role="cell" className="w-44 p-4 as-cards:hidden" />
                {technicians.map((tech) => (
                  <th key={tech.uid} role="columnheader" scope="col" className="p-4 font-normal as-cards:px-3 as-cards:break-words">
                    <div className="flex flex-col items-start gap-2">
                      <TechnicianAvatar tech={tech} />
                      <Link href={`/customer/technicians/${tech.uid}`} className="text-base font-semibold text-foreground hover:underline">
                        {tech.displayName}
                      </Link>
                      <span className="text-xs font-semibold text-success">{t("Verified by Handy Ceylon")}</span>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup" className="as-cards:block">
              {rows.map((row, i) => (
                <tr key={row.label} role="row" className={`border-b align-top last:border-0 as-cards:grid as-cards:grid-cols-[repeat(var(--people),minmax(0,1fr))] ${i < fit.length ? "bg-brand-soft/40" : ""}`}>
                  <th role="rowheader" scope="row" className="p-4 font-medium text-foreground as-cards:col-span-full as-cards:px-3 as-cards:pt-3 as-cards:pb-0">
                    {row.label}
                  </th>
                  {technicians.map((tech) => (
                    <td key={tech.uid} role="cell" className="p-4 text-muted-foreground as-cards:px-3 as-cards:pt-1 as-cards:pb-3 as-cards:break-words">
                      {row.value(tech)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      <p className="text-sm text-muted-foreground">
        {t.rich("Ready to go ahead? <a>Send a request</a> — the technicians who cover it can then reply with offers for you to choose from.", { a: (text) => <Link
          className="font-medium text-primary underline"
          href={filters.categoryId ? `/customer/requests/new?category=${filters.categoryId}${filters.serviceId ? `&service=${filters.serviceId}` : ""}` : "/customer/requests/new"}
        >{text}</Link> })}
      </p>
    </div>
  );
}

function YesNo({ value, unknown }: { value: boolean | null; unknown?: string }) {
  const t = useT();
  if (value === null) {
    return (
      <span className="inline-flex items-center gap-1">
        <Minus className="size-4" aria-hidden="true" /> {unknown ?? t("Unknown")}
      </span>
    );
  }
  return value ? (
    <span className="inline-flex items-center gap-1 font-medium text-success">
      <Check className="size-4" aria-hidden="true" />{" "}{t("Yes")}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-destructive">
      <X className="size-4" aria-hidden="true" />{" "}{t("No")}
    </span>
  );
}
