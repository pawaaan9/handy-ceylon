import type { Metadata } from "next";
import { Suspense } from "react";

import { FilterChips } from "@/components/app-shell/filter-chips";
import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { Pager, SectionError } from "@/components/app-shell/states";
import { AdminSearchForm } from "@/features/admin/components/admin-filters";
import { AdminTable, Pill, Stack, When } from "@/features/admin/components/admin-ui";
import { adminJobGroups, hasNarrowingFilters, parseAdminJobFilters, type AdminJobGroup } from "@/features/admin/filters";
import { countAdminJobs, listAdminJobs } from "@/features/admin/server/operations";
import { requireRole } from "@/features/auth/server/dal";
import { BookingStatusBadge } from "@/features/bookings/components/booking-display";
import { formatVisitSlot } from "@/features/bookings/components/visit-slot";
import { bookingModeLabels } from "@/features/bookings/types";
import { getCatalogue } from "@/features/catalogue/server/queries";
import { formatLkr } from "@/lib/format";
import { parsePageRequest } from "@/lib/pagination";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Jobs") };
}

export default function AdminJobsPage(props: PageProps<"/[lang]/admin/jobs">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

const groupLabels: Record<AdminJobGroup | "all", string> = {
  all: "All",
  active: "Active",
  completed: "Completed",
  cancelled: "Cancelled",
};

async function Content({ searchParams }: PageProps<"/[lang]/admin/jobs">) {
  const t = await getT();
  const user = await requireRole(["admin"], { from: "/admin/jobs" });
  const params = await searchParams;
  const filters = parseAdminJobFilters(params);
  const page = parsePageRequest(params);
  const [result, counts, catalogue] = await Promise.all([
    listAdminJobs(user, filters, page).catch((error) => {
      console.error("[admin] job list failed", error);
      return null;
    }),
    countAdminJobs(user).catch(() => null),
    getCatalogue(),
  ]);
  const categories = catalogue.status === "ok" ? catalogue.catalogue.categories : [];
  const narrowed = hasNarrowingFilters(filters);

  return (
    <div className="space-y-6">
      <PageHeader title={t("Jobs")} description={t("Bookings between customers and technicians, most recently updated first.")}>
        <FilterChips
          label={t("Filter jobs")}
          basePath="/admin/jobs"
          params={params}
          param="status"
          current={filters.group ?? "all"}
          options={(["all", ...adminJobGroups] as const).map((g) => ({ value: g, label: groupLabels[g], count: counts?.[g] }))}
        />
      </PageHeader>
      <AdminSearchForm
        action="/admin/jobs"
        status={filters.group}
        values={{ q: filters.rawQ, mode: filters.mode, district: filters.district, categoryId: filters.categoryId }}
        categories={categories}
        placeholder={t("Job or request id, title, service, area, customer or technician")}
      />
      {result === null ? (
        <SectionError>{t("We couldn't load jobs. Refresh the page to try again.")}</SectionError>
      ) : (
        <>
          <AdminTable
            caption={t("Jobs")}
            columns={[
              { label: t("Job") },
              { label: t("Type") },
              { label: t("Customer") },
              { label: t("Technician") },
              { label: t("Price"), className: "text-right" },
              { label: t("Status") },
              { label: t("Updated") },
            ]}
            rows={result.items.map((j) => ({
              key: j.id,
              href: `/admin/jobs/${j.id}`,
              cells: [
                <Stack
                  key="t"
                  main={j.title}
                  sub={`${t(j.serviceName)} · ${j.city}, ${t(j.district)}${j.scheduledVisit ? ` · ${formatVisitSlot(j.scheduledVisit, t)}` : ""}`}
                />,
                t(bookingModeLabels[j.mode]),
                j.customerName,
                j.technicianName,
                <span key="p" className="tabular-nums">
                  {j.agreedTotalLkr !== null
                    ? formatLkr(j.agreedTotalLkr)
                    : j.inspectionFeeLkr > 0
                      ? t("Visit {inspectionFee}", { inspectionFee: formatLkr(j.inspectionFeeLkr) })
                      : "—"}
                </span>,
                <span key="s" className="flex flex-wrap gap-1.5">
                  <BookingStatusBadge status={j.status} />
                  {j.pendingReschedule ? <Pill tone="orange">{t("New time asked")}</Pill> : null}
                </span>,
                <When key="when" at={j.updatedAt} />,
              ],
            }))}
            empty={
              result.partial
                ? { title: t("No matches in this stretch"), description: t("Use “Keep looking” below to search older jobs.") }
                : narrowed
                  ? { title: t("No jobs match"), description: t("Try different words or fewer filters.") }
                  : { title: t("No jobs here"), description: t("Jobs appear when a technician accepts or a customer selects an offer or quotation.") }
            }
          />
          <Pager basePath="/admin/jobs" params={params} page={page} result={result} noun={t("jobs")} />
        </>
      )}
    </div>
  );
}
