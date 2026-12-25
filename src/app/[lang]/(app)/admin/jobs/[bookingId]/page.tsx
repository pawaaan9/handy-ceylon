import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { SectionError } from "@/components/app-shell/states";
import { AuditList } from "@/features/admin/components/audit-list";
import { listAuditFor } from "@/features/admin/server/audit";
import { requireRole } from "@/features/auth/server/dal";
import { BookingPanel } from "@/features/bookings/components/booking-panel";
import { bookingIdSchema } from "@/features/bookings/schemas";
import { getBookingView } from "@/features/bookings/server/repository";
import { bookingModeLabels } from "@/features/bookings/types";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Job") };
}

export default function AdminJobPage(props: PageProps<"/[lang]/admin/jobs/[bookingId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/[lang]/admin/jobs/[bookingId]">) {
  const t = await getT();
  const { bookingId } = await params;
  const user = await requireRole(["admin"], { from: `/admin/jobs/${bookingId}` });
  const id = bookingIdSchema.safeParse(bookingId);
  if (!id.success) notFound();
  const [booking, history] = await Promise.all([
    getBookingView({ uid: user.uid, role: "admin" }, id.data),
    listAuditFor(user, id.data).catch((error) => {
      console.error("[admin] job history failed", error);
      return null;
    }),
  ]);
  if (!booking) notFound();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href="/admin/jobs" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t("All jobs")}
      </Link>
      <PageHeader
        eyebrow={`${t(bookingModeLabels[booking.mode])} · ${t(booking.serviceName)}`}
        title={booking.title}
        description={
          <>
            {t.rich("{city}, {district} · Job {id} · <a>View the request</a>", { a: (text) => <Link href={`/admin/requests/${booking.requestId}`} className="font-medium text-primary hover:underline">{text}</Link> }, { city: booking.city, district: t(booking.district), id: booking.id })}
          </>
        }
      />
      <BookingPanel booking={booking} audience="admin" viewerUid={user.uid} />
      <Panel title={t("Admin history")} description={t("What administrators did about this job, its money included.")}>
        {history === null ? <SectionError /> : <AuditList entries={history} />}
      </Panel>
    </div>
  );
}
