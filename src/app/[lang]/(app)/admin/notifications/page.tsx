import type { Metadata } from "next";
import { Suspense } from "react";

import { PageSkeleton } from "@/components/app-shell/page-header";
import { requireRole } from "@/features/auth/server/dal";
import { NotificationsPageContent } from "@/features/notifications/components/notifications-page";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Notifications") };
}

export default function AdminNotificationsPage(props: PageProps<"/[lang]/admin/notifications">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/[lang]/admin/notifications">) {
  const t = await getT();
  const user = await requireRole(["admin"], { from: "/admin/notifications" });
  return (
    <NotificationsPageContent
      uid={user.uid}
      basePath="/admin/notifications"
      params={await searchParams}
      description={t("Work waiting for the team: applications, refund requests, payments to check and reported conversations. Newest first.")}
    />
  );
}
