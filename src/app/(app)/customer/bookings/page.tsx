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

export const metadata: Metadata = { title: "My bookings" };

const groupLabels: Record<BookingGroup, string> = {
  all: "All",
  active: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
};

export default function CustomerBookingsPage(props: PageProps<"/customer/bookings">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/customer/bookings">) {
  const user = await requireRole(["customer"], { from: "/customer/bookings" });
  const params = await searchParams;
  const group = bookingGroups.find((g) => g === params.status) ?? "all";
  const page = parsePageRequest(params);
  const result = await listBookingsPage({ role: "customer", uid: user.uid }, group, page).catch((error) => {
    console.error("[bookings] customer list failed", error);
    return null;
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="My bookings"
        description="Jobs a technician has taken on for you, most recently updated first."
      >
        <FilterChips
          label="Filter bookings"
          basePath="/customer/bookings"
          params={params}
          param="status"
          current={group}
          options={bookingGroups.map((g) => ({ value: g, label: groupLabels[g] }))}
        />
      </PageHeader>
      {result === null ? (
        <SectionError>We couldn&apos;t load your bookings. Refresh the page to try again.</SectionError>
      ) : result.items.length === 0 ? (
        <EmptyState icon={Briefcase} title={group === "all" ? "No bookings yet" : `No ${groupLabels[group].toLowerCase()} bookings`}>
          {group === "all" ? (
            <>
              <p>A booking starts when a technician accepts your request or you choose an offer or quotation.</p>
              <Button asChild size="lg" className="mt-4">
                <Link href="/customer/requests/new">Request a service</Link>
              </Button>
            </>
          ) : (
            <p>Try another filter.</p>
          )}
        </EmptyState>
      ) : (
        <>
          <BookingList bookings={result.items} hrefBase="/customer/bookings" />
          <Pager basePath="/customer/bookings" params={params} page={page} result={result} noun="bookings" />
        </>
      )}
    </div>
  );
}
