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
  UserRound,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ActionTile, SectionTitle, StatTile, WelcomeBanner } from "@/components/app-shell/dashboard-kit";
import { PageSkeleton } from "@/components/app-shell/page-header";
import { VerificationBanner } from "@/components/app-shell/verification-banner";
import { FormAlert } from "@/components/forms/form-alert";
import { requireRole } from "@/features/auth/server/dal";
import { BookingStatusBadge, formatVisitSlot } from "@/features/bookings/components/booking-display";
import { AvailabilityToggle } from "@/features/bookings/components/technician-request-actions";
import { bookingModeLabels, quotationStatusLabels, type QuotationStatus } from "@/features/bookings/types";
import type { BookingSummaryView } from "@/features/bookings/views";
import {
  CompletionCard,
  EmptyState,
  SectionError,
  VerificationPanel,
} from "@/features/technicians/components/workspace-ui";
import { getWorkspaceOverview, type QuotationActivityView } from "@/features/technicians/server/overview";
import { getTechnicianProfileView } from "@/features/technicians/server/workspace";
import { formatDateTime, formatLkr } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Technician dashboard" };

export default function TechnicianDashboardPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TechnicianDashboardPageContent />
    </Suspense>
  );
}

async function TechnicianDashboardPageContent() {
  const user = await requireRole(["technician"], { from: "/technician/dashboard" });
  const [profile, overview] = await Promise.all([
    getTechnicianProfileView(user.uid).catch((error) => {
      console.error("[technician] profile failed to load", error);
      return undefined;
    }),
    getWorkspaceOverview(user.uid),
  ]);

  if (profile === undefined) {
    return <FormAlert tone="error">We couldn&apos;t load your dashboard. Refresh the page to try again.</FormAlert>;
  }
  if (profile === null) {
    return (
      <FormAlert tone="error" title="Technician profile not found">
        Your account is set up as a technician but has no profile. Contact Handy Ceylon support.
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

  return (
    <div className="space-y-8">
      <WelcomeBanner
        tone="navy"
        photo="technicianToolBelt"
        eyebrow="Technician dashboard"
        title={`Welcome, ${user.displayName.split(" ")[0]}`}
        description={
          active
            ? "Your technician account is verified. Here's what needs your attention today."
            : "Your technician account is suspended. Jobs are paused until Handy Ceylon reinstates it."
        }
      />
      {!user.emailVerified ? <VerificationBanner email={user.email} /> : null}
      {!active ? (
        <VerificationPanel status={profile.verificationStatus} approvedAt={profile.approvedAt} suspension={profile.suspension} />
      ) : null}

      <div className={cn("grid gap-5", profile.completion.percent < 100 && "lg:grid-cols-[1.3fr_1fr]")}>
        <section className="rounded-2xl border bg-card p-5">
          <h2 className="font-semibold text-foreground">Availability</h2>
          <div className="mt-3">
            {active ? (
              <AvailabilityToggle availability={profile.availability} />
            ) : (
              <p className="text-sm text-muted-foreground">You&apos;re offline while your account is suspended.</p>
            )}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Online means you can take Get Help Now jobs right now. Visit times follow your{" "}
            <Link href="/technician/calendar" className="font-medium text-primary hover:underline">
              working days and hours
            </Link>
            .
          </p>
        </section>
        {profile.completion.percent < 100 ? <CompletionCard {...profile.completion} /> : null}
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatTile label="Open requests for you" value={requests.ok ? openRequests.length : "—"} tone="urgent" />
        <StatTile label="Upcoming visits" value={upcomingVisits.ok ? upcomingVisits.data.length : "—"} tone="primary" />
        <StatTile label="Waiting on customers" value={awaitingCount} tone="sand" />
        <StatTile label="Active work" value={jobs.ok ? jobs.data.activeWork.length : "—"} tone="leaf" />
        <StatTile label="Completed jobs" value={profile.completedJobs} tone="navy" />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <DashboardSection
          title="Incoming requests"
          href="/technician/requests"
          linkLabel="All requests"
        >
          {!requests.ok ? (
            <SectionError />
          ) : !active ? (
            <EmptyState icon={Inbox} title="Requests are paused">
              New requests appear again once your account is reinstated.
            </EmptyState>
          ) : openRequests.length === 0 ? (
            <EmptyState icon={Inbox} title="No open requests right now">
              Requests in your categories and districts appear here.{" "}
              {profile.availability === "offline" ? "Go online to take urgent jobs too." : null}
            </EmptyState>
          ) : (
            <ul className="divide-y">
              {openRequests.slice(0, 4).map((r) => (
                <li key={r.id}>
                  <Link
                    href={r.mode === "urgent" ? "/technician/requests?type=urgent" : `/technician/requests/${r.id}`}
                    className="flex items-start justify-between gap-3 rounded-md py-3 hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-foreground">{r.title}</span>
                      <span className="block text-sm text-muted-foreground">
                        {r.serviceName} · {r.city}, {r.district}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                        r.mode === "urgent" ? "bg-urgent-soft text-urgent" : "bg-brand-soft text-primary",
                      )}
                    >
                      {bookingModeLabels[r.mode]}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </DashboardSection>

        <DashboardSection title="Assigned jobs and upcoming visits" href="/technician/calendar" linkLabel="Calendar">
          {!jobs.ok || !upcomingVisits.ok ? (
            <SectionError />
          ) : jobs.data.assigned.length === 0 && upcomingVisits.data.length === 0 ? (
            <EmptyState icon={CalendarDays} title="Nothing scheduled">
              Booked visits and jobs you&apos;ve accepted show up here.
            </EmptyState>
          ) : (
            <div className="space-y-4">
              {upcomingVisits.data.length > 0 ? (
                <ul className="space-y-2">
                  {upcomingVisits.data.slice(0, 4).map((v) => (
                    <li key={`${v.date}_${v.timeSlot}`}>
                      <Link
                        href={`/technician/jobs/${v.bookingId}`}
                        className="flex items-start gap-3 rounded-lg border p-3 hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                      >
                        <CalendarDays className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-foreground">
                            {formatVisitSlot({ date: v.date, timeSlot: v.timeSlot })}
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

        <DashboardSection title="Pending quotations and customer decisions" href="/technician/jobs" linkLabel="My jobs">
          {!pendingOffers.ok || !quotations.ok || !jobs.ok ? (
            <SectionError />
          ) : pendingOffers.data.length +
              quotations.data.awaiting.length +
              jobs.data.awaitingDecision.length +
              quotations.data.recentDecisions.length ===
            0 ? (
            <EmptyState icon={FileClock} title="Nothing waiting on customers">
              Visit offers and quotations you send appear here until the customer decides.
            </EmptyState>
          ) : (
            <div className="space-y-5">
              {pendingOffers.data.length > 0 || quotations.data.awaiting.length > 0 ? (
                <div>
                  <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Waiting for the customer</h3>
                  <ul className="mt-2 divide-y">
                    {pendingOffers.data.map((o) => (
                      <ActivityRow
                        key={`offer-${o.requestId}`}
                        href={`/technician/requests/${o.requestId}`}
                        title={o.title}
                        detail={`Visit offer · ${formatLkr(o.inspectionFeeLkr)} visit fee · ${o.proposedVisits.length} time${o.proposedVisits.length === 1 ? "" : "s"}`}
                        badge="Offer sent"
                      />
                    ))}
                    {quotations.data.awaiting.map((q) => (
                      <ActivityRow
                        key={q.id}
                        href={`/technician/requests/${q.requestId}`}
                        title={q.title}
                        detail={`Online quotation · ${formatLkr(q.totalLkr)}`}
                        badge="Quotation sent"
                      />
                    ))}
                  </ul>
                </div>
              ) : null}
              {jobs.data.awaitingDecision.length > 0 ? (
                <div>
                  <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">On jobs</h3>
                  <JobList jobs={jobs.data.awaitingDecision} />
                </div>
              ) : null}
              {quotations.data.recentDecisions.length > 0 ? (
                <div>
                  <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Recent decisions</h3>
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

        <DashboardSection title="Active work and completed jobs" href="/technician/jobs" linkLabel="My jobs">
          {!jobs.ok ? (
            <SectionError />
          ) : jobs.data.activeWork.length === 0 && jobs.data.completed.length === 0 ? (
            <EmptyState icon={BriefcaseBusiness} title="No confirmed jobs yet">
              Jobs appear here once a customer approves your quotation.
            </EmptyState>
          ) : (
            <div className="space-y-5">
              {jobs.data.activeWork.length > 0 ? (
                <div>
                  <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Active</h3>
                  <JobList jobs={jobs.data.activeWork} />
                </div>
              ) : null}
              {jobs.data.completed.length > 0 ? (
                <div>
                  <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Recently completed</h3>
                  <JobList jobs={jobs.data.completed.slice(0, 3)} />
                </div>
              ) : null}
            </div>
          )}
        </DashboardSection>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <DashboardSection
          title={notifications.ok && notifications.data.unread > 0 ? `Notifications (${notifications.data.unread} unread)` : "Notifications"}
          href="/technician/notifications"
          linkLabel="All notifications"
        >
          {!notifications.ok ? (
            <SectionError />
          ) : notifications.data.latest.length === 0 ? (
            <EmptyState icon={Bell} title="No notifications yet">
              Customer decisions and account updates appear here.
            </EmptyState>
          ) : (
            <ul className="divide-y">
              {notifications.data.latest.map((n) => (
                <li key={n.id} className="py-3">
                  <Link href={n.link ?? "/technician/notifications"} className="group block">
                    <span className="flex items-center gap-2">
                      {!n.read ? <span className="size-2 shrink-0 rounded-full bg-urgent" aria-label="Unread" /> : null}
                      <span className="font-medium text-foreground group-hover:underline">{n.title}</span>
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{formatDateTime(new Date(n.createdAt))}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </DashboardSection>
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
          <ActionTile href="/technician/profile" icon={UserRound} tone="primary" title="Profile and services" description="Bio, services, districts, credentials and documents." />
          <ActionTile href="/technician/calendar" icon={CalendarDays} tone="leaf" title="Calendar and availability" description="Working days, hours, days off and booked visits." />
          <ActionTile href="/technician/settings" icon={Settings} tone="sand" title="Account settings" description="Email, sign-in and account status." />
        </div>
      </div>
    </div>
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
    <section className="rounded-2xl border bg-card p-5 sm:p-6">
      <SectionTitle
        action={
          <Link href={href} className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline">
            {linkLabel}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        }
      >
        {title}
      </SectionTitle>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function JobList({ jobs }: { jobs: BookingSummaryView[] }) {
  if (jobs.length === 0) return null;
  return (
    <ul className="divide-y">
      {jobs.map((j) => (
        <li key={j.id}>
          <Link
            href={`/technician/jobs/${j.id}`}
            className="flex items-start justify-between gap-3 rounded-md py-3 hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <span className="min-w-0">
              <span className="block truncate font-medium text-foreground">{j.title}</span>
              <span className="block text-sm text-muted-foreground">
                {j.city}, {j.district}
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
        className="flex items-start justify-between gap-3 rounded-md py-3 hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span className="min-w-0">
          <span className="block truncate font-medium text-foreground">{title}</span>
          <span className="block text-sm text-muted-foreground">{detail}</span>
        </span>
        <span className="shrink-0 rounded-full bg-sand px-2.5 py-0.5 text-xs font-semibold text-urgent">{badge}</span>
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
  const Icon = q.status === "accepted" ? CircleCheckBig : q.status === "revision_requested" ? Hammer : ClipboardList;
  return (
    <li>
      <Link
        href={q.bookingId ? `/technician/jobs/${q.bookingId}` : `/technician/requests/${q.requestId}`}
        className="flex items-start justify-between gap-3 rounded-md py-3 hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span className="flex min-w-0 gap-2">
          <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block truncate font-medium text-foreground">{q.title}</span>
            <span className="block text-sm text-muted-foreground">
              {formatLkr(q.totalLkr)} · {formatDateTime(new Date(q.at))}
            </span>
          </span>
        </span>
        <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold", decisionTones[q.status] ?? "bg-muted")}>
          {quotationStatusLabels[q.status]}
        </span>
      </Link>
    </li>
  );
}
