import { BadgeCheck, Bell, KeyRound, MailWarning, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { SignOutButton } from "@/features/auth/components/sign-out-button";
import { authRoutes } from "@/features/auth/redirects";
import { requireRole } from "@/features/auth/server/dal";
import { countUnreadNotifications } from "@/features/notifications/server/notify";
import { VerificationPanel } from "@/features/technicians/components/workspace-ui";
import { getTechnicianProfileView } from "@/features/technicians/server/workspace";
import { formatDate, formatLocalMobile } from "@/lib/format";

export const metadata: Metadata = { title: "Account settings" };

export default function TechnicianSettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TechnicianSettingsContent />
    </Suspense>
  );
}

async function TechnicianSettingsContent() {
  const user = await requireRole(["technician"], { from: "/technician/settings" });
  const [profile, unread] = await Promise.all([
    getTechnicianProfileView(user.uid).catch((error) => {
      console.error("[technician] settings failed to load", error);
      return undefined;
    }),
    countUnreadNotifications(user.uid).catch(() => null),
  ]);
  if (profile === undefined) {
    return <FormAlert tone="error">We couldn&apos;t load your settings. Refresh the page to try again.</FormAlert>;
  }
  if (!profile) {
    return <FormAlert tone="error">Your technician profile could not be found. Contact Handy Ceylon support.</FormAlert>;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Account settings" description="Sign-in, account status and notifications." />

      <VerificationPanel status={profile.verificationStatus} approvedAt={profile.approvedAt} suspension={profile.suspension} />

      <Panel title="Account">
        <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-muted-foreground">Email</dt>
          <dd className="flex flex-wrap items-center gap-2 break-all text-foreground">
            {user.email ?? "No email"}
            {user.emailVerified ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                <BadgeCheck className="size-3.5" aria-hidden="true" /> Verified
              </span>
            ) : (
              <Link href={authRoutes.verifyEmail} className="inline-flex items-center gap-1 text-xs font-semibold text-urgent hover:underline">
                <MailWarning className="size-3.5" aria-hidden="true" /> Verify email
              </Link>
            )}
          </dd>
          <dt className="text-muted-foreground">Mobile</dt>
          <dd className="text-foreground">{formatLocalMobile(profile.phoneNumber) || "Not set"}</dd>
          <dt className="text-muted-foreground">Role</dt>
          <dd className="text-foreground">Technician (set by Handy Ceylon; can&apos;t be changed here)</dd>
          <dt className="text-muted-foreground">Technician since</dt>
          <dd className="text-foreground">{profile.approvedAt ? formatDate(profile.approvedAt) : "—"}</dd>
        </dl>
        <p className="mt-4 text-sm text-muted-foreground">
          Change your name, photo and mobile number on{" "}
          <Link href="/technician/profile#details" className="font-medium text-primary hover:underline">
            your profile
          </Link>
          .
        </p>
      </Panel>

      <Panel title="Sign-in and security">
        <div className="space-y-4 text-sm">
          <div className="flex gap-3">
            <KeyRound className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <p className="font-medium text-foreground">Password</p>
              <p className="text-muted-foreground">We&apos;ll email you a secure link to set a new password.</p>
              <Button asChild variant="outline" size="lg" className="mt-2">
                <Link href={authRoutes.forgotPassword}>Reset password</Link>
              </Button>
            </div>
          </div>
          <div className="flex gap-3 border-t pt-4">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <p className="font-medium text-foreground">Your documents are private</p>
              <p className="text-muted-foreground">
                Qualification documents are visible only to you and Handy Ceylon administrators. Customers see your
                name, photo, experience, services and verification — your phone number only while you&apos;re assigned
                to their job.
              </p>
            </div>
          </div>
          <div className="border-t pt-4">
            <SignOutButton size="lg" />
          </div>
        </div>
      </Panel>

      <Panel title="Notifications">
        <div className="flex flex-col gap-3 text-sm sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-2 text-muted-foreground">
            <Bell className="size-4 text-primary" aria-hidden="true" />
            {unread === null ? "Notifications couldn't load." : unread === 0 ? "You're all caught up." : `${unread} unread notification${unread === 1 ? "" : "s"}.`}
          </p>
          <Button asChild variant="outline" size="lg">
            <Link href="/technician/notifications">Open notifications</Link>
          </Button>
        </div>
      </Panel>
    </div>
  );
}
