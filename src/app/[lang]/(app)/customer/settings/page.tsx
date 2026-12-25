import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Facts } from "@/components/app-shell/facts";
import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { notificationPaths } from "@/components/app-shell/nav-config";
import { requireRole } from "@/features/auth/server/dal";
import { countUnreadNotifications } from "@/features/notifications/server/notify";
import { EmailStatus, LanguagePanel, NotificationsPanel, SecurityPanel } from "@/features/users/components/settings-panels";
import { getT } from "@/i18n/server";
import { formatLocalMobile } from "@/lib/format";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Account settings") };
}

export default function CustomerSettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const t = await getT();
  const user = await requireRole(["customer"], { from: "/customer/settings" });
  const unread = await countUnreadNotifications(user.uid).catch(() => null);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={t("Account settings")} description={t("Language, sign-in and notifications.")} />
      <LanguagePanel />
      <Panel title={t("Account")}>
        <Facts
          items={[
            [t("Name"), user.displayName || "—"],
            [t("Email"), <EmailStatus key="email" email={user.email} verified={user.emailVerified} />],
            [t("Mobile"), formatLocalMobile(user.phoneNumber) || t("Not set")],
          ]}
        />
        <p className="mt-4 text-sm text-muted-foreground">
          {t.rich("Change your name, photo and mobile number on <a>your profile</a>.", { a: (text) => <Link href="/customer/profile" className="font-medium text-primary hover:underline">{text}</Link> })}
        </p>
      </Panel>
      <SecurityPanel />
      <NotificationsPanel unread={unread} href={notificationPaths.customer} />
    </div>
  );
}
