import { Briefcase } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { FilterChips } from "@/components/app-shell/filter-chips";
import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { EmptyState, Pager, SectionError } from "@/components/app-shell/states";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/features/auth/server/dal";
import { BookingList } from "@/features/bookings/components/booking-list";
import { bookingGroups, listBookingsPage, type BookingGroup } from "@/features/bookings/server/repository";
import { parsePageRequest } from "@/lib/pagination";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("My jobs") };
}

const groupLabels: Record<BookingGroup, string> = {
  all: "All",
  active: "Active",
  completed: "Completed",
  cancelled: "Cancelled",
};

export default function TechnicianJobsPage(props: PageProps<"/[lang]/technician/jobs">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TechnicianJobsContent {...props} />
    </Suspense>
  );
}

async function TechnicianJobsContent({ searchParams }: PageProps<"/[lang]/technician/jobs">) {
  const t = await getT();
  const user = await requireRole(["technician"], { from: "/technician/jobs" });
  const params = await searchParams;
  const group = bookingGroups.find((g) => g === params.status) ?? "active";
  const page = parsePageRequest(params);
  const result = await listBookingsPage({ role: "technician", uid: user.uid }, group, page).catch((error) => {
    console.error("[technician] failed to list jobs", error);
    return null;
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title={t("My jobs")} description={t("Jobs you've taken on, most recently updated first.")}>
        <FilterChips
          label={t("Filter jobs")}
          basePath="/technician/jobs"
          params={params}
          param="status"
          current={group}
          defaultValue="active"
          options={(["active", "completed", "cancelled", "all"] as const).map((g) => ({ value: g, label: groupLabels[g] }))}
        />
      </PageHeader>
      {result === null ? (
        <SectionError>{t("We couldn't load your jobs. Refresh the page to try again.")}</SectionError>
      ) : result.items.length === 0 ? (
        <EmptyState icon={Briefcase} title={group === "active" ? t("No active jobs") : t("No {group} jobs", { group: t(groupLabels[group]).toLowerCase() })}>
          {group === "active" ? (
            <>
              <p>{t("Accept an urgent request, or wait for a customer to choose your offer or quotation.")}</p>
              <Button asChild size="lg" className="mt-4">
                <Link href="/technician/requests">{t("Browse job requests")}</Link>
              </Button>
            </>
          ) : (
            <p>{t("Try another filter.")}</p>
          )}
        </EmptyState>
      ) : (
        <>
          <BookingList bookings={result.items} hrefBase="/technician/jobs" />
          <Pager basePath="/technician/jobs" params={params} page={page} result={result} noun={t("jobs")} />
        </>
      )}
    </div>
  );
}
