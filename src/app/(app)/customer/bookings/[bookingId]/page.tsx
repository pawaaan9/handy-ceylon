import { ArrowLeft, ClipboardList, MapPin } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageSkeleton, Panel } from "@/components/app-shell/page-header";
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

export const metadata: Metadata = { title: "Booking" };

export default function CustomerBookingPage(props: PageProps<"/customer/bookings/[bookingId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/customer/bookings/[bookingId]">) {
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
        All bookings
      </Link>
      <div>
        <p className="text-sm font-semibold text-primary">
          {bookingModeLabels[booking.mode]} · {booking.serviceName}
        </p>
        <h1 className="mt-1 text-2xl font-bold break-words text-foreground sm:text-3xl">{booking.title}</h1>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <BookingPanel booking={booking} audience="customer" viewerUid={user.uid} />
        <div className="space-y-5">
          <Panel title="Your request">
            {request ? (
              <div className="space-y-3 text-sm">
                <p className="text-muted-foreground">
                  {request.categoryName} · {request.serviceName}
                </p>
                <p className="text-muted-foreground">Preferred time: {formatSchedule(request.preferredSchedule)}</p>
                {request.address ? (
                  <p className="flex gap-2 text-muted-foreground">
                    <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                    <span>
                      {addressLines(request.address).map((line) => (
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
                  Request details, photos and activity
                </Link>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {booking.city}, {booking.district}
              </p>
            )}
          </Panel>
          <Panel title="Updates">
            {updates === null ? (
              <p className="text-sm text-muted-foreground">Updates couldn&apos;t load. Refresh to try again.</p>
            ) : (
              <NotificationFeed notifications={updates} allHref="/customer/notifications" />
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
