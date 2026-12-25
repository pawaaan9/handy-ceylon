import {
  ArrowRight,
  Bell,
  BriefcaseBusiness,
  CalendarDays,
  CircleCheckBig,
  ClipboardList,
  FileClock,
  Hammer,
  Inbox,
  Settings,
  Star,
  UserRound,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ActionTile, DashboardHero, MoreLink, Pipeline, SectionTitle } from "@/components/app-shell/dashboard-kit";
import { PageSkeleton } from "@/components/app-shell/page-header";
import { VerificationBanner } from "@/components/app-shell/verification-banner";
import { FormAlert } from "@/components/forms/form-alert";
import { CeylonScene } from "@/components/illustrations/ceylon-scene";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/features/auth/server/dal";
import { BookingStatusBadge, bookingStage, formatVisitSlot } from "@/features/bookings/components/booking-display";
import { ModeTile } from "@/features/bookings/components/mode-tile";
import { AvailabilityToggle } from "@/features/bookings/components/technician-request-actions";
import { bookingModeLabels, quotationStatusLabels, type QuotationStatus } from "@/features/bookings/types";
import type { BookingSummaryView } from "@/features/bookings/views";
import { timeSlotLabels, timeSlots } from "@/features/requests/types";
import { weekdayOf } from "@/features/technicians/availability";
import { shortWeekdayLabels, type Weekday } from "@/features/technicians/types";
import {
  CompletionCard,
  EmptyState,
  SectionError,
  VerificationPanel,
} from "@/features/technicians/components/workspace-ui";
import { getWorkspaceOverview, type QuotationActivityView } from "@/features/technicians/server/overview";
import { getTechnicianProfileView, type UpcomingVisitView } from "@/features/technicians/server/workspace";
import { addDays, colomboToday, partOfDay } from "@/lib/dates";
import { formatDateTime, formatLkr } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getT } from "@/i18n/server";
import { useT } from "#i18n";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Technician dashboard") };
}

const greetings = { morning: "Good morning", afternoon: "Good afternoon", evening: "Good evening", night: "Good evening" } as const;
const shortWeekday = (date: string) => shortWeekdayLabels[weekdayOf(date)];

export default function TechnicianDashboardPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TechnicianDashboardPageContent />
    </Suspense>
  );
}

