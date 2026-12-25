import { ArrowLeft, ArrowRight, Film, MapPin, Phone, Radio, Users, UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { FormAlert } from "@/components/forms/form-alert";
import { addressLines, formatPhone } from "@/features/addresses/format";
import { requireRole } from "@/features/auth/server/dal";
import { BookingPanel } from "@/features/bookings/components/booking-panel";
import { RemoteQuotationsComparison, VisitOffersComparison } from "@/features/bookings/components/quote-comparison";
import { countAvailableTechnicians, getBookingView } from "@/features/bookings/server/repository";
import { listRemoteQuotations, listVisitOffers } from "@/features/bookings/server/quotes";
import { getConversation } from "@/features/messages/server/repository";
import { NotificationFeed } from "@/features/notifications/components/notification-feed";
import { listRequestNotifications } from "@/features/notifications/server/notify";
import { CancelRequestButton } from "@/features/requests/components/cancel-request-button";
import { RequestStatusBadge } from "@/features/requests/components/request-status-badge";
import { formatBytes, formatSchedule } from "@/features/requests/format";
import { requestIdSchema } from "@/features/requests/schemas";
import { getCustomerRequest } from "@/features/requests/server/repository";
import {
  cancellationReasonLabels,
  requestStatusLabels,
  requestTypeLabel,
  urgencyOptions,
} from "@/features/requests/types";
import { formatDateTime } from "@/lib/format";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Request") };
}

const messages: Record<string, { title: string; body: string }> = {
  created: {
    title: "Request submitted",
    body: "Your request is open. Technician responses will appear on this page.",
  },
  cancelled: { title: "Request cancelled", body: "Technicians will no longer see this request." },
};

export default function RequestPage(props: PageProps<"/[lang]/customer/requests/[requestId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <RequestPageContent {...props} />
    </Suspense>
  );
}

