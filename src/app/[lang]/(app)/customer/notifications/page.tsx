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

export default function CustomerNotificationsPage(props: PageProps<"/[lang]/customer/notifications">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/[lang]/customer/notifications">) {
  const t = await getT();
  const user = await requireRole(["customer"], { from: "/customer/notifications" });
  return (
    <NotificationsPageContent
      uid={user.uid}
      basePath="/customer/notifications"
      params={await searchParams}
      description={t("Offers, quotations, visit changes and job progress on your requests. Newest first.")}
    />
  );
}
