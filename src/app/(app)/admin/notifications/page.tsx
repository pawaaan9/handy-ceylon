import type { Metadata } from "next";
import { Suspense } from "react";

import { PageSkeleton } from "@/components/app-shell/page-header";
import { requireRole } from "@/features/auth/server/dal";
import { NotificationsPageContent } from "@/features/notifications/components/notifications-page";

export const metadata: Metadata = { title: "Notifications" };

export default function AdminNotificationsPage(props: PageProps<"/admin/notifications">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/admin/notifications">) {
  const user = await requireRole(["admin"], { from: "/admin/notifications" });
  return (
    <NotificationsPageContent
      uid={user.uid}
      basePath="/admin/notifications"
      params={await searchParams}
      description="Work waiting for the team: applications, refund requests, payments to check and reported conversations. Newest first."
    />
  );
}
