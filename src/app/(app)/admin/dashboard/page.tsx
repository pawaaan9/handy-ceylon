import { ClipboardList } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { SectionTitle, WelcomeBanner } from "@/components/app-shell/dashboard-kit";
import { PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { TableScroll } from "@/components/ui/table-scroll";
import { paymentEnvironment } from "@/config/payments.server";
import { DateRangeFilter } from "@/features/admin/components/date-range-filter";
import { CustomerMoney, EarnedMoney } from "@/features/admin/components/finance-ui";
import { BarList, LoadedSection, Metric, MetricGrid } from "@/features/admin/components/metrics";
import { adminLinks } from "@/features/admin/links";
import { getFinanceSummary } from "@/features/admin/server/finance";
import {
  getCaseMetrics,
  getCheckoutMetrics,
  getJobMetrics,
  getPeopleMetrics,
  getQuotationMetrics,
  getRecentActivity,
  getRequestMetrics,
  type RequestCounts,
} from "@/features/admin/server/overview";
import { requireRole } from "@/features/auth/server/dal";
import { bookingModeLabels, bookingModes, bookingStatusLabels, serviceRequestStatuses } from "@/features/bookings/types";
import { EnvironmentNotice } from "@/features/payments/components/payment-ui";
import { attemptStatusLabels } from "@/features/payments/types";
import { requestStatusLabels } from "@/features/requests/types";
import { CaseStatusBadge } from "@/features/support/components/case-ui";
import { countApplicationsByStatus } from "@/features/technicians/server/applications";
import { parseDateRange } from "@/lib/date-range";
import { formatDate, formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Admin dashboard" };

export default function AdminDashboardPage(props: PageProps<"/admin/dashboard">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

/** Two panels show parts of the same counts, so they are counted once. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let result: Promise<T> | undefined;
  return () => (result ??= load());
}

const more = (href: string, label: string) => (
  <Link href={href} className="shrink-0 text-sm font-medium text-primary hover:underline">
    {label}
  </Link>
);

async function Content({ searchParams }: PageProps<"/admin/dashboard">) {
  const user = await requireRole(["admin"], { from: "/admin/dashboard" });
  const range = parseDateRange(await searchParams);
  const waiting = await countApplicationsByStatus(user).then(
    (c) => c.pending + c.under_review,
    () => null,
  );
  const jobMetrics = once(() => getJobMetrics(user, range));
  const dates = range.preset === "custom" ? `from=${range.from}&to=${range.to}` : `range=${range.preset}`;

  return (
    <div className="space-y-8">
      <WelcomeBanner
        tone="navy"
        photo="electricalPanel"
        eyebrow="Administration"
        title="Marketplace overview"
        description={
          waiting === null
            ? "Everything here is counted from the database when you open the page."
            : waiting === 0
              ? "No technician applications are waiting for a decision."
              : `${waiting} technician application${waiting === 1 ? " is" : "s are"} waiting for a decision.`
        }
        actions={
          <Button asChild variant="urgent" size="xl">
            <Link href="/admin/technician-applications">
              <ClipboardList data-icon="inline-start" aria-hidden="true" />
              Review applications
            </Link>
          </Button>
        }
      />
      <DateRangeFilter basePath="/admin/dashboard" range={range} />

      <section className="space-y-4">
        <SectionTitle>People</SectionTitle>
        <LoadedSection name="people" load={() => getPeopleMetrics(user, range)}>
          {(p) => (
            <MetricGrid>
              <Metric label="Customers" value={p.customers} note={`All customer accounts. ${p.newCustomers} joined in these dates.`} href="/admin/customers" />
              <Metric
                label="Approved technicians"
                value={p.approvedTechnicians}
                note={`Approved and not suspended. ${p.newTechnicians} approved in these dates.`}
                href="/admin/technicians"
              />
              <Metric
                label="Applications to decide"
                value={p.waitingApplications}
                note={`${p.applications.pending} new and ${p.applications.under_review} under review now.`}
                href="/admin/technician-applications"
              />
              <Metric
                label="Waiting for applicants"
                value={p.applications.info_requested}
                note="Applications sent back for more information, now."
                href="/admin/technician-applications?status=info_requested"
              />
            </MetricGrid>
          )}
        </LoadedSection>
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <Panel title="Service requests" description="Requests made in these dates, by booking method and where they stand now.">
          <LoadedSection name="requests" load={() => getRequestMetrics(user, range)}>
            {(counts) => <RequestTable counts={counts} />}
          </LoadedSection>
        </Panel>
        <Panel title="Active bookings by stage" description="Every job that isn't completed or cancelled right now, whatever the dates.">
          <LoadedSection name="booking stages" load={jobMetrics}>
            {(jobs) => <BarList caption="Active bookings by stage" rows={jobs.byStatus.map((s) => ({ key: s.status, label: bookingStatusLabels[s.status], value: s.count }))} />}
          </LoadedSection>
        </Panel>
      </section>

      <section className="space-y-4">
        <SectionTitle action={more("/admin/jobs", "All jobs")}>Bookings</SectionTitle>
        <LoadedSection name="bookings" load={jobMetrics}>
          {(jobs) => (
            <MetricGrid>
              <Metric label="Active now" value={jobs.active} note="Not completed or cancelled, whatever the dates." href="/admin/jobs?status=active" />
              <Metric label="Started" value={jobs.started} note="A technician was assigned in these dates." />
              <Metric label="Completed" value={jobs.completed} note="Finished in these dates, whenever they started." href="/admin/jobs?status=completed" />
              <Metric label="Cancelled" value={jobs.cancelled} note="Cancelled in these dates, by anyone." href="/admin/jobs?status=cancelled" />
            </MetricGrid>
          )}
        </LoadedSection>
      </section>

      <section className="space-y-4">
        <SectionTitle>Quotations</SectionTitle>
        <LoadedSection name="quotations" load={() => getQuotationMetrics(user, range)}>
          {(q) => (
            <MetricGrid>
              <Metric label="Sent" value={q.sent} note="In these dates. A revised version counts again." />
              <Metric label="Accepted" value={q.accepted} note="By customers in these dates, whenever they were sent." />
              <Metric label="Rejected" value={q.rejected} note="Turned down by customers in these dates." />
              <Metric
                label="Awaiting a decision"
                value={q.waitingForCustomer}
                note={`With customers now and still valid. ${q.waitingForRevision} more went back to technicians for changes.`}
              />
            </MetricGrid>
          )}
        </LoadedSection>
      </section>

      <section className="space-y-4">
        <SectionTitle action={more(`/admin/finance?${dates}`, "Finance reports")}>Money</SectionTitle>
        <EnvironmentNotice environment={paymentEnvironment()} />
        <LoadedSection name="money" load={() => getFinanceSummary(user, range)}>
          {(summary) => (
            <div className="grid gap-5 lg:grid-cols-2">
              <Panel title="Customer payments" description="Money that moved in these dates. This is not Handy Ceylon's income.">
                <CustomerMoney summary={summary} />
              </Panel>
              <Panel title="Revenue and earnings" description="From jobs settled in these dates. This is not profit.">
                <EarnedMoney summary={summary} />
              </Panel>
            </div>
          )}
        </LoadedSection>
        <Panel title="Online checkouts" description="Checkouts opened in these dates, by where each stands now. Cash isn't included.">
          <LoadedSection name="checkouts" load={() => getCheckoutMetrics(user, range)}>
            {(c) => (
              <div className="space-y-4">
                <BarList caption="Online checkouts by status" rows={c.byStatus.map((s) => ({ key: s.status, label: attemptStatusLabels[s.status], value: s.count }))} />
                <p className="border-t pt-4 text-sm text-muted-foreground">
                  {c.openRefunds === 0 ? "No refunds are waiting for an administrator." : `${c.openRefunds} refund${c.openRefunds === 1 ? "" : "s"} still need${c.openRefunds === 1 ? "s" : ""} an administrator.`}{" "}
                  <Link href="/admin/payments" className="font-medium text-primary hover:underline">
                    Open payments
                  </Link>
                </p>
              </div>
            )}
          </LoadedSection>
        </Panel>
      </section>

      <section className="grid items-start gap-5 lg:grid-cols-2">
        <Panel title="Unresolved support cases" description="Longest waiting first, whatever the dates.">
          <LoadedSection name="support cases" load={() => getCaseMetrics(user)}>
            {(c) =>
              c.unresolved === 0 ? (
                <p className="text-sm text-muted-foreground">No cases are open.</p>
              ) : (
                <div className="space-y-4 text-sm">
                  <ul className="divide-y">
                    {c.oldest.map((k) => (
                      <li key={k.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-2.5 first:pt-0">
                        <div className="min-w-0">
                          <Link href={adminLinks.supportCase(k.id)} className="font-medium break-words text-foreground hover:text-primary hover:underline">
                            {k.topic}
                          </Link>
                          <p className="break-words text-muted-foreground">
                            {k.title} · since {formatDate(k.createdAt)}
                          </p>
                        </div>
                        <CaseStatusBadge status={k.status} />
                      </li>
                    ))}
                  </ul>
                  {more("/admin/support", c.unresolved > c.oldest.length ? `See all ${c.unresolved} unresolved cases` : "Open support cases")}
                </div>
              )
            }
          </LoadedSection>
        </Panel>
        <Panel title="Recent activity" description="The latest events across the marketplace, whatever the dates.">
          <LoadedSection name="recent activity" load={() => getRecentActivity(user)}>
            {(items) =>
              items.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing has happened yet.</p>
              ) : (
                <ol className="divide-y text-sm">
                  {items.map((i) => (
                    <li key={i.key} className="py-2.5 first:pt-0 last:pb-0">
                      <Link href={i.href} className="font-medium break-words text-foreground hover:text-primary hover:underline">
                        {i.what}: {i.detail}
                      </Link>
                      <p className="text-muted-foreground">{formatDateTime(new Date(i.at))}</p>
                    </li>
                  ))}
                </ol>
              )
            }
          </LoadedSection>
        </Panel>
      </section>
    </div>
  );
}

function RequestTable({ counts }: { counts: RequestCounts }) {
  const total = (values: number[]) => values.reduce((a, b) => a + b, 0);
  return (
    <div className="space-y-4">
      <TableScroll label="Service requests by status and booking method">
        <table className="w-full text-sm">
          <caption className="sr-only">Service requests by status and booking method</caption>
          <thead className="border-b text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="py-2 pr-3 text-left font-medium">Status now</th>
              {bookingModes.map((m) => (
                <th key={m} scope="col" className="px-2 py-2 text-right font-medium">{bookingModeLabels[m]}</th>
              ))}
              <th scope="col" className="py-2 pl-2 text-right font-medium">All</th>
            </tr>
          </thead>
          <tbody className="divide-y tabular-nums">
            {serviceRequestStatuses.map((s) => (
              <tr key={s}>
                <th scope="row" className="py-2.5 pr-3 text-left font-normal text-foreground">{requestStatusLabels[s]}</th>
                {bookingModes.map((m) => (
                  <td key={m} className="px-2 py-2.5 text-right">{counts[s][m]}</td>
                ))}
                <td className="py-2.5 pl-2 text-right font-semibold text-foreground">{total(bookingModes.map((m) => counts[s][m]))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t font-semibold text-foreground tabular-nums">
            <tr>
              <th scope="row" className="py-2.5 pr-3 text-left">All</th>
              {bookingModes.map((m) => (
                <td key={m} className="px-2 py-2.5 text-right">{total(serviceRequestStatuses.map((s) => counts[s][m]))}</td>
              ))}
              <td className="py-2.5 pl-2 text-right">{total(serviceRequestStatuses.flatMap((s) => bookingModes.map((m) => counts[s][m])))}</td>
            </tr>
          </tfoot>
        </table>
      </TableScroll>
      <p className="text-xs text-muted-foreground">“Technician assigned” includes jobs that have since been completed. “Expired” means nobody took the request in time.</p>
    </div>
  );
}
