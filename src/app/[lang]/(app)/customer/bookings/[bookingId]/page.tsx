import { ArrowLeft, ClipboardList, MapPin } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { addressLines } from "@/features/addresses/format";
import { requireRole } from "@/features/auth/server/dal";
import { BookingPanel } from "@/features/bookings/components/booking-panel";
import { bookingIdSchema } from "@/features/bookings/schemas";
import { getBookingView } from "@/features/bookings/server/repository";
import { bookingModeLabels } from "@/features/bookings/types";
import { NotificationFeed } from "@/features/notifications/components/notification-feed";
import { listRequestNotifications } from "@/features/notifications/server/notify";
import { formatSchedule } from "@/features/requests/format";
import { getCustomerRequest } from "@/features/requests/server/repository";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Booking") };
}

export default function CustomerBookingPage(props: PageProps<"/[lang]/customer/bookings/[bookingId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/[lang]/customer/bookings/[bookingId]">) {
  const t = await getT();
  const { bookingId } = await params;
  const user = await requireRole(["customer"], { from: `/customer/bookings/${bookingId}` });
  const id = bookingIdSchema.safeParse(bookingId);
  if (!id.success) notFound();
  // Someone else's booking is indistinguishable from a missing one.
  const booking = await getBookingView({ uid: user.uid, role: "customer" }, id.data);
  if (!booking) notFound();
  const [request, updates] = await Promise.all([
    getCustomerRequest(user.uid, booking.requestId),
    listRequestNotifications(user.uid, booking.requestId).catch(() => null),
  ]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link
        href="/customer/bookings"
        className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t("All bookings")}
      </Link>
      <PageHeader eyebrow={`${t(bookingModeLabels[booking.mode])} · ${t(booking.serviceName)}`} title={booking.title} />

      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <BookingPanel booking={booking} audience="customer" viewerUid={user.uid} />
        <div className="space-y-5">
          <Panel title={t("Your request")}>
            {request ? (
              <div className="space-y-3 text-sm">
                <p className="text-muted-foreground">
                  {t(request.categoryName)} · {t(request.serviceName)}
                </p>
                <p className="text-muted-foreground">{t("Preferred time: {preferredSchedule}", { preferredSchedule: formatSchedule(request.preferredSchedule, t) })}</p>
                {request.address ? (
                  <p className="flex gap-2 text-muted-foreground">
                    <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                    <span>
                      {addressLines(request.address, t).map((line) => (
                        <span key={line} className="block">
                          {line}
                        </span>
                      ))}
                    </span>
                  </p>
                ) : null}
                <Link
                  href={`/customer/requests/${request.id}`}
                  className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
                >
                  <ClipboardList className="size-4" aria-hidden="true" />
                  {t("Request details, photos and activity")}
                </Link>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {booking.city}, {t(booking.district)}
              </p>
            )}
          </Panel>
          <Panel title={t("Updates")}>
            {updates === null ? (
              <p className="text-sm text-muted-foreground">{t("Updates couldn't load. Refresh to try again.")}</p>
            ) : (
              <NotificationFeed notifications={updates} allHref="/customer/notifications" />
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
