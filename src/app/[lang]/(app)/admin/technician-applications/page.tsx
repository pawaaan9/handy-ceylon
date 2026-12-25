import { ChevronRight, Inbox } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { FilterChips } from "@/components/app-shell/filter-chips";
import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { Pager } from "@/components/app-shell/states";
import { SearchForm } from "@/features/admin/components/search-form";
import { parseSearch } from "@/features/admin/filters";
import { requireRole } from "@/features/auth/server/dal";
import { ApplicationStatusBadge } from "@/features/technicians/components/application-status-card";
import { countApplicationsByStatus, listApplications } from "@/features/technicians/server/applications";
import { applicationStatusLabels, technicianApplicationStatuses } from "@/features/technicians/types";
import { getCategoryNamer } from "@/features/catalogue/server/queries";
import { formatDate } from "@/lib/format";
import { parsePageRequest } from "@/lib/pagination";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Technician applications") };
}

export default function ApplicationsPage(props: PageProps<"/[lang]/admin/technician-applications">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ApplicationsPageContent {...props} />
    </Suspense>
  );
}

async function ApplicationsPageContent({ searchParams }: PageProps<"/[lang]/admin/technician-applications">) {
  const t = await getT();
  const user = await requireRole(["admin"], { from: "/admin/technician-applications" });
  const params = await searchParams;
  const status = technicianApplicationStatuses.find((s) => s === params.status) ?? (params.status === "all" ? null : "pending");
  const search = parseSearch(params);
  const page = parsePageRequest(params);
  const [result, counts, categoryName] = await Promise.all([
    listApplications(user, { status, ...search }, page),
    countApplicationsByStatus(user).catch(() => null),
    getCategoryNamer(),
  ]);
  const applications = result.items;
  const emptyLabel = search.q ? t("No applications match") : status ? t("No {applicationStatus} applications", { applicationStatus: t(applicationStatusLabels[status]).toLowerCase() }) : t("No applications yet");

  return (
    <div className="space-y-6">
      <PageHeader title={t("Technician applications")} description={t("People asking to work as technicians, newest first.")}>
        <FilterChips
          label={t("Filter by status")}
          basePath="/admin/technician-applications"
          params={params}
          param="status"
          current={status ?? "all"}
          defaultValue="pending"
          options={[
            ...technicianApplicationStatuses.map((s) => ({ value: s as string, label: applicationStatusLabels[s], count: counts?.[s] })),
            { value: "all", label: t("All") },
          ]}
        />
      </PageHeader>
      <SearchForm
        action="/admin/technician-applications"
        label={t("Search applications")}
        placeholder={t("Name, email, mobile, city or skill")}
        value={search.rawQ}
        keep={{ status: status === "pending" ? null : (status ?? "all") }}
      />

      {applications.length === 0 ? (
        <div className="flex flex-col items-center rounded-lg border bg-card px-4 py-16 text-center">
          <Inbox className="size-8 text-muted-foreground" aria-hidden="true" />
          <p className="mt-3 font-medium text-foreground">{emptyLabel}</p>
          <p className="mt-1 text-sm text-muted-foreground">{result.partial ? t("None in this stretch. Use “Keep looking” below to search further.") : search.q ? t("Try different words, or look under “All”.") : t("New submissions will appear here.")}</p>
        </div>
      ) : (
        <ul className="divide-y overflow-hidden rounded-lg border bg-card">
          {applications.map((app) => (
            <li key={app.uid}>
              <Link
                href={`/admin/technician-applications/${app.uid}`}
                className="flex items-center gap-4 px-4 py-4 transition-colors hover:bg-muted/50 sm:px-5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-foreground">{app.displayName}</p>
                    <ApplicationStatusBadge status={app.applicationStatus} />
                  </div>
                  <p className="mt-1 truncate text-sm text-muted-foreground">
                    {t("{serviceCategoryIds} · {city}, {district} · {yearsOfExperience} yrs", { serviceCategoryIds: app.serviceCategoryIds
                      .map((id) => t(categoryName(id)))
                      .join(", "), city: app.city, district: t(app.district), yearsOfExperience: app.yearsOfExperience })}
                  </p>
                </div>
                <p className="hidden text-sm text-muted-foreground sm:block">{formatDate(app.submittedAt, t.locale)}</p>
                <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pager basePath="/admin/technician-applications" params={params} page={page} result={result} noun={t("applications")} />
    </div>
  );
}
