import {
  Ban,
  CircleCheckBig,
  ClipboardCheck,
  ClipboardList,
  Flag,
  Hammer,
  HardHat,
  Hourglass,
  LifeBuoy,
  Send,
  Star,
  ThumbsDown,
  ThumbsUp,
  Undo2,
  UserCheck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DashboardHero, IconTile, MoreLink, SectionTitle, type TileTone } from "@/components/app-shell/dashboard-kit";
import { PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { TrendChart } from "@/components/app-shell/trend-chart";
import { CeylonScene } from "@/components/illustrations/ceylon-scene";
import { Button } from "@/components/ui/button";
import { TableScroll } from "@/components/ui/table-scroll";
import { paymentEnvironment } from "@/config/payments.server";
import { DateRangeFilter } from "@/features/admin/components/date-range-filter";
import { CustomerMoney, EarnedMoney } from "@/features/admin/components/finance-ui";
import { BarList, LoadedSection, Metric, MetricGrid } from "@/features/admin/components/metrics";
import { adminLinks } from "@/features/admin/links";
import { getFinanceSummary } from "@/features/admin/server/finance";
import {
  getActivityTrend,
  getAttention,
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
import { parseDateRange } from "@/lib/date-range";
import { partOfDay } from "@/lib/dates";
import { formatDate, formatDateTime } from "@/lib/format";
import { getT } from "@/i18n/server";
import { useT } from "#i18n";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Admin dashboard") };
}

export default function AdminDashboardPage(props: PageProps<"/[lang]/admin/dashboard">) {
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

const more = (href: string, label: string) => <MoreLink href={href}>{label}</MoreLink>;

const trendSeries = [
  { key: "requests", label: "Requests made", fill: "bg-chart-1" },
  { key: "completed", label: "Jobs finished", fill: "bg-chart-2" },
] as const;

/** Each kind of event in the list of recent activity. */
const activityIcons: Record<string, { icon: LucideIcon; tone: TileTone }> = {
  "New customer": { icon: Users, tone: "primary" },
  "Technician application": { icon: ClipboardCheck, tone: "sand" },
  "New request": { icon: ClipboardList, tone: "primary" },
  "Technician assigned": { icon: UserCheck, tone: "sand" },
  "Job completed": { icon: CircleCheckBig, tone: "leaf" },
  "Support case opened": { icon: LifeBuoy, tone: "urgent" },
};
const moneyIcon = { icon: Wallet, tone: "navy" } as const;

async function Content({ searchParams }: PageProps<"/[lang]/admin/dashboard">) {
  const t = await getT();
  const user = await requireRole(["admin"], { from: "/admin/dashboard" });
  const range = parseDateRange(await searchParams);
  const jobMetrics = once(() => getJobMetrics(user, range));
  const dates = range.preset === "custom" ? `from=${range.from}&to=${range.to}` : `range=${range.preset}`;

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <DashboardHero
          className="xl:col-span-2"
          tone="navy"
          eyebrow={t("Administration")}
          title={t("Marketplace overview")}
          description={t("Everything here is counted from the database when you open the page.")}
          art={<CeylonScene scene="city" time={partOfDay()} />}
          actions={
            <Button asChild variant="urgent" size="lg">
              <Link href="/admin/technician-applications">
                <ClipboardList data-icon="inline-start" aria-hidden="true" />
                {t("Review applications")}
              </Link>
            </Button>
          }
          toolbar={<DateRangeFilter basePath="/admin/dashboard" range={range} />}
        />
        <Panel title={t("Needs you")} description={t("Waiting for an administrator right now.")}>
          <LoadedSection name="what needs you" load={() => getAttention(user)}>
            {(a) => <AttentionList counts={a} />}
          </LoadedSection>
        </Panel>
      </div>

      <Panel title={t("Activity")} description={t("Requests made and jobs finished in these dates.")}>
        <LoadedSection name="activity" load={() => getActivityTrend(user, range, t.locale)}>
          {(points) => <TrendChart label={t("Requests made and jobs finished over time")} series={trendSeries} points={points} />}
        </LoadedSection>
      </Panel>

      <section className="space-y-3">
        <SectionTitle>{t("People")}</SectionTitle>
        <LoadedSection name="people" load={() => getPeopleMetrics(user, range)}>
          {(p) => (
            <MetricGrid>
              <Metric icon={Users} label={t("Customers")} value={p.customers} note={t("All customer accounts. {newCustomers} joined in these dates.", { newCustomers: p.newCustomers })} href="/admin/customers" />
              <Metric
                icon={HardHat}
                tone="leaf"
                label={t("Approved technicians")}
                value={p.approvedTechnicians}
                note={t("Approved and not suspended. {newTechnicians} approved in these dates.", { newTechnicians: p.newTechnicians })}
                href="/admin/technicians"
              />
              <Metric
                icon={ClipboardCheck}
                tone="urgent"
                label={t("Applications to decide")}
                value={p.waitingApplications}
                note={t("{pending} new and {under_review} under review now.", { pending: p.applications.pending, under_review: p.applications.under_review })}
                href="/admin/technician-applications"
              />
              <Metric
                icon={Hourglass}
                tone="sand"
                label={t("Waiting for applicants")}
                value={p.applications.info_requested}
                note={t("Applications sent back for more information, now.")}
                href="/admin/technician-applications?status=info_requested"
              />
            </MetricGrid>
          )}
        </LoadedSection>
      </section>

      <section className="grid grid-cols-1 gap-5 min-[70rem]:grid-cols-2">
        <Panel title={t("Service requests")} description={t("Requests made in these dates, by booking method and where they stand now.")}>
          <LoadedSection name="requests" load={() => getRequestMetrics(user, range)}>
            {(counts) => <RequestTable counts={counts} />}
          </LoadedSection>
        </Panel>
        <Panel title={t("Active bookings by stage")} description={t("Every job that isn't completed or cancelled right now, whatever the dates.")}>
          <LoadedSection name="booking stages" load={jobMetrics}>
            {(jobs) => <BarList caption={t("Active bookings by stage")} rows={jobs.byStatus.map((s) => ({ key: s.status, label: t(bookingStatusLabels[s.status]), value: s.count }))} />}
          </LoadedSection>
        </Panel>
      </section>

      <section className="space-y-3">
        <SectionTitle action={more("/admin/jobs", t("All jobs"))}>{t("Bookings")}</SectionTitle>
        <LoadedSection name="bookings" load={jobMetrics}>
          {(jobs) => (
            <MetricGrid>
              <Metric icon={Hammer} label={t("Active now")} value={jobs.active} note={t("Not completed or cancelled, whatever the dates.")} href="/admin/jobs?status=active" />
              <Metric icon={UserCheck} tone="sand" label={t("Started")} value={jobs.started} note={t("A technician was assigned in these dates.")} />
              <Metric icon={CircleCheckBig} tone="leaf" label={t("Completed")} value={jobs.completed} note={t("Finished in these dates, whenever they started.")} href="/admin/jobs?status=completed" />
              <Metric icon={Ban} tone="urgent" label={t("Cancelled")} value={jobs.cancelled} note={t("Cancelled in these dates, by anyone.")} href="/admin/jobs?status=cancelled" />
            </MetricGrid>
          )}
        </LoadedSection>
      </section>

      <section className="space-y-3">
        <SectionTitle>{t("Quotations")}</SectionTitle>
        <LoadedSection name="quotations" load={() => getQuotationMetrics(user, range)}>
          {(q) => (
            <MetricGrid>
              <Metric icon={Send} label={t("Sent")} value={q.sent} note={t("In these dates. A revised version counts again.")} />
              <Metric icon={ThumbsUp} tone="leaf" label={t("Accepted")} value={q.accepted} note={t("By customers in these dates, whenever they were sent.")} />
              <Metric icon={ThumbsDown} tone="urgent" label={t("Rejected")} value={q.rejected} note={t("Turned down by customers in these dates.")} />
              <Metric
                icon={Hourglass}
                tone="sand"
                label={t("Awaiting a decision")}
                value={q.waitingForCustomer}
                note={t("With customers now and still valid. {waitingForRevision} more went back to technicians for changes.", { waitingForRevision: q.waitingForRevision })}
              />
            </MetricGrid>
          )}
        </LoadedSection>
      </section>

      <section className="space-y-3">
        <SectionTitle action={more(`/admin/finance?${dates}`, t("Finance reports"))}>{t("Money")}</SectionTitle>
        <EnvironmentNotice environment={paymentEnvironment()} />
        <LoadedSection name="money" load={() => getFinanceSummary(user, range)}>
          {(summary) => (
            <div className="grid gap-5 lg:grid-cols-2">
              <Panel title={t("Customer payments")} description={t("Money that moved in these dates. This is not Handy Ceylon's income.")}>
                <CustomerMoney summary={summary} />
              </Panel>
              <Panel title={t("Revenue and earnings")} description={t("From jobs settled in these dates. This is not profit.")}>
                <EarnedMoney summary={summary} />
              </Panel>
            </div>
          )}
        </LoadedSection>
      </section>

      <section className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <div className="grid grid-cols-1 gap-5">
          <Panel title={t("Unresolved support cases")} description={t("Longest waiting first, whatever the dates.")}>
            <LoadedSection name="support cases" load={() => getCaseMetrics(user)}>
              {(c) =>
                c.unresolved === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("No cases are open.")}</p>
                ) : (
                  <div className="space-y-4 text-sm">
                    <ul className="divide-y">
                      {c.oldest.map((k) => (
                        <li key={k.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-2.5 first:pt-0">
                          <div className="min-w-0">
                            <Link href={adminLinks.supportCase(k.id)} className="font-medium break-words text-foreground hover:text-primary hover:underline">
                              {t(k.topic)}
                            </Link>
                            <p className="break-words text-muted-foreground">
                              {t("{title} · since {createdAt}", { title: k.title, createdAt: formatDate(k.createdAt, t.locale) })}
                            </p>
                          </div>
                          <CaseStatusBadge status={k.status} />
                        </li>
                      ))}
                    </ul>
                    {more("/admin/support", c.unresolved > c.oldest.length ? t("See all {unresolved} unresolved cases", { unresolved: c.unresolved }) : t("Open support cases"))}
                  </div>
                )
              }
            </LoadedSection>
          </Panel>
          <Panel title={t("Online checkouts")} description={t("Checkouts opened in these dates, by where each stands now. Cash isn't included.")}>
            <LoadedSection name="checkouts" load={() => getCheckoutMetrics(user, range)}>
              {(c) => (
                <div className="space-y-4">
                  <BarList caption={t("Online checkouts by status")} rows={c.byStatus.map((s) => ({ key: s.status, label: attemptStatusLabels[s.status], value: s.count }))} />
                  <p className="border-t pt-4 text-sm text-muted-foreground">
                    {c.openRefunds === 0 ? t("No refunds are waiting for an administrator.") : t.n(c.openRefunds, "{n} refund still needs an administrator.", "{n} refunds still need an administrator.")}{" "}
                    <Link href="/admin/payments" className="font-medium text-primary hover:underline">
                      {t("Open payments")}
                    </Link>
                  </p>
                </div>
              )}
            </LoadedSection>
          </Panel>
        </div>
        <Panel title={t("Recent activity")} description={t("The latest events across the marketplace, whatever the dates.")}>
          <LoadedSection name="recent activity" load={() => getRecentActivity(user, 8)}>
            {(items) =>
              items.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("Nothing has happened yet.")}</p>
              ) : (
                <ol className="text-sm">
                  {items.map((i) => (
                    <li key={i.key} className="group relative flex gap-3 pb-4 last:pb-0">
                      {/* the line that joins one event to the next */}
                      <span className="absolute top-9 bottom-0 left-[17px] w-0.5 bg-border group-last:hidden" aria-hidden="true" />
                      <IconTile {...(activityIcons[i.what] ?? moneyIcon)} />
                      <div className="min-w-0">
                        <Link href={i.href} className="font-medium break-words text-foreground hover:text-primary hover:underline">
                          {t(i.what)}: {i.detail}
                        </Link>
                        <p className="text-muted-foreground">{formatDateTime(new Date(i.at), t.locale)}</p>
                      </div>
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

const attention: { key: keyof Awaited<ReturnType<typeof getAttention>>; label: string; href: string; icon: LucideIcon }[] = [
  { key: "applications", label: "Technician applications", href: "/admin/technician-applications", icon: ClipboardCheck },
  { key: "cases", label: "Support cases", href: "/admin/support", icon: LifeBuoy },
  { key: "refunds", label: "Refunds to handle", href: "/admin/payments", icon: Undo2 },
  { key: "reports", label: "Reported messages", href: "/admin/reports", icon: Flag },
  { key: "reviews", label: "Reported reviews", href: "/admin/reviews", icon: Star },
];

function AttentionList({ counts }: { counts: Awaited<ReturnType<typeof getAttention>> }) {
  const t = useT();
  return (
    <ul className="space-y-2 text-sm">
      {attention.map((a) => {
        const n = counts[a.key];
        return (
          <li key={a.key}>
            <Link
              href={a.href}
              className="flex items-center gap-3 rounded-md border p-2 pr-3 transition-colors outline-none hover:border-primary/50 hover:bg-brand-soft/50 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <IconTile icon={a.icon} tone={n > 0 ? "urgent" : "leaf"} />
              <span className="min-w-0 flex-1 font-medium text-foreground">{t(a.label)}</span>
              {n > 0 ? (
                <span className="flex h-6 min-w-6 items-center justify-center rounded-sm bg-urgent px-1.5 text-xs font-semibold text-white tabular-nums">{n}</span>
              ) : (
                <span className="text-xs font-medium text-success">{t("All done")}</span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function RequestTable({ counts }: { counts: RequestCounts }) {
  const t = useT();
  const total = (values: number[]) => values.reduce((a, b) => a + b, 0);
  return (
    <div className="space-y-4">
      <TableScroll label={t("Service requests by status and booking method")}>
        <table className="w-full text-sm">
          <caption className="sr-only">{t("Service requests by status and booking method")}</caption>
          <thead className="border-b text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="py-2 pr-3 text-left font-medium">{t("Status now")}</th>
              {bookingModes.map((m) => (
                <th key={m} scope="col" className="px-2 py-2 text-right font-medium">{t(bookingModeLabels[m])}</th>
              ))}
              <th scope="col" className="py-2 pl-2 text-right font-medium">{t("All")}</th>
            </tr>
          </thead>
          <tbody className="divide-y tabular-nums">
            {serviceRequestStatuses.map((s) => (
              <tr key={s}>
                <th scope="row" className="py-2.5 pr-3 text-left font-normal text-foreground">{t(requestStatusLabels[s])}</th>
                {bookingModes.map((m) => (
                  <td key={m} className="px-2 py-2.5 text-right">{counts[s][m]}</td>
                ))}
                <td className="py-2.5 pl-2 text-right font-semibold text-foreground">{total(bookingModes.map((m) => counts[s][m]))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t font-semibold text-foreground tabular-nums">
            <tr>
              <th scope="row" className="py-2.5 pr-3 text-left">{t("All")}</th>
              {bookingModes.map((m) => (
                <td key={m} className="px-2 py-2.5 text-right">{total(serviceRequestStatuses.map((s) => counts[s][m]))}</td>
              ))}
              <td className="py-2.5 pl-2 text-right">{total(serviceRequestStatuses.flatMap((s) => bookingModes.map((m) => counts[s][m])))}</td>
            </tr>
          </tfoot>
        </table>
      </TableScroll>
      <p className="text-xs text-muted-foreground">{t("“Technician assigned” includes jobs that have since been completed. “Expired” means nobody took the request in time.")}</p>
    </div>
  );
}
