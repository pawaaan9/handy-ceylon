import type { Metadata } from "next";
import { Suspense } from "react";

import { PageSkeleton } from "@/components/app-shell/page-header";
import { requireRole } from "@/features/auth/server/dal";
import { NotificationsPageContent } from "@/features/notifications/components/notifications-page";

export const metadata: Metadata = { title: "Notifications" };

export default function TechnicianNotificationsPage(props: PageProps<"/technician/notifications">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/technician/notifications">) {
  const user = await requireRole(["technician"], { from: "/technician/notifications" });
  return (
    <NotificationsPageContent
      uid={user.uid}
      basePath="/technician/notifications"
      params={await searchParams}
      description="Customer decisions, job changes and account updates. Newest first."
    />
  );
}
