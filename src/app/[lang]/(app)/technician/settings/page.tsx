import { ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { FormAlert } from "@/components/forms/form-alert";
import { requireRole } from "@/features/auth/server/dal";
import { countUnreadNotifications } from "@/features/notifications/server/notify";
import { VerificationPanel } from "@/features/technicians/components/workspace-ui";
import { getTechnicianProfileView } from "@/features/technicians/server/workspace";
import { EmailStatus, LanguagePanel, NotificationsPanel, SecurityPanel } from "@/features/users/components/settings-panels";
import { formatDate, formatLocalMobile } from "@/lib/format";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Account settings") };
}

export default function TechnicianSettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TechnicianSettingsContent />
    </Suspense>
  );
}

async function TechnicianSettingsContent() {
  const t = await getT();
  const user = await requireRole(["technician"], { from: "/technician/settings" });
  const [profile, unread] = await Promise.all([
    getTechnicianProfileView(user.uid).catch((error) => {
      console.error("[technician] settings failed to load", error);
      return undefined;
    }),
    countUnreadNotifications(user.uid).catch(() => null),
  ]);
  if (profile === undefined) {
    return <FormAlert tone="error">{t("We couldn't load your settings. Refresh the page to try again.")}</FormAlert>;
  }
  if (!profile) {
    return <FormAlert tone="error">{t("Your technician profile could not be found. Contact Handy Ceylon support.")}</FormAlert>;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={t("Account settings")} description={t("Language, sign-in, account status and notifications.")} />

      <VerificationPanel status={profile.verificationStatus} approvedAt={profile.approvedAt} suspension={profile.suspension} />

      <LanguagePanel />

      <Panel title={t("Account")}>
        <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-muted-foreground">{t("Email")}</dt>
          <dd className="text-foreground">
            <EmailStatus email={user.email} verified={user.emailVerified} />
          </dd>
          <dt className="text-muted-foreground">{t("Mobile")}</dt>
          <dd className="text-foreground">{formatLocalMobile(profile.phoneNumber) || t("Not set")}</dd>
          <dt className="text-muted-foreground">{t("Role")}</dt>
          <dd className="text-foreground">{t("Technician (set by Handy Ceylon; can't be changed here)")}</dd>
          <dt className="text-muted-foreground">{t("Technician since")}</dt>
          <dd className="text-foreground">{profile.approvedAt ? formatDate(profile.approvedAt, t.locale) : "—"}</dd>
        </dl>
        <p className="mt-4 text-sm text-muted-foreground">
          {t.rich("Change your name, photo and mobile number on <a>your profile</a>.", { a: (text) => <Link href="/technician/profile#details" className="font-medium text-primary hover:underline">{text}</Link> })}
        </p>
      </Panel>

      <SecurityPanel>
        <div className="flex gap-3 border-t pt-4">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
          <div>
            <p className="font-medium text-foreground">{t("Your documents are private")}</p>
            <p className="text-muted-foreground">
              {t("Qualification documents are visible only to you and Handy Ceylon administrators. Customers see your name, photo, experience, services and verification — your phone number only while you're assigned to their job.")}
            </p>
          </div>
        </div>
      </SecurityPanel>

      <NotificationsPanel unread={unread} href="/technician/notifications" />
    </div>
  );
}
