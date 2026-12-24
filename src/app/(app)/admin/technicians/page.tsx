import type { Metadata } from "next";
import { Suspense } from "react";

import { FilterChips } from "@/components/app-shell/filter-chips";
import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { Pager, SectionError } from "@/components/app-shell/states";
import { AdminTable, Pill, Stack } from "@/features/admin/components/admin-ui";
import { SearchForm } from "@/features/admin/components/search-form";
import { parseSearch } from "@/features/admin/filters";
import { adminLinks } from "@/features/admin/links";
import { countTechnicians, listTechniciansPage, technicianFilters } from "@/features/admin/server/people";
import { requireRole } from "@/features/auth/server/dal";
import { getCategoryNamer } from "@/features/catalogue/server/queries";
import { formatDate } from "@/lib/format";
import { parsePageRequest } from "@/lib/pagination";

export const metadata: Metadata = { title: "Technicians" };

export default function AdminTechniciansPage(props: PageProps<"/admin/technicians">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/admin/technicians">) {
  const user = await requireRole(["admin"], { from: "/admin/technicians" });
  const params = await searchParams;
  const filter = technicianFilters.find((f) => f === params.status) ?? "all";
  const search = parseSearch(params);
  const page = parsePageRequest(params);
  const [result, counts, categoryName] = await Promise.all([
    listTechniciansPage(user, { status: filter, ...search }, page).catch((error) => {
      console.error("[admin] technician list failed", error);
      return null;
    }),
    countTechnicians(user).catch(() => null),
    getCategoryNamer(),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Technicians"
        description="Approved technician accounts, their coverage and live availability. New technicians come from approved applications."
      >
        <FilterChips
          label="Filter technicians"
          basePath="/admin/technicians"
          params={params}
          param="status"
          current={filter}
          options={technicianFilters.map((f) => ({
            value: f,
            label: f === "all" ? "All" : f[0].toUpperCase() + f.slice(1),
            count: counts?.[f],
          }))}
        />
      </PageHeader>
      <SearchForm
        action="/admin/technicians"
        label="Search technicians"
        placeholder="Name, email, mobile, city or skill"
        value={search.rawQ}
        keep={{ status: filter === "all" ? null : filter }}
      />
      {result === null ? (
        <SectionError>We couldn&apos;t load technicians. Refresh the page to try again.</SectionError>
      ) : (
        <>
          <AdminTable
            caption="Technicians"
            columns={[
              { label: "Technician" },
              { label: "Phone" },
              { label: "Services" },
              { label: "Districts" },
              { label: "Availability" },
              { label: "Account" },
              { label: "Jobs · rating" },
              { label: "Approved" },
            ]}
            rows={result.items.map((t) => ({
              key: t.uid,
              href: adminLinks.technician(t.uid),
              cells: [
                <Stack key="n" main={t.displayName} sub={t.contact.email ?? "No email"} />,
                t.contact.phoneNumber ?? "—",
                <span key="c" className="text-muted-foreground">{t.categoryIds.map(categoryName).join(", ") || "—"}</span>,
                <Stack key="d" main={`${t.city}, ${t.district}`} sub={`Covers ${t.serviceDistricts.length} district${t.serviceDistricts.length === 1 ? "" : "s"}`} />,
                <Pill key="a" tone={t.availability === "online" ? "green" : "grey"}>{t.availability === "online" ? "Online" : "Offline"}</Pill>,
                <Pill key="s" tone={t.active ? "blue" : "red"}>
                  {t.active ? "Active" : "Suspended"}
                </Pill>,
                <span key="j" className="tabular-nums">
                  {t.completedJobs} · {t.ratingCount > 0 ? `${t.ratingAverage.toFixed(1)} (${t.ratingCount})` : "no reviews"}
                </span>,
                t.approvedAt ? formatDate(t.approvedAt) : "—",
              ],
            }))}
            empty={{
              title: search.q ? "No technicians match" : filter === "all" ? "No technicians yet" : `No ${filter} technicians`,
              description: result.partial
                ? "None in this stretch. Use “Keep looking” below to search further."
                : search.q
                  ? "Try different words or clear the search."
                  : "Technicians appear here once you approve their application.",
            }}
          />
          <Pager basePath="/admin/technicians" params={params} page={page} result={result} noun="technicians" />
        </>
      )}
    </div>
  );
}