async function RequestPageContent({ params, searchParams }: PageProps<"/[lang]/customer/requests/[requestId]">) {
  const t = await getT();
  const { requestId } = await params;
  const user = await requireRole(["customer"], { from: `/customer/requests/${requestId}` });
  const id = requestIdSchema.safeParse(requestId);
  if (!id.success) notFound();
  // Another customer's request is indistinguishable from a missing one.
  const [request, { status }] = await Promise.all([getCustomerRequest(user.uid, id.data), searchParams]);
  if (!request) notFound();
  const message = typeof status === "string" ? messages[status] : undefined;
  const waiting = request.status === "open";
  const [booking, availableNow, offers, quotations, updates] = await Promise.all([
    request.bookingId ? getBookingView({ uid: user.uid, role: "customer" }, request.bookingId) : null,
    waiting
      ? countAvailableTechnicians(request.categoryId, request.district, {
          requireOnline: request.mode === "urgent",
          serviceId: request.serviceId,
        }).catch((error) => {
          console.error("[requests] availability count failed", error);
          return null;
        })
      : null,
    waiting && request.mode === "quote_visit" ? listVisitOffers(user.uid, request.id) : null,
    waiting && request.mode === "quote_online" ? listRemoteQuotations(user.uid, request.id) : null,
    listRequestNotifications(user.uid, request.id).catch(() => null),
  ]);
  const directoryHref = `/customer/technicians?${new URLSearchParams({
    category: request.categoryId,
    service: request.serviceId,
    area: request.district,
    ...(request.mode === "urgent" ? { availability: "online" } : {}),
  })}`;
  // Threads with each responding technician, for the comparison screens.
  const conversationIds = [...(offers ?? []), ...(quotations ?? [])]
    .map((r) => r.conversationId)
    .filter((c): c is string => Boolean(c));
  const threads = Object.fromEntries(
    await Promise.all(conversationIds.map(async (c) => [c, await getConversation(user.uid, c)] as const)),
  );
  const tradeName = t(request.categoryName).toLowerCase();
  const coverage =
    availableNow === null
      ? t("Verified technicians who cover your area can see your request.")
      : request.mode === "urgent"
        ? availableNow === 0
          ? t("No verified {tradeName} technicians covering {district} are online right now. Your request stays open, and technicians will see it when they come online.", { tradeName, district: t(request.district) })
          : t.n(availableNow, "{n} verified {tradeName} technician is online in {district} now and can see your request.", "{n} verified {tradeName} technicians are online in {district} now and can see your request.", { tradeName, district: t(request.district) })
        : availableNow === 0
          ? t("No verified {tradeName} technicians cover {district} yet. Your request stays open in case one joins.", { tradeName, district: t(request.district) })
          : t.n(availableNow, "{n} verified {tradeName} technician covers {district} and can respond.", "{n} verified {tradeName} technicians cover {district} and can respond.", { tradeName, district: t(request.district) });

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link
        href="/customer/requests"
        className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t("All requests")}
      </Link>

      {message ? <FormAlert tone="success" title={message.title}>{message.body}</FormAlert> : null}

      <PageHeader
        eyebrow={requestTypeLabel(request.mode, t)}
        title={request.title}
        description={
          <>
            {t(request.categoryName)}
            {request.subcategoryName ? ` › ${t(request.subcategoryName)}` : ""} · {t(request.serviceName)}
          </>
        }
        actions={
          <>
            {booking ? null : <RequestStatusBadge status={request.status} />}
            {request.canCancel ? <CancelRequestButton requestId={request.id} /> : null}
          </>
        }
      />

      {waiting ? (
        <Panel>
          <div className="flex gap-4">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-md bg-urgent-soft text-urgent">
              <Radio className="size-5" aria-hidden="true" />
            </span>
            <div className="space-y-1 text-sm">
              <p className="text-base font-semibold text-foreground">
                {request.mode === "urgent"
                  ? t("Waiting for a technician to accept")
                  : request.mode === "quote_visit"
                    ? t("Collecting visit offers")
                    : t("Collecting quotations")}
              </p>
              <p className="text-muted-foreground">{coverage}</p>
              <p className="text-muted-foreground">
                {t("Open until {expiresAt}. We'll notify you, and this page updates when someone responds.", { expiresAt: formatDateTime(new Date(request.expiresAt), t.locale) })}
              </p>
              <Link href={directoryHref} className="inline-flex items-center gap-1.5 pt-1 font-medium text-primary hover:underline">
                <Users className="size-4" aria-hidden="true" />
                {t("See and compare the technicians who cover this service")}
              </Link>
            </div>
          </div>
        </Panel>
      ) : null}

      {offers ? (
        <section aria-labelledby="offers-title" className="space-y-3">
          <h2 id="offers-title" className="text-base font-semibold text-foreground">
            {t("Visit offers ({count})", { count: offers.length })}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("Compare each technician's visit fee, available times and profile. After the visit they send an itemized repair quotation for you to approve.")}
          </p>
          <VisitOffersComparison requestId={request.id} offers={offers} threads={threads} canSelect={waiting} />
        </section>
      ) : null}

      {quotations ? (
        <section aria-labelledby="quotes-title" className="space-y-3">
          <h2 id="quotes-title" className="text-base font-semibold text-foreground">
            {t("Quotations ({count})", { count: quotations.filter((q) => q.status === "submitted").length })}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("Each technician quoted privately from your description, photos and measurements. Selecting one confirms the job at that price for the stated scope.")}
          </p>
          <RemoteQuotationsComparison quotations={quotations} threads={threads} canSelect={waiting} />
        </section>
      ) : null}

      {booking ? (
        <>
          <Link
            href={`/customer/bookings/${booking.id}`}
            className="flex items-center justify-between gap-3 rounded-lg border border-primary/30 bg-brand-soft px-4 py-3 text-sm font-medium text-primary hover:underline"
          >
            {t("Open the booking page for this job")}
            <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
          </Link>
          <BookingPanel booking={booking} audience="customer" viewerUid={user.uid} />
        </>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <div className="min-w-0 space-y-5">
          <Panel title={t("The job")}>
            <p className="break-words whitespace-pre-line text-foreground">{request.description}</p>
            <dl className="mt-5 grid gap-4 border-t pt-5 text-sm sm:grid-cols-2">
              <Detail label={t("Urgency")} value={t(urgencyOptions[request.urgency].label)} />
              <Detail label={t("Preferred time")} value={formatSchedule(request.preferredSchedule, t)} />
              <Detail label={t("Requested")} value={formatDateTime(new Date(request.createdAt), t.locale)} />
              {request.status === "open" ? (
                <Detail label={t("Open until")} value={formatDateTime(new Date(request.expiresAt), t.locale)} />
              ) : null}
              {request.measurements ? (
                <Detail label={t("Measurements")} value={request.measurements} wide />
              ) : null}
              {request.siteConditions ? (
                <Detail label={t("Site details")} value={request.siteConditions} wide />
              ) : null}
            </dl>
          </Panel>

          <Panel title={t("Photos & videos")}>
            {request.attachments.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("No files attached.")}</p>
            ) : (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {request.attachments.map((a) => (
                  <li key={a.storagePath} className="overflow-hidden rounded-md border bg-muted/40">
                    {a.url && a.kind === "image" ? (
                      <a href={a.url} target="_blank" rel="noreferrer" className="block aspect-square">
                        {/* Short-lived signed URL to a private object; not optimisable by next/image. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={a.url} alt={a.name} className="size-full object-cover" loading="lazy" />
                      </a>
                    ) : a.url && a.kind === "video" ? (
                      <video src={a.url} controls preload="metadata" className="aspect-square w-full bg-black object-contain">
                        <track kind="captions" />
                      </video>
                    ) : (
                      <span className="flex aspect-square items-center justify-center text-muted-foreground">
                        <Film className="size-6" aria-hidden="true" />
                      </span>
                    )}
                    <p className="truncate px-2.5 py-2 text-xs text-muted-foreground" title={a.name}>
                      {a.name} · {formatBytes(a.sizeBytes)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="min-w-0 space-y-5">
          <Panel title={t("Address")} description={t("Saved with this request. Later changes to your saved addresses don't affect it.")}>
            {request.address ? (
              <div className="space-y-2 text-sm text-muted-foreground">
                <p className="font-medium text-foreground">{t(request.address.label)}</p>
                <p className="flex gap-2">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>
                    {addressLines(request.address, t).map((line) => (
                      <span key={line} className="block">
                        {line}
                      </span>
                    ))}
                  </span>
                </p>
                <p className="flex gap-2">
                  <UserRound className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  {request.address.recipientName}
                </p>
                <p className="flex gap-2">
                  <Phone className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  {formatPhone(request.address.contactNumber)}
                </p>
                {request.address.directions ? (
                  <p className="border-l-2 pl-3 italic">{request.address.directions}</p>
                ) : null}
                {request.accessInstructions ? (
                  <div className="border-t pt-3">
                    <p className="font-medium text-foreground">{t("Access instructions")}</p>
                    <p className="mt-1 break-words whitespace-pre-line">{request.accessInstructions}</p>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {request.city}, {t(request.district)}
              </p>
            )}
          </Panel>

          <Panel title={t("Updates")}>
            {updates === null ? (
              <p className="text-sm text-muted-foreground">{t("Updates couldn't load. Refresh to try again.")}</p>
            ) : (
              <NotificationFeed
                notifications={updates}
                allHref="/customer/notifications"
                empty={t("You'll see offers, quotations and job updates for this request here.")}
              />
            )}
          </Panel>

          <Panel title={t("Activity")}>
            <ol className="space-y-4">
              {request.history.map((event, i) => (
                <li key={`${event.at}-${i}`} className="flex gap-3 text-sm">
                  <span className="mt-1.5 size-2 shrink-0 rounded-[2px] bg-primary" aria-hidden="true" />
                  <div>
                    <p className="font-medium text-foreground">
                      {event.from === null ? t("Request submitted") : t("Status changed to {requestStatus}", { requestStatus: t(requestStatusLabels[event.to]).toLowerCase() })}
                    </p>
                    <p className="text-muted-foreground">{formatDateTime(new Date(event.at), t.locale)}</p>
                    {event.to === "cancelled" && request.cancellation ? (
                      <p className="mt-1 text-muted-foreground">
                        {t(cancellationReasonLabels[request.cancellation.reason])}
                        {request.cancellation.note ? ` — ${request.cancellation.note}` : ""}
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Detail({ label, value, wide = false }: { label: string; value: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium break-words whitespace-pre-line text-foreground">{value}</dd>
    </div>
  );
}
