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
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Technicians") };
}

export default function AdminTechniciansPage(props: PageProps<"/[lang]/admin/technicians">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/[lang]/admin/technicians">) {
  const t = await getT();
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
        title={t("Technicians")}
        description={t("Approved technician accounts, their coverage and live availability. New technicians come from approved applications.")}
      >
        <FilterChips
          label={t("Filter technicians")}
          basePath="/admin/technicians"
          params={params}
          param="status"
          current={filter}
          options={technicianFilters.map((f) => ({
            value: f,
            label: f === "all" ? t("All") : f[0].toUpperCase() + f.slice(1),
            count: counts?.[f],
          }))}
        />
      </PageHeader>
      <SearchForm
        action="/admin/technicians"
        label={t("Search technicians")}
        placeholder={t("Name, email, mobile, city or skill")}
        value={search.rawQ}
        keep={{ status: filter === "all" ? null : filter }}
      />
      {result === null ? (
        <SectionError>{t("We couldn't load technicians. Refresh the page to try again.")}</SectionError>
      ) : (
        <>
          <AdminTable
            caption={t("Technicians")}
            columns={[
              { label: t("Technician") },
              { label: t("Phone") },
              { label: t("Services") },
              { label: t("Districts") },
              { label: t("Availability") },
              { label: t("Account") },
              { label: t("Jobs · rating") },
              { label: t("Approved") },
            ]}
            rows={result.items.map((tech) => ({
              key: tech.uid,
              href: adminLinks.technician(tech.uid),
              cells: [
                <Stack key="n" main={tech.displayName} sub={tech.contact.email ?? t("No email")} />,
                tech.contact.phoneNumber ?? "—",
                <span key="c" className="text-muted-foreground">{tech.categoryIds.map((id) => t(categoryName(id))).join(", ") || "—"}</span>,
                <Stack key="d" main={`${tech.city}, ${t(tech.district)}`} sub={t.n(tech.serviceDistricts.length, "Covers {n} district", "Covers {n} districts")} />,
                <Pill key="a" tone={tech.availability === "online" ? "green" : "grey"}>{tech.availability === "online" ? t("Online") : t("Offline")}</Pill>,
                <Pill key="s" tone={tech.active ? "blue" : "red"}>
                  {tech.active ? t("Active") : t("Suspended")}
                </Pill>,
                <span key="j" className="tabular-nums">
                  {tech.completedJobs} · {tech.ratingCount > 0 ? `${tech.ratingAverage.toFixed(1)} (${tech.ratingCount})` : t("no reviews")}
                </span>,
                tech.approvedAt ? formatDate(tech.approvedAt, t.locale) : "—",
              ],
            }))}
            empty={{
              title: search.q ? t("No technicians match") : filter === "all" ? t("No technicians yet") : t("No {filter} technicians", { filter }),
              description: result.partial
                ? t("None in this stretch. Use “Keep looking” below to search further.")
                : search.q
                  ? t("Try different words or clear the search.")
                  : t("Technicians appear here once you approve their application."),
            }}
          />
          <Pager basePath="/admin/technicians" params={params} page={page} result={result} noun={t("technicians")} />
        </>
      )}
    </div>
  );
}
