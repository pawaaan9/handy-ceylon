import { ArrowLeft, ArrowRight, Mail, MapPin, Phone, UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { addressLines, formatPhone } from "@/features/addresses/format";
import { Pill } from "@/features/admin/components/admin-ui";
import { getAdminRequestDetail } from "@/features/admin/server/operations";
import { requireRole } from "@/features/auth/server/dal";
import { BookingStatusBadge } from "@/features/bookings/components/booking-display";
import { formatVisitSlot } from "@/features/bookings/components/visit-slot";
import { quotationStatusLabels, type OfferStatus } from "@/features/bookings/types";
import { RequestStatusBadge } from "@/features/requests/components/request-status-badge";
import { formatBytes, formatSchedule } from "@/features/requests/format";
import { requestIdSchema } from "@/features/requests/schemas";
import { cancellationReasonLabels, requestStatusLabels, requestTypeLabel, urgencyOptions } from "@/features/requests/types";
import { formatDateTime, formatLkr, formatLocalMobile } from "@/lib/format";

export const metadata: Metadata = { title: "Request" };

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

export default function AdminRequestPage(props: PageProps<"/admin/requests/[requestId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/requests/[requestId]">) {
  const { requestId } = await params;
  const user = await requireRole(["admin"], { from: `/admin/requests/${requestId}` });
  const id = requestIdSchema.safeParse(requestId);
  if (!id.success) notFound();
  const detail = await getAdminRequestDetail(user, id.data);
  if (!detail) notFound();
  const { request, customer, assignedTechnician, offers, quotations } = detail;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href="/admin/requests" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />
        All requests
      </Link>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-primary">{requestTypeLabel(request.mode)}</p>
          <h1 className="mt-1 text-2xl font-bold break-words text-foreground sm:text-3xl">{request.title}</h1>
          <p className="mt-1.5 text-muted-foreground">
            {request.categoryName}
            {request.subcategoryName ? ` › ${request.subcategoryName}` : ""} · {request.serviceName} · Request {request.id}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RequestStatusBadge status={request.status} className="px-3 py-1 text-sm" />
          {request.bookingStatus ? <BookingStatusBadge status={request.bookingStatus} className="px-3 py-1 text-sm" /> : null}
        </div>
      </div>

      {request.bookingId ? (
        <Link
          href={`/admin/jobs/${request.bookingId}`}
          className="flex items-center justify-between gap-3 rounded-xl border border-primary/30 bg-brand-soft px-4 py-3 text-sm font-medium text-primary hover:underline"
        >
          Open the job{assignedTechnician ? ` with ${assignedTechnician.name}` : ""} — status history, quotations and visit times
          <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
        </Link>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-5">
          <Panel title="The job">
            <p className="break-words whitespace-pre-line text-foreground">{request.description}</p>
            <dl className="mt-5 grid gap-4 border-t pt-5 text-sm sm:grid-cols-2">
              <Detail label="Urgency" value={urgencyOptions[request.urgency].label} />
              <Detail label="Preferred time" value={formatSchedule(request.preferredSchedule)} />
              <Detail label="Submitted" value={formatDateTime(new Date(request.createdAt))} />
              <Detail label={request.status === "open" ? "Open until" : "Deadline was"} value={formatDateTime(new Date(request.expiresAt))} />
              {request.measurements ? <Detail label="Measurements" value={request.measurements} wide /> : null}
              {request.siteConditions ? <Detail label="Site details" value={request.siteConditions} wide /> : null}
            </dl>
          </Panel>

          <Panel title={`Visit offers and responses (${offers.length})`} description="Every technician response, including declined and withdrawn ones.">
            {offers.length === 0 ? (
              <p className="text-sm text-muted-foreground">No technician has responded{request.mode === "quote_online" ? " with an offer (Quote Online uses quotations)" : ""}.</p>
            ) : (
              <ul className="divide-y text-sm">
                {offers.map((o) => (
                  <li key={o.technicianId} className="space-y-1 py-3 first:pt-0 last:pb-0">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">{o.technicianName}</span>
                      <Pill tone={o.status === "selected" ? "green" : o.status === "pending" ? "blue" : "grey"}>{offerStatusLabels[o.status]}</Pill>
                    </p>
                    <p className="text-muted-foreground">
                      {o.inspectionFeeLkr !== null ? `Visit fee ${o.inspectionFeeLkr > 0 ? formatLkr(o.inspectionFeeLkr) : "free"}` : "No fee given"}
                      {o.etaMinutes ? ` · arrives in about ${o.etaMinutes} min` : ""}
                      {o.createdAt ? ` · ${formatDateTime(new Date(o.createdAt))}` : ""}
                    </p>
                    {o.chosenVisit ? (
                      <p className="text-muted-foreground">Customer chose {formatVisitSlot(o.chosenVisit)}</p>
                    ) : o.proposedVisits.length ? (
                      <p className="text-muted-foreground">Proposed: {o.proposedVisits.map(formatVisitSlot).join("; ")}</p>
                    ) : null}
                    {o.message ? <p className="border-l-2 pl-3 text-muted-foreground italic">{o.message}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title={`Quotations (${quotations.length})`} description="All versions, newest first, including revisions after approval.">
            {quotations.length === 0 ? (
              <p className="text-sm text-muted-foreground">No quotations yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[32rem] text-left text-sm">
                  <caption className="sr-only">Quotations for this request</caption>
                  <thead className="text-muted-foreground">
                    <tr className="border-b">
                      <th scope="col" className="py-2 pr-3 font-medium">Technician</th>
                      <th scope="col" className="py-2 pr-3 font-medium">Version</th>
                      <th scope="col" className="py-2 pr-3 text-right font-medium">Total</th>
                      <th scope="col" className="py-2 pr-3 font-medium">Status</th>
                      <th scope="col" className="py-2 font-medium">Sent</th>
                    </tr>
                  </thead>
                  <tbody>
                    {quotations.map((q) => (
                      <tr key={q.id} className="border-b align-top last:border-0">
                        <td className="py-2.5 pr-3 text-foreground">{q.technicianName}</td>
                        <td className="py-2.5 pr-3 text-muted-foreground">
                          v{q.version}
                          {q.isRevision ? " · price change" : ""}
                          {q.revisionReason ? <span className="block text-xs">“{q.revisionReason}”</span> : null}
                        </td>
                        <td className="py-2.5 pr-3 text-right text-foreground tabular-nums">{formatLkr(q.totalLkr)}</td>
                        <td className="py-2.5 pr-3 text-muted-foreground">
                          {quotationStatusLabels[q.status]}
                          {q.decisionReason ? <span className="block text-xs">“{q.decisionReason}”</span> : null}
                        </td>
                        <td className="py-2.5 text-muted-foreground">{q.createdAt ? formatDateTime(new Date(q.createdAt)) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <Panel title={`Photos & videos (${request.attachments.length})`}>
            {request.attachments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No files attached.</p>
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
                    <span className="text-muted-foreground">· {a.kind} · {formatBytes(a.sizeBytes)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="Customer">
            <div className="space-y-2 text-sm text-muted-foreground">
              <p className="flex gap-2 font-medium text-foreground">
                <UserRound className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                {customer.name}
              </p>
              {customer.email ? (
                <p className="flex gap-2 break-all">
                  <Mail className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  {customer.email}
                </p>
              ) : null}
              {customer.phoneNumber ? (
                <p className="flex gap-2">
                  <Phone className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  {formatLocalMobile(customer.phoneNumber)}
                </p>
              ) : null}
            </div>
          </Panel>

          <Panel title="Address">
            {request.address ? (
              <div className="space-y-2 text-sm text-muted-foreground">
                <p className="flex gap-2">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>
                    {addressLines(request.address).map((line) => (
                      <span key={line} className="block">
                        {line}
                      </span>
                    ))}
                  </span>
                </p>
                <p>
                  Contact: {request.address.recipientName}, {formatPhone(request.address.contactNumber)}
                </p>
                {request.accessInstructions ? (
                  <p className="border-t pt-2 break-words whitespace-pre-line">{request.accessInstructions}</p>
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {request.city}, {request.district}
              </p>
            )}
          </Panel>

          {request.cancellation ? (
            <Panel title="Cancellation">
              <p className="text-sm text-muted-foreground">
                By {actorLabels[request.cancellation.by] ?? request.cancellation.by} on {formatDateTime(new Date(request.cancellation.at))}:{" "}
                {cancellationReasonLabels[request.cancellation.reason]}
                {request.cancellation.note ? ` — ${request.cancellation.note}` : ""}
              </p>
            </Panel>
          ) : null}

          <Panel title="Status history">
            <ol className="space-y-4">
              {request.history.map((event, i) => (
                <li key={`${event.at}-${i}`} className="flex gap-3 text-sm">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                  <div>
                    <p className="font-medium text-foreground">
                      {event.from === null
                        ? "Submitted"
                        : `${requestStatusLabels[event.from]} → ${requestStatusLabels[event.to]}`}
                    </p>
                    <p className="text-muted-foreground">
                      {formatDateTime(new Date(event.at))} · {actorLabels[event.actorRole] ?? event.actorRole}
                    </p>
                    {event.note ? <p className="mt-1 text-muted-foreground">{event.note}</p> : null}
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

function Detail({ label, value, wide }: { label: string; value: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words whitespace-pre-line text-foreground">{value}</dd>
    </div>
  );
}
