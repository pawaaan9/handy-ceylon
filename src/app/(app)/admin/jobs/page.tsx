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

export const metadata: Metadata = { title: "Jobs" };

export default function AdminJobsPage(props: PageProps<"/admin/jobs">) {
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

async function Content({ searchParams }: PageProps<"/admin/jobs">) {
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
      <PageHeader title="Jobs" description="Bookings between customers and technicians, most recently updated first.">
        <FilterChips
          label="Filter jobs"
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
        placeholder="Job or request id, title, service, area, customer or technician"
      />
      {result === null ? (
        <SectionError>We couldn&apos;t load jobs. Refresh the page to try again.</SectionError>
      ) : (
        <>
          <AdminTable
            caption="Jobs"
            columns={[
              { label: "Job" },
              { label: "Type" },
              { label: "Customer" },
              { label: "Technician" },
              { label: "Price", className: "text-right" },
              { label: "Status" },
              { label: "Updated" },
            ]}
            rows={result.items.map((j) => ({
              key: j.id,
              href: `/admin/jobs/${j.id}`,
              cells: [
                <Stack
                  key="t"
                  main={j.title}
                  sub={`${j.serviceName} · ${j.city}, ${j.district}${j.scheduledVisit ? ` · ${formatVisitSlot(j.scheduledVisit)}` : ""}`}
                />,
                bookingModeLabels[j.mode],
                j.customerName,
                j.technicianName,
                <span key="p" className="tabular-nums">
                  {j.agreedTotalLkr !== null
                    ? formatLkr(j.agreedTotalLkr)
                    : j.inspectionFeeLkr > 0
                      ? `Visit ${formatLkr(j.inspectionFeeLkr)}`
                      : "—"}
                </span>,
                <span key="s" className="flex flex-wrap gap-1.5">
                  <BookingStatusBadge status={j.status} />
                  {j.pendingReschedule ? <Pill tone="orange">New time asked</Pill> : null}
                </span>,
                <When key="when" at={j.updatedAt} />,
              ],
            }))}
            empty={
              result.partial
                ? { title: "No matches in this stretch", description: "Use “Keep looking” below to search older jobs." }
                : narrowed
                  ? { title: "No jobs match", description: "Try different words or fewer filters." }
                  : { title: "No jobs here", description: "Jobs appear when a technician accepts or a customer selects an offer or quotation." }
            }
          />
          <Pager basePath="/admin/jobs" params={params} page={page} result={result} noun="jobs" />
        </>
      )}
    </div>
  );
}
