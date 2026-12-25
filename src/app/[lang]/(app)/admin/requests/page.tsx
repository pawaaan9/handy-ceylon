import type { Metadata } from "next";
import { Suspense } from "react";

import { FilterChips } from "@/components/app-shell/filter-chips";
import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { Pager, SectionError } from "@/components/app-shell/states";
import { AdminSearchForm } from "@/features/admin/components/admin-filters";
import { AdminTable, Pill, Stack, When } from "@/features/admin/components/admin-ui";
import { hasNarrowingFilters, parseAdminRequestFilters } from "@/features/admin/filters";
import { countAdminRequests, listAdminRequests } from "@/features/admin/server/operations";
import { requireRole } from "@/features/auth/server/dal";
import { BookingStatusBadge } from "@/features/bookings/components/booking-display";
import { bookingModeLabels, serviceRequestStatuses } from "@/features/bookings/types";
import { getCatalogue } from "@/features/catalogue/server/queries";
import { requestStatusLabels, urgencyOptions } from "@/features/requests/types";
import { parsePageRequest } from "@/lib/pagination";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Service requests") };
}

export default function AdminRequestsPage(props: PageProps<"/[lang]/admin/requests">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

const tones = { open: "orange", assigned: "blue", cancelled: "grey", expired: "grey" } as const;

async function Content({ searchParams }: PageProps<"/[lang]/admin/requests">) {
  const t = await getT();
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
        title={t("Service requests")}
        description={t("Every request customers have submitted, newest first. Open one for its full history, responses and job.")}
      >
        <FilterChips
          label={t("Filter requests by status")}
          basePath="/admin/requests"
          params={params}
          param="status"
          current={filters.status ?? "all"}
          options={(["all", ...serviceRequestStatuses] as const).map((s) => ({
            value: s,
            label: s === "all" ? t("All") : requestStatusLabels[s],
            count: counts?.[s],
          }))}
        />
      </PageHeader>
      <AdminSearchForm
        action="/admin/requests"
        status={filters.status}
        values={{ q: filters.rawQ, mode: filters.mode, district: filters.district, categoryId: filters.categoryId }}
        categories={categories}
        placeholder={t("Request id, title, service, area or customer")}
      />
      {result === null ? (
        <SectionError>{t("We couldn't load requests. Refresh the page to try again.")}</SectionError>
      ) : (
        <>
          <AdminTable
            caption={t("Service requests")}
            columns={[
              { label: t("Request") },
              { label: t("Type") },
              { label: t("Customer") },
              { label: t("Area") },
              { label: t("Responses") },
              { label: t("Status") },
              { label: t("Submitted") },
            ]}
            rows={result.items.map((r) => ({
              key: r.id,
              href: `/admin/requests/${r.id}`,
              cells: [
                <Stack key="t" main={r.title} sub={`${t(r.serviceName)} · ${t(urgencyOptions[r.urgency].label)}`} />,
                t(bookingModeLabels[r.mode]),
                r.customerName,
                `${r.city}, ${t(r.district)}`,
                <span key="o" className="tabular-nums">
                  {r.mode === "quote_online" ? t.n(r.quotationCount, "{n} quote", "{n} quotes") : t.n(r.offerCount, "{n} offer", "{n} offers")}
                </span>,
                r.bookingStatus ? (
                  <BookingStatusBadge key="s" status={r.bookingStatus} />
                ) : (
                  <Pill key="s" tone={tones[r.status]}>
                    {t(requestStatusLabels[r.status])}
                  </Pill>
                ),
                <When key="when" at={r.createdAt} />,
              ],
            }))}
            empty={
              result.partial
                ? { title: t("No matches in this stretch"), description: t("Use “Keep looking” below to search older requests.") }
                : narrowed
                  ? { title: t("No requests match"), description: t("Try different words or fewer filters.") }
                  : { title: t("No requests here"), description: t("Customer requests appear as soon as they're submitted.") }
            }
          />
          <Pager basePath="/admin/requests" params={params} page={page} result={result} noun={t("requests")} />
        </>
      )}
    </div>
  );
}
