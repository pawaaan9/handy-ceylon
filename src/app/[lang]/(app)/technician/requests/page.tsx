import { ArrowRight, Clock, Inbox, MapPin, Paperclip } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { FilterChips } from "@/components/app-shell/filter-chips";
import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { EmptyState, Pager } from "@/components/app-shell/states";
import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/features/auth/server/dal";
import { AvailabilityToggle, RequestResponse } from "@/features/bookings/components/technician-request-actions";
import { ModeTile } from "@/features/bookings/components/mode-tile";
import { QueueFilterForm } from "@/features/bookings/components/queue-filters";
import { parseQueueFilters } from "@/features/bookings/queue";
import { browseAvailableRequests } from "@/features/bookings/server/repository";
import { bookingModeLabels, bookingModes } from "@/features/bookings/types";
import { getCatalogue } from "@/features/catalogue/server/queries";
import type { AvailableRequestView } from "@/features/bookings/views";
import { formatSchedule } from "@/features/requests/format";
import { urgencyOptions } from "@/features/requests/types";
import { getTechnicianProfileView } from "@/features/technicians/server/workspace";
import { formatDateTime } from "@/lib/format";
import { parsePageRequest } from "@/lib/pagination";
import { cn } from "@/lib/utils";
import { getT } from "@/i18n/server";
import { useT } from "#i18n";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Job requests") };
}

export default function TechnicianRequestsPage(props: PageProps<"/[lang]/technician/requests">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TechnicianRequestsContent {...props} />
    </Suspense>
  );
}

const typeOptions = [
  { value: "all", label: "All" },
  ...bookingModes.map((m) => ({ value: m, label: bookingModeLabels[m] })),
];

async function TechnicianRequestsContent({ searchParams }: PageProps<"/[lang]/technician/requests">) {
  const t = await getT();
  const user = await requireRole(["technician"], { from: "/technician/requests" });
  const params = await searchParams;
  const [profile, catalogue] = await Promise.all([
    getTechnicianProfileView(user.uid).catch(() => null),
    getCatalogue(),
  ]);
  const services = catalogue.status === "ok" ? catalogue.catalogue.services : [];
  const myCategoryIds = profile?.categoryIds ?? [];
  // The services this technician offers: their chosen ones, or every service in a category they didn't narrow.
  const myServices = services.filter(
    (svc) =>
      myCategoryIds.includes(svc.categoryId) &&
      ((profile?.servicesByCategory[svc.categoryId] ?? []).length === 0 ||
        profile!.servicesByCategory[svc.categoryId].includes(svc.id)),
  );
  const filters = parseQueueFilters(params, {
    categoryIds: myCategoryIds,
    serviceIds: myServices.map((svc) => svc.id),
    districts: profile?.serviceDistricts ?? [],
  });
  const page = parsePageRequest(params);
  let result;
  try {
    result = await browseAvailableRequests(user.uid, filters, page);
  } catch (error) {
    console.error("[technician] failed to list requests", error);
    result = null;
  }
  const categoryName = (id: string) =>
    (catalogue.status === "ok" ? catalogue.catalogue.categories.find((c) => c.id === id)?.name : null) ?? id;
  const filtered = Object.values(filters).some(Boolean);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title={t("Job requests")}
        description={t("Requests in your service categories and districts, newest first. Accept urgent jobs, offer visits, or quote online.")}
      />

      {result === null ? (
        <FormAlert tone="error">{t("We couldn't load requests. Refresh the page to try again.")}</FormAlert>
      ) : result.technician === null ? (
        <FormAlert tone="error">{t("Your technician profile could not be found. Contact Handy Ceylon support.")}</FormAlert>
      ) : !result.technician.canQuote ? (
        <FormAlert tone="error" title={t("Requests are unavailable")}>
          <p>{result.technician.blockedReason}</p>
          <p className="mt-2">
            <Link href="/technician/settings" className="font-medium text-primary hover:underline">
              {t("See your account status")}
            </Link>
          </p>
        </FormAlert>
      ) : (
        <>
          <Panel>
            <AvailabilityToggle availability={result.technician.availability} />
            <p className="mt-2 text-sm text-muted-foreground">
              {t("{blockedReason} Online status only affects urgent jobs; you can send visit offers and quotations at any time.", { blockedReason: result.technician.blockedReason ?? t("You can accept Get Help Now requests.") })}
            </p>
          </Panel>

          <FilterChips
            label={t("Filter by booking type")}
            basePath="/technician/requests"
            params={params}
            param="type"
            current={filters.mode ?? "all"}
            options={typeOptions}
          />
          <QueueFilterForm
            action="/technician/requests"
            filters={filters}
            categories={myCategoryIds.map((id) => ({ id, name: categoryName(id) }))}
            services={myServices.map((svc) => ({ id: svc.id, name: svc.name, categoryId: svc.categoryId }))}
            districts={profile?.serviceDistricts ?? []}
          />

          {result.page.items.length === 0 ? (
            <EmptyState icon={Inbox} title={filtered ? t("No requests match these filters") : t("No requests right now")}>
              {result.page.partial ? (
                <p>{t("None in the most recent requests. Use “Keep looking” below to search further back.")}</p>
              ) : filtered ? (
                <p>{t("Try fewer filters, or clear them to see everything you cover.")}</p>
              ) : (
                <p>{t("New requests in your categories and districts appear here. Refresh to check again.")}</p>
              )}
            </EmptyState>
          ) : (
            <ul className="space-y-4">
              {result.page.items.map((r) => (
                <li key={r.id}>
                  <RequestCard
                    request={r}
                    canAcceptUrgent={result.technician!.canAcceptUrgent}
                    suggestedFeeLkr={result.technician!.baseVisitFeeLkr}
                  />
                </li>
              ))}
            </ul>
          )}
          <Pager basePath="/technician/requests" params={params} page={page} result={result.page} noun={t("requests")} />
        </>
      )}
    </div>
  );
}

