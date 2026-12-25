import { Bell, BriefcaseBusiness, CalendarClock, CircleCheckBig, FileText, Hammer, HardHat, Hourglass, MapPin, Search, UserRound, Zap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ActionTile, DashboardHero, IconTile, Meter, MoreLink, SectionTitle } from "@/components/app-shell/dashboard-kit";
import { PageSkeleton } from "@/components/app-shell/page-header";
import { EmptyState } from "@/components/app-shell/states";
import { VerificationBanner } from "@/components/app-shell/verification-banner";
import { CeylonScene } from "@/components/illustrations/ceylon-scene";
import { Button } from "@/components/ui/button";
import { routes } from "@/config/site";
import { addressLines } from "@/features/addresses/format";
import { getDefaultAddress } from "@/features/addresses/server/repository";
import { technicianRoutes } from "@/features/auth/redirects";
import { getApplicationStatus, requireRole } from "@/features/auth/server/dal";
import { BookingStatusBadge, bookingStage } from "@/features/bookings/components/booking-display";
import { CurrentJob } from "@/features/bookings/components/current-job";
import { ModeTile } from "@/features/bookings/components/mode-tile";
import { listBookingsPage } from "@/features/bookings/server/repository";
import { finishedBookingStatuses } from "@/features/bookings/types";
import { CategoryMedia } from "@/features/catalogue/components/category-media";
import { getCatalogue } from "@/features/catalogue/server/queries";
import { countUnreadNotifications } from "@/features/notifications/server/notify";
import { RequestStatusBadge } from "@/features/requests/components/request-status-badge";
import { listCustomerRequests } from "@/features/requests/server/repository";
import { requestLifetimeHours, requestTypeLabel } from "@/features/requests/types";
import type { RequestSummaryView } from "@/features/requests/views";
import { applicationStatusLabels } from "@/features/technicians/types";
import { partOfDay } from "@/lib/dates";
import { formatDate } from "@/lib/format";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Dashboard") };
}

export default function CustomerDashboardPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CustomerDashboardPageContent />
    </Suspense>
  );
}

const greetings = { morning: "Good morning", afternoon: "Good afternoon", evening: "Good evening", night: "Good evening" } as const;
/** The figures cover this many of the newest requests; past it they say "or more". */
const COUNTED = 50;

/** Still open to technicians. One nobody took is only marked expired when it is next opened. */
const isWaiting = (r: RequestSummaryView, now = Date.now()) =>
  r.status === "open" && now - Date.parse(r.createdAt) < requestLifetimeHours[r.mode] * 3_600_000;

