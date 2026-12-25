import { CalendarClock, ClipboardList, MapPin, Paperclip, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { EmptyState, Pager } from "@/components/app-shell/states";
import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/features/auth/server/dal";
import { BookingStatusBadge } from "@/features/bookings/components/booking-display";
import { ModeTile } from "@/features/bookings/components/mode-tile";
import { RequestStatusBadge } from "@/features/requests/components/request-status-badge";
import { formatSchedule } from "@/features/requests/format";
import { listCustomerRequestsPage } from "@/features/requests/server/repository";
import { requestTypeLabel } from "@/features/requests/types";
import { formatDate } from "@/lib/format";
import { parsePageRequest } from "@/lib/pagination";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("My requests") };
}

export default function RequestsPage(props: PageProps<"/[lang]/customer/requests">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <RequestsPageContent {...props} />
    </Suspense>
  );
}

async function RequestsPageContent({ searchParams }: PageProps<"/[lang]/customer/requests">) {
  const t = await getT();
  const user = await requireRole(["customer"], { from: "/customer/requests" });
  const params = await searchParams;
  const page = parsePageRequest(params);
  let result;
  try {
    result = await listCustomerRequestsPage(user.uid, page);
  } catch (error) {
    console.error("[requests] failed to list", error);
    result = null;
  }
  const requests = result?.items ?? null;

  const newButton = (
    <Button asChild size="xl">
      <Link href="/customer/requests/new">
        <Plus data-icon="inline-start" aria-hidden="true" />
        {t("New request")}
      </Link>
    </Button>
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title={t("My requests")}
        description={t("Every job you've asked for, newest first.")}
        actions={requests && (requests.length > 0 || page.after) ? newButton : undefined}
      />

      {requests === null ? (
        <FormAlert tone="error">{t("We couldn't load your requests. Please refresh the page to try again.")}</FormAlert>
      ) : requests.length === 0 ? (
        <EmptyState icon={ClipboardList} title={t("No requests yet")} className="py-14">
          <p>{t("Describe a job once and verified technicians near you can respond.")}</p>
          <div className="mt-5">{newButton}</div>
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {requests.map((r) => (
            <li key={r.id}>
              <Link
                href={`/customer/requests/${r.id}`}
                className="block rounded-lg border bg-card p-4 transition-colors hover:border-primary/50 sm:p-5 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <div className="flex flex-wrap items-start gap-x-3.5 gap-y-2">
                  <ModeTile mode={r.mode} className="size-10" />
                  <div className="min-w-0 flex-1 basis-[60%] sm:basis-0">
                    <p className="text-xs font-semibold tracking-wide text-primary uppercase">
                      {requestTypeLabel(r.mode, t)}
                    </p>
                    <h2 className="mt-1 font-semibold text-foreground">{r.title}</h2>
                    <p className="text-sm text-muted-foreground">
                      {t(r.categoryName)} · {t(r.serviceName)}
                    </p>
                  </div>
                  {r.bookingStatus ? <BookingStatusBadge status={r.bookingStatus} /> : <RequestStatusBadge status={r.status} />}
                </div>
                <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="size-4" aria-hidden="true" />
                    {r.city}, {t(r.district)}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarClock className="size-4" aria-hidden="true" />
                    {formatSchedule(r.preferredSchedule, t)}
                  </span>
                  {r.attachmentCount > 0 ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Paperclip className="size-4" aria-hidden="true" />
                      {r.attachmentCount} {r.attachmentCount === 1 ? t("file") : t("files")}
                    </span>
                  ) : null}
                  <span>{t("Requested {createdAt}", { createdAt: formatDate(r.createdAt, t.locale) })}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {result ? <Pager basePath="/customer/requests" params={params} page={page} result={result} noun={t("requests")} /> : null}
    </div>
  );
}