const responseLabels = { offer_pending: "Offer sent", quote_submitted: "Quotation sent" } as const;

function RequestCard({
  request: r,
  canAcceptUrgent,
  suggestedFeeLkr,
}: {
  request: AvailableRequestView;
  canAcceptUrgent: boolean;
  suggestedFeeLkr: number | null;
}) {
  const t = useT();
  return (
    <article className="rounded-lg border bg-card p-4 sm:p-5" aria-labelledby={`req-${r.id}`}>
      <div className="flex flex-wrap items-start gap-x-3.5 gap-y-2">
        <ModeTile mode={r.mode} className="size-10" />
        <div className="min-w-0 flex-1 basis-[60%] sm:basis-0">
          <p className={cn("text-xs font-semibold tracking-wide uppercase", r.mode === "urgent" ? "text-urgent" : "text-primary")}>
            {r.mode === "urgent" ? t("Get Help Now") : t("Get a Quote › {bookingMode}", { bookingMode: t(bookingModeLabels[r.mode]) })}
          </p>
          <h2 id={`req-${r.id}`} className="mt-0.5 font-semibold text-foreground">
            {r.title}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t(r.categoryName)} · {t(r.serviceName)}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {r.myResponse ? (
            <span className="rounded-sm bg-success/10 px-2.5 py-0.5 text-xs font-semibold text-success">
              {t(responseLabels[r.myResponse])}
            </span>
          ) : null}
          <span
            className={cn(
              "rounded-sm px-2.5 py-0.5 text-xs font-semibold",
              r.urgency === "emergency" ? "bg-urgent text-urgent-foreground" : "bg-urgent-soft text-urgent",
            )}
          >
            {t(urgencyOptions[r.urgency].label)}
          </span>
        </div>
      </div>
      <p className="mt-3 line-clamp-3 text-sm break-words whitespace-pre-line text-foreground">{r.description}</p>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <MapPin className="size-4" aria-hidden="true" />
          {r.city}, {t(r.district)}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Clock className="size-4" aria-hidden="true" />
          {r.mode === "urgent" ? t("Requested {createdAt}", { createdAt: formatDateTime(new Date(r.createdAt), t.locale) }) : formatSchedule(r.preferredSchedule, t)}
        </span>
        {r.attachmentCount > 0 ? (
          <span className="inline-flex items-center gap-1.5">
            <Paperclip className="size-4" aria-hidden="true" />
            {t.n(r.attachmentCount, "{n} file", "{n} files")}
          </span>
        ) : null}
      </div>
      {r.mode === "urgent" ? (
        <>
          <p className="mt-2 text-xs text-muted-foreground">{t("The exact address and contact details are shared once you accept.")}</p>
          <div className="mt-4">
            <RequestResponse requestId={r.id} title={r.title} canAccept={canAcceptUrgent} suggestedFeeLkr={suggestedFeeLkr} />
          </div>
        </>
      ) : (
        <div className="mt-4 border-t pt-4">
          <Button asChild size="lg" variant={r.myResponse ? "outline" : "default"}>
            <Link href={`/technician/requests/${r.id}`}>
              {r.myResponse
                ? t("View your response")
                : r.mode === "quote_visit"
                  ? t("View and offer a visit")
                  : t("View and send a quotation")}
              <ArrowRight data-icon="inline-end" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      )}
    </article>
  );
}
