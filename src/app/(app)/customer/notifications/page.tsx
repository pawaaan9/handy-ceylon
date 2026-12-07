import type { Metadata } from "next";
import { Suspense } from "react";

import { PageSkeleton } from "@/components/app-shell/page-header";
import { requireRole } from "@/features/auth/server/dal";
import { NotificationsPageContent } from "@/features/notifications/components/notifications-page";

export const metadata: Metadata = { title: "Notifications" };

export default function CustomerNotificationsPage(props: PageProps<"/customer/notifications">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/customer/notifications">) {
  const user = await requireRole(["customer"], { from: "/customer/notifications" });
  return (
    <NotificationsPageContent
      uid={user.uid}
      basePath="/customer/notifications"
      params={await searchParams}
      description="Offers, quotations, visit changes and job progress on your requests. Newest first."
    />
  );
}
