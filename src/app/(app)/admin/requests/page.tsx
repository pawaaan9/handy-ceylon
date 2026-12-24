import type { Metadata } from "next";
import { Suspense } from "react";

import { FilterChips } from "@/components/app-shell/filter-chips";
import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { Pager, SectionError } from "@/components/app-shell/states";
import { AdminSearchForm } from "@/features/admin/components/admin-filters";
import { AdminTable, Pill, Stack } from "@/features/admin/components/admin-ui";
import { hasNarrowingFilters, parseAdminRequestFilters } from "@/features/admin/filters";
import { countAdminRequests, listAdminRequests } from "@/features/admin/server/operations";
import { requireRole } from "@/features/auth/server/dal";
import { BookingStatusBadge } from "@/features/bookings/components/booking-display";
import { bookingModeLabels, serviceRequestStatuses } from "@/features/bookings/types";
import { getCatalogue } from "@/features/catalogue/server/queries";
import { requestStatusLabels, urgencyOptions } from "@/features/requests/types";
import { formatDateTime } from "@/lib/format";
import { parsePageRequest } from "@/lib/pagination";

export const metadata: Metadata = { title: "Service requests" };

export default function AdminRequestsPage(props: PageProps<"/admin/requests">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

const tones = { open: "orange", assigned: "blue", cancelled: "grey", expired: "grey" } as const;

async function Content({ searchParams }: PageProps<"/admin/requests">) {
  const user = await requireRole(["admin"], { from: "/admin/requests" });
  const params = await searchParams;
  const filters = parseAdminRequestFilters(params);
  const page = parsePageRequest(params);
  const [result, counts, catalogue] = await Promise.all([
    listAdminRequests(user, filters, page).catch((error) => {
      console.error("[admin] request list failed", error);
      return null;
    }),
    countAdminRequests(user).catch(() => null),
    getCatalogue(),
  ]);
  const categories = catalogue.status === "ok" ? catalogue.catalogue.categories : [];
  const narrowed = hasNarrowingFilters(filters);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Service requests"
        description="Every request customers have submitted, newest first. Open one for its full history, responses and job."
      />
      <FilterChips
        label="Filter requests by status"
        basePath="/admin/requests"
        params={params}
        param="status"
        current={filters.status ?? "all"}
        options={(["all", ...serviceRequestStatuses] as const).map((s) => ({
          value: s,
          label: s === "all" ? "All" : requestStatusLabels[s],
          count: counts?.[s],
        }))}
      />
      <AdminSearchForm
        action="/admin/requests"
        status={filters.status}
        values={{ q: filters.rawQ, mode: filters.mode, district: filters.district, categoryId: filters.categoryId }}
        categories={categories}
        placeholder="Request id, title, service, area or customer"
      />
      {result === null ? (
        <SectionError>We couldn&apos;t load requests. Refresh the page to try again.</SectionError>
      ) : (
        <>
          <AdminTable
            caption="Service requests"
            columns={[
              { label: "Request" },
              { label: "Type" },
              { label: "Customer" },
              { label: "Area" },
              { label: "Responses" },
              { label: "Status" },
              { label: "Submitted" },
            ]}
            rows={result.items.map((r) => ({
              key: r.id,
              href: `/admin/requests/${r.id}`,
              cells: [
                <Stack key="t" main={r.title} sub={`${r.serviceName} · ${urgencyOptions[r.urgency].label}`} />,
                bookingModeLabels[r.mode],
                r.customerName,
                `${r.city}, ${r.district}`,
                <span key="o" className="tabular-nums">
                  {r.mode === "quote_online" ? `${r.quotationCount} quote${r.quotationCount === 1 ? "" : "s"}` : `${r.offerCount} offer${r.offerCount === 1 ? "" : "s"}`}
                </span>,
                r.bookingStatus ? (
                  <BookingStatusBadge key="s" status={r.bookingStatus} />
                ) : (
                  <Pill key="s" tone={tones[r.status]}>
                    {requestStatusLabels[r.status]}
                  </Pill>
                ),
                r.createdAt ? formatDateTime(new Date(r.createdAt)) : "—",
              ],
            }))}
            empty={
              result.partial
                ? { title: "No matches in this stretch", description: "Use “Keep looking” below to search older requests." }
                : narrowed
                  ? { title: "No requests match", description: "Try different words or fewer filters." }
                  : { title: "No requests here", description: "Customer requests appear as soon as they're submitted." }
            }
          />
          <Pager basePath="/admin/requests" params={params} page={page} result={result} noun="requests" />
        </>
      )}
    </div>
  );
}
