import { CalendarDays, CalendarOff, Clock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Facts } from "@/components/app-shell/facts";
import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { FormAlert } from "@/components/forms/form-alert";
import { requireRole } from "@/features/auth/server/dal";
import { BookingStatusBadge } from "@/features/bookings/components/booking-display";
import { AvailabilityToggle } from "@/features/bookings/components/technician-request-actions";
import { shortTimeSlotLabels, timeSlotLabels } from "@/features/requests/types";
import { weekdayOf } from "@/features/technicians/availability";
import { EditSchedule } from "@/features/technicians/components/schedule-form";
import { EmptyState, SectionError } from "@/features/technicians/components/workspace-ui";
import { getTechnicianProfileView, listUpcomingVisits, type UpcomingVisitView } from "@/features/technicians/server/workspace";
import { shortWeekdayLabels, weekdayLabels, weekdays } from "@/features/technicians/types";
import { addDays, colomboToday } from "@/lib/dates";
import { formatDate, monthName } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getT } from "@/i18n/server";
import { useT } from "#i18n";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Calendar and availability") };
}

const DAYS_SHOWN = 14;

export default function TechnicianCalendarPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TechnicianCalendarContent />
    </Suspense>
  );
}

async function TechnicianCalendarContent() {
  const t = await getT();
  const user = await requireRole(["technician"], { from: "/technician/calendar" });
  const [profile, visits] = await Promise.all([
    getTechnicianProfileView(user.uid).catch((error) => {
      console.error("[technician] profile failed to load", error);
      return undefined;
    }),
    listUpcomingVisits(user.uid).catch((error) => {
      console.error("[technician] calendar failed to load", error);
      return null;
    }),
  ]);
  if (profile === undefined) {
    return <FormAlert tone="error">{t("We couldn't load your calendar. Refresh the page to try again.")}</FormAlert>;
  }
  if (profile === null) {
    return <FormAlert tone="error">{t("Your technician profile could not be found. Contact Handy Ceylon support.")}</FormAlert>;
  }

  const today = colomboToday();
  const days = Array.from({ length: DAYS_SHOWN }, (_, i) => addDays(today, i));
  const scheduleSet = profile.workingDays.length > 0;
  const active = profile.verificationStatus === "approved";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title={t("Calendar and availability")}
        description={t("When customers can book your visits, and the visits already booked.")}
      />

      <Panel title={t("Urgent jobs")}>
        {active ? (
          <AvailabilityToggle availability={profile.availability} />
        ) : (
          <p className="text-sm text-muted-foreground">{t("You're offline while your account is suspended.")}</p>
        )}
        <p className="mt-2 text-sm text-muted-foreground">
          {t("Go online when you can travel to a Get Help Now job straight away. You can take one urgent job at a time.")}
        </p>
      </Panel>

      <Panel
        title={t("Next two weeks")}
        description={
          scheduleSet && profile.workingHours
            ? t("You work {workingDays}, {start}–{end}.", { workingDays: profile.workingDays.map((d) => t(shortWeekdayLabels[d])).join(", "), start: profile.workingHours.start, end: profile.workingHours.end })
            : t("Set your working days and hours below so customers only get visit times that suit you.")
        }
      >
        {visits === null ? (
          <SectionError>{t("Your booked visits couldn't load. Refresh to try again.")}</SectionError>
        ) : (
          <ol className="grid gap-2 sm:grid-cols-2 md:grid-cols-4 min-[70rem]:grid-cols-7">
            {days.map((date) => {
              const dayOff = profile.unavailableDates.includes(date);
              const working = !scheduleSet || profile.workingDays.includes(weekdayOf(date));
              const booked = visits.filter((v) => v.date === date);
              return (
                <li
                  key={date}
                  className={cn(
                    "rounded-md border p-2.5 text-sm max-sm:flex max-sm:items-center max-sm:gap-4 sm:min-h-24",
                    dayOff || !working ? "bg-muted/50" : "bg-card",
                    date === today && "ring-2 ring-primary/40",
                  )}
                >
                  <p className="max-sm:w-16 max-sm:shrink-0">
                    <span className="flex items-baseline justify-between text-xs local:flex-wrap local:gap-x-1 font-medium text-muted-foreground" aria-hidden="true">
                      {t(shortWeekdayLabels[weekdayOf(date)])}
                      <span>{monthName(date, t.locale)}</span>
                    </span>
                    <span className="block text-lg font-semibold text-foreground tabular-nums" aria-hidden="true">
                      {Number(date.slice(8))}
                    </span>
                    <span className="sr-only">
                      {t(weekdayLabels[weekdayOf(date)])}, {formatDate(`${date}T12:00:00+05:30`, t.locale)}
                    </span>
                  </p>
                  {dayOff ? (
                    <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-urgent">
                      <CalendarOff className="size-3.5" aria-hidden="true" />{" "}{t("Day off")}
                    </p>
                  ) : !working ? (
                    <p className="mt-1 text-xs text-muted-foreground">{t("Not working")}</p>
                  ) : null}
                  {booked.length > 0 ? (
                    <ul className="min-w-0 flex-1 space-y-1 sm:mt-2">
                      {booked.map((v) => (
                        <li key={v.timeSlot}>
                          <Link
                            href={`/technician/jobs/${v.bookingId}`}
                            className="block rounded-sm bg-brand-soft px-1.5 py-1 text-xs font-medium break-words text-primary hover:underline"
                          >
                            {t(shortTimeSlotLabels[v.timeSlot])} · {v.title}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
      </Panel>

      <Panel
        title={t("Working days and hours")}
        action={<EditSchedule
            defaultValues={{
              workingDays: profile.workingDays,
              workingHours: profile.workingHours ?? { start: "08:00", end: "17:00" },
              unavailableDates: profile.unavailableDates,
            }}
          />}
      >
        <div id="hours" className="scroll-mt-24">
          <Facts
            items={[
              [t("Working days"), weekdays.filter((d) => profile.workingDays.includes(d)).map((d) => t(weekdayLabels[d])).join(", ") || t("Not set")],
              [t("Working hours"), profile.workingHours ? t("{start} to {end}", { start: profile.workingHours.start, end: profile.workingHours.end }) : t("Not set")],
              [t("Days off"), [...profile.unavailableDates].sort().map((d) => formatDate(`${d}T12:00:00+05:30`, t.locale)).join("; ") || t("None planned")],
            ]}
          />
        </div>
      </Panel>

      <Panel title={t("Booked visits")} description={t("Technician Visit appointments customers have confirmed with you.")}>
        {visits === null ? (
          <SectionError />
        ) : visits.length === 0 ? (
          <EmptyState icon={CalendarDays} title={t("No visits booked")}>
            {t("When a customer picks one of your visit times, it appears here and that slot is blocked for other customers.")}
          </EmptyState>
        ) : (
          <VisitList visits={visits} />
        )}
      </Panel>
    </div>
  );
}

function VisitList({ visits }: { visits: UpcomingVisitView[] }) {
  const t = useT();
  return (
    <ul className="divide-y">
      {visits.map((v) => (
        <li key={`${v.date}_${v.timeSlot}`}>
          <Link
            href={`/technician/jobs/${v.bookingId}`}
            className="flex flex-col gap-2 rounded-md py-3 hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 font-semibold text-foreground">
                <Clock className="size-4 text-primary" aria-hidden="true" />
                {t(weekdayLabels[weekdayOf(v.date)])}, {formatDate(`${v.date}T12:00:00+05:30`, t.locale)} · {t(timeSlotLabels[v.timeSlot])}
              </span>
              <span className="mt-0.5 block truncate text-sm text-muted-foreground">
                {v.title} · {t(v.serviceName)} · {v.city}, {t(v.district)}
              </span>
            </span>
            {v.status ? <BookingStatusBadge className="self-start sm:self-center" status={v.status} /> : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
