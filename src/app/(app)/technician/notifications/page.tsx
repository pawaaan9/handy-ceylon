import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { FormAlert } from "@/components/forms/form-alert";
import { requireRole } from "@/features/auth/server/dal";
import { NotificationList } from "@/features/notifications/components/notification-list";
import { listNotifications, type NotificationView } from "@/features/notifications/server/notify";

export const metadata: Metadata = { title: "Notifications" };

export default function TechnicianNotificationsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TechnicianNotificationsContent />
    </Suspense>
  );
}

async function TechnicianNotificationsContent() {
  const user = await requireRole(["technician"], { from: "/technician/notifications" });
  let notifications: NotificationView[] | null;
  try {
    notifications = await listNotifications(user.uid, 100);
  } catch (error) {
    console.error("[technician] notifications failed to load", error);
    notifications = null;
  }
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Notifications" description="Customer decisions, job changes and account updates. Newest first." />
      {notifications === null ? (
        <FormAlert tone="error">We couldn&apos;t load your notifications. Refresh the page to try again.</FormAlert>
      ) : (
        <NotificationList notifications={notifications} />
      )}
    </div>
  );
}