async function TechnicianDashboardPageContent() {
  const t = await getT();
  const user = await requireRole(["technician"], { from: "/technician/dashboard" });
  const [profile, overview] = await Promise.all([
    getTechnicianProfileView(user.uid).catch((error) => {
      console.error("[technician] profile failed to load", error);
      return undefined;
    }),
    getWorkspaceOverview(user.uid),
  ]);

  if (profile === undefined) {
    return <FormAlert tone="error">{t("We couldn't load your dashboard. Refresh the page to try again.")}</FormAlert>;
  }
  if (profile === null) {
    return (
      <FormAlert tone="error" title={t("Technician profile not found")}>
        {t("Your account is set up as a technician but has no profile. Contact Handy Ceylon support.")}
      </FormAlert>
    );
  }

  const active = profile.verificationStatus === "approved";
  const { requests, jobs, upcomingVisits, pendingOffers, quotations, notifications } = overview;
  const openRequests = requests.ok ? requests.data.requests : [];
  const awaitingCount =
    (pendingOffers.ok ? pendingOffers.data.length : 0) +
    (quotations.ok ? quotations.data.awaiting.length : 0) +
    (jobs.ok ? jobs.data.awaitingDecision.filter((j) => j.status === "awaiting_customer_approval").length : 0);

  const time = partOfDay();
  const nextVisit = upcomingVisits.ok ? upcomingVisits.data[0] : undefined;
  const current = jobs.ok ? (jobs.data.activeWork[0] ?? jobs.data.awaitingDecision[0] ?? jobs.data.assigned[0]) : undefined;
  const stage = current ? bookingStage(current) : null;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <DashboardHero
          className="xl:col-span-2"
          tone="navy"
          eyebrow={t("Technician dashboard")}
          title={t("{greeting}, {name}", { greeting: t(greetings[time]), name: user.displayName.split(" ")[0] })}
          description={
            !active
              ? t("Your technician account is suspended. Jobs are paused until Handy Ceylon reinstates it.")
              : stage && current
                ? t("“{title}” is at “{label}”.", { title: current.title, label: t(stage.label) })
                : t("Your account is verified and ready for the next job.")
          }
          art={<CeylonScene scene="work" time={time} progress={stage ? stage.index / (stage.count - 1) : null} />}
          actions={
            current ? (
              <Button asChild variant="urgent" size="lg">
                <Link href={`/technician/jobs/${current.id}`}>
                  {t("Open this job")}
                  <ArrowRight data-icon="inline-end" aria-hidden="true" />
                </Link>
              </Button>
            ) : (
              <Button asChild variant="urgent" size="lg">
                <Link href="/technician/requests">
                  <Inbox data-icon="inline-start" aria-hidden="true" />
                  {t("See job requests")}
                </Link>
              </Button>
            )
          }
          stats={[
            { icon: Star, tone: "sand", label: t("Rating"), value: profile.ratingCount > 0 ? `${profile.ratingAverage.toFixed(1)} (${profile.ratingCount})` : t("None yet"), href: "/technician/reviews" },
            { icon: CircleCheckBig, tone: "leaf", label: t("Completed"), value: profile.completedJobs, href: "/technician/jobs?status=completed" },
            { icon: CalendarDays, tone: "primary", label: t("Visits"), value: upcomingVisits.ok ? upcomingVisits.data.length : "—", href: "/technician/calendar" },
            { icon: Bell, tone: "urgent", label: t("Unread"), value: notifications.ok ? notifications.data.unread : "—", href: "/technician/notifications" },
          ]}
        />

        <section className="flex flex-col rounded-lg border bg-card p-4 sm:p-5">
          <h2 className="text-base font-semibold text-foreground">{t("Urgent jobs")}</h2>
          <div className="mt-3">
            {active ? (
              <AvailabilityToggle availability={profile.availability} />
            ) : (
              <p className="text-sm text-muted-foreground">{t("You're offline while your account is suspended.")}</p>
            )}
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{t("Online means you can take Get Help Now jobs right now.")}</p>
          <div className="mt-auto pt-5">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t("Next visit")}</h3>
            {nextVisit ? (
              <Link
                href={`/technician/jobs/${nextVisit.bookingId}`}
                className="group mt-2 flex items-stretch overflow-hidden rounded-md border transition-colors outline-none hover:border-primary/50 focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <span className="flex w-16 shrink-0 flex-col items-center justify-center bg-primary py-2.5 text-white">
                  <span className="text-xs font-medium">{t(shortWeekday(nextVisit.date))}</span>
                  <span className="text-xl leading-6 font-semibold tabular-nums">{Number(nextVisit.date.slice(8))}</span>
                </span>
                <span className="min-w-0 flex-1 border-l-2 border-dashed px-3 py-2.5">
                  <span className="block truncate font-medium text-foreground">{nextVisit.title}</span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {t(timeSlotLabels[nextVisit.timeSlot])} · {nextVisit.city}
                  </span>
                </span>
              </Link>
            ) : (
              <p className="mt-2 rounded-md border border-dashed px-3 py-3 text-sm text-muted-foreground">
                {upcomingVisits.ok ? t("No visits booked yet.") : t("Your visits couldn't load. Refresh to try again.")}
              </p>
            )}
          </div>
        </section>
      </div>

      {!user.emailVerified ? <VerificationBanner email={user.email} /> : null}
      {!active ? (
        <VerificationPanel status={profile.verificationStatus} approvedAt={profile.approvedAt} suspension={profile.suspension} />
      ) : null}

      <Pipeline
        label={t("Your work, step by step")}
        steps={[
          { icon: Inbox, label: t("Requests for you"), count: requests.ok ? openRequests.length : null, href: "/technician/requests", tone: "urgent" },
          { icon: FileClock, label: t("Waiting on customers"), count: awaitingCount, href: "/technician/jobs" },
          { icon: CalendarDays, label: t("Assigned to you"), count: jobs.ok ? jobs.data.assigned.length : null, href: "/technician/jobs" },
          { icon: Hammer, label: t("Work under way"), count: jobs.ok ? jobs.data.activeWork.length : null, href: "/technician/jobs" },
          { icon: CircleCheckBig, label: t("Completed"), count: profile.completedJobs, href: "/technician/jobs?status=completed", tone: "navy" },
        ]}
      />

      <div className={cn("grid gap-5", profile.completion.percent < 100 && "xl:grid-cols-[1.9fr_1fr]", "grid-cols-1")}>
        <section className="flex min-w-0 flex-col rounded-lg border bg-card p-4 sm:p-5">
          <SectionTitle action={<MoreLink href="/technician/calendar">{t("Calendar")}</MoreLink>}>{t("Your next seven days")}</SectionTitle>
          {upcomingVisits.ok ? (
            <WeekStrip visits={upcomingVisits.data} workingDays={profile.workingDays} daysOff={profile.unavailableDates} />
          ) : (
            <div className="mt-4">
              <SectionError />
            </div>
          )}
        </section>
        {profile.completion.percent < 100 ? <CompletionCard {...profile.completion} /> : null}
      </div>

      <div className="gap-5 space-y-5 lg:columns-2">
        <DashboardSection
          title={t("Incoming requests")}
          href="/technician/requests"
          linkLabel={t("All requests")}
        >
          {!requests.ok ? (
            <SectionError />
          ) : !active ? (
            <EmptyState icon={Inbox} title={t("Requests are paused")}>
              {t("New requests appear again once your account is reinstated.")}
            </EmptyState>
          ) : openRequests.length === 0 ? (
            <EmptyState icon={Inbox} title={t("No open requests right now")}>
              {[t("Requests in your categories and districts appear here."), profile.availability === "offline" ? t("Go online to take urgent jobs too.") : ""].join(" ").trim()}
            </EmptyState>
          ) : (
            <ul className="divide-y">
              {openRequests.slice(0, 4).map((r) => (
                <li key={r.id}>
                  <Link
                    href={r.mode === "urgent" ? "/technician/requests?type=urgent" : `/technician/requests/${r.id}`}
                    className="flex items-start justify-between gap-x-3 gap-y-1.5 rounded-md flex-wrap py-3 hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <ModeTile mode={r.mode} />
                    <span className="min-w-0 flex-1 sm:basis-36 max-sm:local:basis-[70%]">
                      <span className="block truncate font-medium text-foreground">{r.title}</span>
                      <span className="block text-sm text-muted-foreground">
                        {t(r.serviceName)} · {r.city}, {t(r.district)}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded-sm px-2.5 py-0.5 text-xs font-semibold",
                        r.mode === "urgent" ? "bg-urgent-soft text-urgent" : "bg-brand-soft text-primary",
                      )}
                    >
                      {t(bookingModeLabels[r.mode])}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </DashboardSection>

        <DashboardSection title={t("Assigned jobs and upcoming visits")} href="/technician/calendar" linkLabel={t("Calendar")}>
          {!jobs.ok || !upcomingVisits.ok ? (
            <SectionError />
          ) : jobs.data.assigned.length === 0 && upcomingVisits.data.length === 0 ? (
            <EmptyState icon={CalendarDays} title={t("Nothing scheduled")}>
              {t("Booked visits and jobs you've accepted show up here.")}
            </EmptyState>
          ) : (
            <div className="space-y-4">
              {upcomingVisits.data.length > 0 ? (
                <ul className="space-y-2">
                  {upcomingVisits.data.slice(0, 4).map((v) => (
                    <li key={`${v.date}_${v.timeSlot}`}>
                      <Link
                        href={`/technician/jobs/${v.bookingId}`}
                        className="flex items-start gap-3 rounded-md border p-3 hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                      >
                        <CalendarDays className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-foreground">
                            {formatVisitSlot({ date: v.date, timeSlot: v.timeSlot }, t)}
                          </span>
                          <span className="block truncate text-sm text-muted-foreground">
                            {v.title} · {v.city}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
              <JobList
                jobs={jobs.data.assigned.filter((j) => !upcomingVisits.data.some((v) => v.bookingId === j.id))}
              />
            </div>
          )}
        </DashboardSection>

        <DashboardSection title={t("Pending quotations and customer decisions")} href="/technician/jobs" linkLabel={t("My jobs")}>
          {!pendingOffers.ok || !quotations.ok || !jobs.ok ? (
            <SectionError />
          ) : pendingOffers.data.length +
              quotations.data.awaiting.length +
              jobs.data.awaitingDecision.length +
              quotations.data.recentDecisions.length ===
            0 ? (
            <EmptyState icon={FileClock} title={t("Nothing waiting on customers")}>
              {t("Visit offers and quotations you send appear here until the customer decides.")}
            </EmptyState>
          ) : (
            <div className="space-y-5">
              {pendingOffers.data.length > 0 || quotations.data.awaiting.length > 0 ? (
                <div>
                  <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t("Waiting for the customer")}</h3>
                  <ul className="mt-2 divide-y">
                    {pendingOffers.data.map((o) => (
                      <ActivityRow
                        key={`offer-${o.requestId}`}
                        href={`/technician/requests/${o.requestId}`}
                        title={o.title}
                        detail={t.n(o.proposedVisits.length, "Visit offer · {inspectionFee} visit fee · {n} time", "Visit offer · {inspectionFee} visit fee · {n} times", { inspectionFee: formatLkr(o.inspectionFeeLkr) })}
                        badge={t("Offer sent")}
                      />
                    ))}
                    {quotations.data.awaiting.map((q) => (
                      <ActivityRow
                        key={q.id}
                        href={`/technician/requests/${q.requestId}`}
                        title={q.title}
                        detail={t("Online quotation · {total}", { total: formatLkr(q.totalLkr) })}
                        badge={t("Quotation sent")}
                      />
                    ))}
                  </ul>
                </div>
              ) : null}
              {jobs.data.awaitingDecision.length > 0 ? (
                <div>
                  <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t("On jobs")}</h3>
                  <JobList jobs={jobs.data.awaitingDecision} />
                </div>
              ) : null}
              {quotations.data.recentDecisions.length > 0 ? (
                <div>
                  <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t("Recent decisions")}</h3>
                  <ul className="mt-2 divide-y">
                    {quotations.data.recentDecisions.map((q) => (
                      <DecisionRow key={q.id} quotation={q} />
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          )}
        </DashboardSection>

        <DashboardSection title={t("Active work and completed jobs")} href="/technician/jobs" linkLabel={t("My jobs")}>
          {!jobs.ok ? (
            <SectionError />
          ) : jobs.data.activeWork.length === 0 && jobs.data.completed.length === 0 ? (
            <EmptyState icon={BriefcaseBusiness} title={t("No confirmed jobs yet")}>
              {t("Jobs appear here once a customer approves your quotation.")}
            </EmptyState>
          ) : (
            <div className="space-y-5">
              {jobs.data.activeWork.length > 0 ? (
                <div>
                  <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t("Active")}</h3>
                  <JobList jobs={jobs.data.activeWork} />
                </div>
              ) : null}
              {jobs.data.completed.length > 0 ? (
                <div>
                  <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t("Recently completed")}</h3>
                  <JobList jobs={jobs.data.completed.slice(0, 3)} />
                </div>
              ) : null}
            </div>
          )}
        </DashboardSection>
        <DashboardSection
          title={notifications.ok && notifications.data.unread > 0 ? t("Notifications ({unread} unread)", { unread: notifications.data.unread }) : t("Notifications")}
          href="/technician/notifications"
          linkLabel={t("All notifications")}
        >
          {!notifications.ok ? (
            <SectionError />
          ) : notifications.data.latest.length === 0 ? (
            <EmptyState icon={Bell} title={t("No notifications yet")}>
              {t("Customer decisions and account updates appear here.")}
            </EmptyState>
          ) : (
            <ul className="divide-y">
              {notifications.data.latest.map((n) => (
                <li key={n.id} className="py-3">
                  <Link href={n.link ?? "/technician/notifications"} className="group block">
                    <span className="flex items-center gap-2">
                      {!n.read ? <span className="size-2 shrink-0 rounded-[2px] bg-urgent" aria-label={t("Unread")} /> : null}
                      <span className="font-medium text-foreground group-hover:underline">{t.message(n.title)}</span>
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{formatDateTime(new Date(n.createdAt), t.locale)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </DashboardSection>
        <div className="grid break-inside-avoid gap-3">
          <ActionTile href="/technician/profile" icon={UserRound} tone="primary" title={t("Profile and services")} description={t("Bio, services, districts, credentials and documents.")} />
          <ActionTile href="/technician/calendar" icon={CalendarDays} tone="leaf" title={t("Calendar and availability")} description={t("Working days, hours, days off and booked visits.")} />
          <ActionTile href="/technician/settings" icon={Settings} tone="sand" title={t("Account settings")} description={t("Email, sign-in and account status.")} />
        </div>
      </div>
    </div>
  );
}

/** The coming week as seven boxes, each with its morning, afternoon and evening. */
function WeekStrip({ visits, workingDays, daysOff }: { visits: UpcomingVisitView[]; workingDays: Weekday[]; daysOff: string[] }) {
  const t = useT();
  const today = colomboToday();
  return (
    <>
      <ol className="mt-4 grid flex-1 grid-cols-7 gap-1.5 sm:gap-2">
        {Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((date, i) => {
          const off = daysOff.includes(date) || (workingDays.length > 0 && !workingDays.includes(weekdayOf(date)));
          const booked = visits.filter((v) => v.date === date);
          return (
            <li
              key={date}
              className={cn("anim-rise flex flex-col items-center rounded-md border px-1 pt-2.5 pb-2", off ? "bg-muted" : "bg-card", i === 0 && "border-primary ring-1 ring-primary")}
              style={{ animationDelay: `${i * 45}ms` }}
            >
              <span className="text-xs font-medium text-muted-foreground max-[22rem]:text-[0.625rem]">{t(shortWeekday(date))}</span>
              <span className="text-lg font-semibold text-foreground tabular-nums">{Number(date.slice(8))}</span>
              <span className="mt-2 grid w-full max-w-16 flex-1 gap-1" aria-hidden="true">
                {timeSlots.map((slot) => (
                  <span key={slot} className={cn("min-h-2.5 rounded-[3px]", booked.some((v) => v.timeSlot === slot) ? "bg-urgent" : off ? "bg-border" : "bg-brand-soft")} />
                ))}
              </span>
              <span className="mt-2 text-center text-xs leading-4 text-muted-foreground">
                {booked.length > 0 ? (
                  <span className="font-semibold text-urgent">
                    {booked.length}
                    <span className="max-sm:sr-only">{" "}{t.n(booked.length, "visit", "visits")}</span>
                  </span>
                ) : off ? (
                  t("Off")
                ) : (
                  <>
                    <span className="hidden max-sm:local:inline" aria-hidden="true">–</span>
                    <span className="max-sm:local:sr-only">{t("Free#time")}</span>
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <li>{t("Each day: morning, afternoon, evening.")}</li>
        <li className="flex items-center gap-1.5">
          <span className="h-2 w-4 rounded-[2px] bg-urgent" aria-hidden="true" />{" "}{t("Booked")}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-2 w-4 rounded-[2px] border border-primary/30 bg-brand-soft" aria-hidden="true" />{" "}{t("Free#time")}
        </li>
      </ul>
    </>
  );
}

function DashboardSection({
  title,
  href,
  linkLabel,
  children,
}: {
  title: string;
  href: string;
  linkLabel: string;
  children: React.ReactNode;
}) {
  return (
    <section className="break-inside-avoid rounded-lg border bg-card p-4 sm:p-5">
      <SectionTitle action={<MoreLink href={href}>{linkLabel}</MoreLink>}>{title}</SectionTitle>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function JobList({ jobs }: { jobs: BookingSummaryView[] }) {
  const t = useT();
  if (jobs.length === 0) return null;
  return (
    <ul className="divide-y">
      {jobs.map((j) => (
        <li key={j.id}>
          <Link
            href={`/technician/jobs/${j.id}`}
            className="flex items-start justify-between gap-x-3 gap-y-1.5 rounded-md flex-wrap py-3 hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <span className="min-w-0 sm:flex-1 sm:basis-36">
              <span className="block truncate font-medium text-foreground">{j.title}</span>
              <span className="block text-sm text-muted-foreground">
                {j.city}, {t(j.district)}
                {j.agreedTotalLkr !== null ? ` · ${formatLkr(j.agreedTotalLkr)}` : ""}
              </span>
            </span>
            <BookingStatusBadge status={j.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ActivityRow({ href, title, detail, badge }: { href: string; title: string; detail: string; badge: string }) {
  return (
    <li>
      <Link
        href={href}
        className="flex items-start justify-between gap-x-3 gap-y-1.5 rounded-md flex-wrap py-3 hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span className="min-w-0 sm:flex-1 sm:basis-36">
          <span className="block truncate font-medium text-foreground">{title}</span>
          <span className="block text-sm text-muted-foreground">{detail}</span>
        </span>
        <span className="shrink-0 rounded-sm bg-sand px-2.5 py-0.5 text-xs font-semibold text-urgent">{badge}</span>
      </Link>
    </li>
  );
}

const decisionTones: Partial<Record<QuotationStatus, string>> = {
  accepted: "bg-success/10 text-success",
  revision_requested: "bg-urgent-soft text-urgent",
  rejected: "bg-destructive/10 text-destructive",
  not_selected: "bg-muted text-muted-foreground",
  expired: "bg-muted text-muted-foreground",
};

function DecisionRow({ quotation: q }: { quotation: QuotationActivityView }) {
  const t = useT();
  const Icon = q.status === "accepted" ? CircleCheckBig : q.status === "revision_requested" ? Hammer : ClipboardList;
  return (
    <li>
      <Link
        href={q.bookingId ? `/technician/jobs/${q.bookingId}` : `/technician/requests/${q.requestId}`}
        className="flex items-start justify-between gap-x-3 gap-y-1.5 rounded-md flex-wrap py-3 hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span className="flex min-w-0 gap-2 sm:flex-1 sm:basis-40">
          <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block truncate font-medium text-foreground">{q.title}</span>
            <span className="block text-sm text-muted-foreground">
              {formatLkr(q.totalLkr)} · {formatDateTime(new Date(q.at), t.locale)}
            </span>
          </span>
        </span>
        <span className={cn("shrink-0 rounded-sm px-2.5 py-0.5 text-xs font-semibold", decisionTones[q.status] ?? "bg-muted")}>
          {t(quotationStatusLabels[q.status])}
        </span>
      </Link>
    </li>
  );
}
