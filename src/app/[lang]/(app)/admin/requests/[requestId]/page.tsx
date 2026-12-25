import { ArrowLeft, ArrowRight, MapPin, UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { SectionError } from "@/components/app-shell/states";
import { ActionForm } from "@/components/forms/action-form";
import { TableScroll } from "@/components/ui/table-scroll";
import { cardCell, cardRow, Pill } from "@/features/admin/components/admin-ui";
import { AuditList } from "@/features/admin/components/audit-list";
import { ContactReveal } from "@/features/admin/components/contact-reveal";
import { adminLinks } from "@/features/admin/links";
import { listAuditFor } from "@/features/admin/server/audit";
import { getAdminRequestDetail } from "@/features/admin/server/operations";
import { requireRole } from "@/features/auth/server/dal";
import { BookingStatusBadge } from "@/features/bookings/components/booking-display";
import { formatVisitSlot } from "@/features/bookings/components/visit-slot";
import { quotationStatusLabels, type OfferStatus } from "@/features/bookings/types";
import { RequestStatusBadge } from "@/features/requests/components/request-status-badge";
import { formatBytes, formatSchedule } from "@/features/requests/format";
import { requestIdSchema } from "@/features/requests/schemas";
import { cancellationReasonLabels, requestStatusLabels, requestTypeLabel, urgencyOptions } from "@/features/requests/types";
import { adminCancelRequestAction } from "@/features/requests/server/actions";
import { formatDateTime, formatLkr } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Request") };
}

const offerStatusLabels: Record<OfferStatus, string> = {
  pending: "Waiting for the customer",
  selected: "Selected",
  not_selected: "Not selected",
  declined: "Declined",
  withdrawn: "Withdrawn",
  expired: "Expired",
};

const actorLabels: Record<string, string> = {
  customer: "Customer",
  technician: "Technician",
  admin: "Administrator",
  system: "Automatic",
};

