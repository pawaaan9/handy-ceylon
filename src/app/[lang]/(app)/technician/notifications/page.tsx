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

export default function TechnicianNotificationsPage(props: PageProps<"/[lang]/technician/notifications">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/[lang]/technician/notifications">) {
  const t = await getT();
  const user = await requireRole(["technician"], { from: "/technician/notifications" });
  return (
    <NotificationsPageContent
      uid={user.uid}
      basePath="/technician/notifications"
      params={await searchParams}
      description={t("Customer decisions, job changes and account updates. Newest first.")}
    />
  );
}