async function CustomerDashboardPageContent() {
  const t = await getT();
  const user = await requireRole(["customer"], { from: "/customer/dashboard" });
  const [defaultAddress, applicationStatus, requests, active, unread, catalogue] = await Promise.all([
    getDefaultAddress(user.uid),
    getApplicationStatus(user.uid),
    listCustomerRequests(user.uid, COUNTED).catch(() => null),
    listBookingsPage({ role: "customer", uid: user.uid }, "active", { after: null, trail: [] }, 1).catch(() => null),
    countUnreadNotifications(user.uid).catch(() => null),
    getCatalogue(),
  ]);
  const firstName = user.displayName.split(" ")[0] || "there";
  const time = partOfDay();
  const checklist = [Boolean(user.photoURL), Boolean(defaultAddress), Boolean(user.email && user.emailVerified)];
  const recent = requests?.slice(0, 6) ?? [];
  const counted = (keep: (r: RequestSummaryView) => boolean) =>
    requests === null ? "—" : `${requests.filter(keep).length}${requests.length === COUNTED ? "+" : ""}`;
  const inProgress = requests?.filter((r) => r.bookingStatus && !finishedBookingStatuses.includes(r.bookingStatus)).length ?? 0;
  const job = active?.items[0];
  const stage = job ? bookingStage(job) : null;
  const categories = catalogue.status === "ok" ? catalogue.catalogue.categories.slice(0, 8) : [];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <DashboardHero
          className="xl:col-span-2"
          eyebrow={t("Customer dashboard")}
          title={t("{greeting}, {name}", { greeting: t(greetings[time]), name: firstName })}
          description={stage ? t("Your job has reached “{label}”.", { label: t(stage.label) }) : t("What can we fix for you today?")}
          art={<CeylonScene scene="home" time={time} progress={stage ? stage.index / (stage.count - 1) : null} />}
          actions={
            <>
              <Button asChild variant="urgent" size="lg">
                <Link href={routes.getHelpNow}>
                  <Zap data-icon="inline-start" aria-hidden="true" />
                  {t("Get Help Now")}
                </Link>
              </Button>
              <Button asChild size="lg" className="bg-white text-primary hover:bg-white/90">
                <Link href={routes.getAQuote}>
                  <FileText data-icon="inline-start" aria-hidden="true" />
                  {t("Get a Quote")}
                </Link>
              </Button>
            </>
          }
          stats={[
            { icon: Hourglass, tone: "sand", label: t("Waiting"), value: counted((r) => isWaiting(r)), href: routes.customerRequests },
            { icon: Hammer, tone: "urgent", label: t("In progress"), value: counted((r) => r.bookingStatus !== null && !finishedBookingStatuses.includes(r.bookingStatus)), href: "/customer/bookings?status=active" },
            { icon: CircleCheckBig, tone: "leaf", label: t("Completed"), value: counted((r) => r.bookingStatus === "completed"), href: "/customer/bookings?status=completed" },
            { icon: Bell, tone: "primary", label: t("Unread"), value: unread ?? "—", href: "/customer/notifications" },
          ]}
        />
        <CurrentJob job={job} others={Math.max(0, inProgress - 1)} />
      </div>

      {!user.emailVerified ? <VerificationBanner email={user.email} /> : null}

      {categories.length > 0 ? (
        <section className="rounded-lg border bg-card p-4 sm:p-5">
          <SectionTitle action={<MoreLink href={routes.services}>{t("All services")}</MoreLink>}>{t("What needs fixing?")}</SectionTitle>
          <ul className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">
            {categories.map((c, i) => (
              <li key={c.id} className="anim-rise" style={{ animationDelay: `${i * 40}ms` }}>
                <Link
                  href={`${routes.services}/${c.id}`}
                  className="group flex h-full items-center gap-3 rounded-md border p-3 text-sm font-semibold text-foreground transition-colors outline-none hover:border-primary/50 hover:bg-brand-soft/60 focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:flex-col max-sm:items-start"
                >
                  <CategoryMedia category={c} index={i} className="transition-transform duration-300 ease-spring group-hover:-rotate-6" />
                  <span className="min-w-0 break-words">{t(c.name)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.5fr_1fr]">
        <section className="flex min-w-0 flex-col rounded-lg border bg-card p-4 sm:p-5">
          <SectionTitle action={recent.length > 0 ? <MoreLink href={routes.customerRequests}>{t("View all")}</MoreLink> : undefined}>{t("Your requests")}</SectionTitle>
          {recent.length > 0 ? (
            <ul className="mt-3 divide-y">
              {recent.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`${routes.customerRequests}/${r.id}`}
                    className="flex items-center gap-x-3 gap-y-1.5 rounded-md flex-wrap py-3 outline-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <ModeTile mode={r.mode} />
                    <span className="min-w-0 flex-1 basis-36 max-sm:basis-[70%]">
                      <span className="block truncate font-medium text-foreground">{r.title}</span>
                      <span className="block text-sm text-muted-foreground">
                        {requestTypeLabel(r.mode, t)} · {formatDate(r.createdAt, t.locale)}
                      </span>
                    </span>
                    {r.bookingStatus ? <BookingStatusBadge status={r.bookingStatus} /> : <RequestStatusBadge status={r.status} />}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={CalendarClock} title={t("No requests yet")} className="mt-4 flex-1 justify-center">
              {t("Use Get Help Now or Get a Quote to describe a job. Your requests will appear here.")}
            </EmptyState>
          )}
        </section>

        <div className="grid content-start gap-3">
          <ActionTile href="/customer/technicians" icon={Search} tone="leaf" title={t("Find technicians")} description={t("Compare verified people by service, area and reviews.")} />
          <ActionTile
            href="/customer/addresses"
            icon={MapPin}
            tone="urgent"
            title={t("Saved addresses")}
            description={defaultAddress ? `${t(defaultAddress.label)} · ${addressLines(defaultAddress, t)[1]}` : t("Add where technicians should come.")}
          />
          <ActionTile href="/customer/profile" icon={UserRound} tone="primary" title={t("Your profile")} description={t("A photo, an address and a confirmed email.")}>
            <span className="mt-3 block">
              <Meter value={checklist.filter(Boolean).length} max={checklist.length} label={t("Profile completeness")} />
            </span>
          </ActionTile>
          <section className="flex items-start gap-3 rounded-lg bg-navy p-4 text-navy-foreground">
            <IconTile icon={applicationStatus ? BriefcaseBusiness : HardHat} tone="urgent" className="size-10" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold">{t("Work as a technician")}</h2>
              <p className="mt-0.5 text-sm text-white/75">
                {applicationStatus
                  ? t("Your application: {applicationStatus}.", { applicationStatus: t(applicationStatusLabels[applicationStatus]) })
                  : t("Receive job requests from customers in the districts you choose.")}
              </p>
              <Button asChild variant="outline" size="sm" className="mt-3 border-white/25 bg-transparent text-white hover:bg-white/10 hover:text-white">
                <Link href={applicationStatus ? technicianRoutes.application : technicianRoutes.register}>
                  {applicationStatus ? t("View application") : t("Apply now")}
                </Link>
              </Button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