export default function AdminRequestPage(props: PageProps<"/[lang]/admin/requests/[requestId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/[lang]/admin/requests/[requestId]">) {
  const t = await getT();
  const { requestId } = await params;
  const user = await requireRole(["admin"], { from: `/admin/requests/${requestId}` });
  const id = requestIdSchema.safeParse(requestId);
  if (!id.success) notFound();
  const [detail, audit] = await Promise.all([
    getAdminRequestDetail(user, id.data),
    listAuditFor(user, id.data).catch((error) => {
      console.error("[admin] request history failed", error);
      return null;
    }),
  ]);
  if (!detail) notFound();
  const { request, customer, assignedTechnician, offers, quotations } = detail;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href="/admin/requests" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t("All requests")}
      </Link>

      <PageHeader
        eyebrow={requestTypeLabel(request.mode, t)}
        title={request.title}
        description={
          <>
            {t("{categoryName}{value} · {serviceName} · Request {id}", { categoryName: t(request.categoryName), value: request.subcategoryName ? ` › ${t(request.subcategoryName)}` : "", serviceName: t(request.serviceName), id: request.id })}
          </>
        }
        actions={
          <>
            <RequestStatusBadge status={request.status} />
            {request.bookingStatus ? <BookingStatusBadge status={request.bookingStatus} /> : null}
          </>
        }
      />

      {request.bookingId ? (
        <Link
          href={`/admin/jobs/${request.bookingId}`}
          className="flex items-center justify-between gap-3 rounded-lg border border-primary/30 bg-brand-soft px-4 py-3 text-sm font-medium text-primary hover:underline"
        >
          {assignedTechnician
            ? t("Open the job with {name} — status history, quotations and visit times", { name: assignedTechnician.name })
            : t("Open the job — status history, quotations and visit times")}
          <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
        </Link>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <div className="min-w-0 space-y-5">
          <Panel title={t("The job")}>
            <p className="break-words whitespace-pre-line text-foreground">{request.description}</p>
            <dl className="mt-5 grid gap-4 border-t pt-5 text-sm sm:grid-cols-2">
              <Detail label={t("Urgency")} value={t(urgencyOptions[request.urgency].label)} />
              <Detail label={t("Preferred time")} value={formatSchedule(request.preferredSchedule, t)} />
              <Detail label={t("Submitted")} value={formatDateTime(new Date(request.createdAt), t.locale)} />
              <Detail label={request.status === "open" ? t("Open until") : t("Deadline was")} value={formatDateTime(new Date(request.expiresAt), t.locale)} />
              {request.measurements ? <Detail label={t("Measurements")} value={request.measurements} wide /> : null}
              {request.siteConditions ? <Detail label={t("Site details")} value={request.siteConditions} wide /> : null}
            </dl>
          </Panel>

          <Panel title={t("Visit offers and responses ({count})", { count: offers.length })} description={t("Every technician response, including declined and withdrawn ones.")}>
            {offers.length === 0 ? (
              <p className="text-sm text-muted-foreground">{request.mode === "quote_online" ? t("No visit offers. Quote Online uses quotations.") : t("No technician has responded.")}</p>
            ) : (
              <ul className="divide-y text-sm">
                {offers.map((o) => (
                  <li key={o.technicianId} className="space-y-1 py-3 first:pt-0 last:pb-0">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">{o.technicianName}</span>
                      <Pill tone={o.status === "selected" ? "green" : o.status === "pending" ? "blue" : "grey"}>{t(offerStatusLabels[o.status])}</Pill>
                    </p>
                    <p className="text-muted-foreground">
                      {o.inspectionFeeLkr !== null ? t("Visit fee {inspectionFee}", { inspectionFee: o.inspectionFeeLkr > 0 ? formatLkr(o.inspectionFeeLkr) : t("free") }) : t("No fee given")}
                      {o.etaMinutes ? t(" · arrives in about {etaMinutes} min", { etaMinutes: o.etaMinutes }) : ""}
                      {o.createdAt ? ` · ${formatDateTime(new Date(o.createdAt), t.locale)}` : ""}
                    </p>
                    {o.chosenVisit ? (
                      <p className="text-muted-foreground">{t("Customer chose {chosenVisit}", { chosenVisit: formatVisitSlot(o.chosenVisit, t) })}</p>
                    ) : o.proposedVisits.length ? (
                      <p className="text-muted-foreground">{t("Proposed: {proposedVisits}", { proposedVisits: o.proposedVisits.map((v) => formatVisitSlot(v, t)).join("; ") })}</p>
                    ) : null}
                    {o.message ? <p className="border-l-2 pl-3 text-muted-foreground italic">{o.message}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title={t("Quotations ({count})", { count: quotations.length })} description={t("All versions, newest first, including revisions after approval.")}>
            {quotations.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("No quotations yet.")}</p>
            ) : (
              <TableScroll label={t("Quotations for this request")} className="@container/small-table">
                <table role="table" className="w-full text-left text-sm as-cards:block">
                  <caption className="sr-only">{t("Quotations for this request")}</caption>
                  <thead role="rowgroup" className="text-muted-foreground as-cards:sr-only">
                    <tr role="row" className="border-b">
                      <th role="columnheader" scope="col" className="py-2 pr-3 font-medium">{t("Technician")}</th>
                      <th role="columnheader" scope="col" className="py-2 pr-3 font-medium">{t("Version")}</th>
                      <th role="columnheader" scope="col" className="py-2 pr-3 text-right font-medium">{t("Total")}</th>
                      <th role="columnheader" scope="col" className="py-2 pr-3 font-medium">{t("Status")}</th>
                      <th role="columnheader" scope="col" className="py-2 font-medium">{t("Sent")}</th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup" className="as-cards:block">
                    {quotations.map((q) => (
                      <tr key={q.id} role="row" className={cn("border-b align-top last:border-0 as-cards:py-3", cardRow)}>
                        <td role="cell" className={cn("py-2.5 pr-3 text-foreground", cardCell)}>{q.technicianName}</td>
                        <td role="cell" data-label={t("Version")} className={cn("py-2.5 pr-3 text-muted-foreground", cardCell)}>
                          v{q.version}
                          {q.isRevision ? t(" · price change") : ""}
                          {q.revisionReason ? <span className="block text-xs">“{q.revisionReason}”</span> : null}
                        </td>
                        <td role="cell" data-label={t("Total")} className={cn("py-2.5 pr-3 text-right text-foreground tabular-nums", cardCell)}>{formatLkr(q.totalLkr)}</td>
                        <td role="cell" data-label={t("Status")} className={cn("py-2.5 pr-3 text-muted-foreground", cardCell)}>
                          {t(quotationStatusLabels[q.status])}
                          {q.decisionReason ? <span className="block text-xs">“{q.decisionReason}”</span> : null}
                        </td>
                        <td role="cell" data-label={t("Sent")} className={cn("py-2.5 text-muted-foreground", cardCell)}>{q.createdAt ? formatDateTime(new Date(q.createdAt), t.locale) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            )}
          </Panel>

          <Panel title={t("Photos & videos ({count})", { count: request.attachments.length })}>
            {request.attachments.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("No files attached.")}</p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {request.attachments.map((a) => (
                  <li key={a.storagePath}>
                    {a.url ? (
                      <a href={a.url} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">
                        {a.name}
                      </a>
                    ) : (
                      <span className="text-foreground">{a.name}</span>
                    )}{" "}
                    <span className="text-muted-foreground">· {a.kind === "video" ? t("video") : t("photo")} · {formatBytes(a.sizeBytes)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="min-w-0 space-y-5">
          <Panel title={t("Customer and address")}>
            <div className="space-y-3 text-sm">
              <p className="flex gap-2">
                <UserRound className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <Link href={adminLinks.customer(customer.uid)} className="font-medium text-primary hover:underline">
                  {customer.name}
                </Link>
              </p>
              <p className="flex gap-2 text-muted-foreground">
                <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                {request.city}, {t(request.district)}
              </p>
              <ContactReveal type="request" id={request.id} contact={customer.contact} what={t("contact details and address")} />
            </div>
          </Panel>

          {request.status === "open" ? (
            <Panel title={t("Cancel this request")} description={t("For requests that break the rules or were sent by mistake. Technicians stop seeing it.")}>
              <ActionForm
                action={adminCancelRequestAction}
                values={{ requestId: request.id }}
                fields={[{ name: "reason", label: t("Reason (the customer sees this)"), type: "textarea", maxLength: 300 }]}
                openLabel={t("Cancel request")}
                submitLabel={t("Cancel request")}
                tone="destructive"
                intro={t("This can't be undone. The customer and any technician who answered are told.")}
              />
            </Panel>
          ) : null}

          {request.cancellation ? (
            <Panel title={t("Cancellation")}>
              <p className="text-sm text-muted-foreground">
                {t("By {actor} on {at}: {cancellationReason}{value}", { actor: t(actorLabels[request.cancellation.by]) ?? request.cancellation.by, at: formatDateTime(new Date(request.cancellation.at), t.locale), cancellationReason: t(cancellationReasonLabels[request.cancellation.reason]), value: request.cancellation.note ? ` — ${request.cancellation.note}` : "" })}
              </p>
            </Panel>
          ) : null}

          <Panel title={t("Status history")}>
            <ol className="space-y-4">
              {request.history.map((event, i) => (
                <li key={`${event.at}-${i}`} className="flex gap-3 text-sm">
                  <span className="mt-1.5 size-2 shrink-0 rounded-[2px] bg-primary" aria-hidden="true" />
                  <div>
                    <p className="font-medium text-foreground">
                      {event.from === null
                        ? t("Submitted")
                        : `${t(requestStatusLabels[event.from])} → ${t(requestStatusLabels[event.to])}`}
                    </p>
                    <p className="text-muted-foreground">
                      {formatDateTime(new Date(event.at), t.locale)} · {t(actorLabels[event.actorRole]) ?? event.actorRole}
                    </p>
                    {event.note ? <p className="mt-1 text-muted-foreground">{t.message(event.note)}</p> : null}
                  </div>
                </li>
              ))}
            </ol>
          </Panel>

          <Panel title={t("Admin history")} description={t("What administrators did here, contact details opened included.")}>
            {audit === null ? <SectionError /> : <AuditList entries={audit} />}
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Detail({ label, value, wide }: { label: string; value: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words whitespace-pre-line text-foreground">{value}</dd>
    </div>
  );
}
