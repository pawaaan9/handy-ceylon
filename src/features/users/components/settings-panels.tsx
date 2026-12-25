import { BadgeCheck, Bell, KeyRound, MailWarning } from "lucide-react";
import Link from "next/link";

import { Panel } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { SignOutButton } from "@/features/auth/components/sign-out-button";
import { authRoutes } from "@/features/auth/redirects";
import { useT } from "#i18n";

import { LanguageChoices } from "./language-choices";

export function LanguagePanel() {
  const t = useT();
  return (
    <Panel id="language" title={t("Language")} description={t("Used everywhere you log in, and for the emails and notifications we send you.")}>
      <LanguageChoices />
      <p className="mt-4 text-sm text-muted-foreground">
        {t("Messages, reviews and job details are shown in the language people wrote them in.")}
      </p>
    </Panel>
  );
}

/** The email on the account and whether it's confirmed. */
export function EmailStatus({ email, verified }: { email: string | null; verified: boolean }) {
  const t = useT();
  return (
    <span className="flex flex-wrap items-center gap-2 break-all">
      {email ?? t("No email")}
      {verified ? (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
          <BadgeCheck className="size-3.5" aria-hidden="true" /> {t("Verified")}
        </span>
      ) : (
        <Link href={authRoutes.verifyEmail} className="inline-flex items-center gap-1 text-xs font-semibold text-urgent hover:underline">
          <MailWarning className="size-3.5" aria-hidden="true" /> {t("Verify email")}
        </Link>
      )}
    </span>
  );
}

export function SecurityPanel({ children }: { children?: React.ReactNode }) {
  const t = useT();
  return (
    <Panel title={t("Sign-in and security")}>
      <div className="space-y-4 text-sm">
        <div className="flex gap-3">
          <KeyRound className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
          <div>
            <p className="font-medium text-foreground">{t("Password")}</p>
            <p className="text-muted-foreground">{t("We'll email you a secure link to set a new password.")}</p>
            <Button asChild variant="outline" size="lg" className="mt-2">
              <Link href={authRoutes.forgotPassword}>{t("Reset password")}</Link>
            </Button>
          </div>
        </div>
        {children}
        <div className="border-t pt-4">
          <SignOutButton size="lg" />
        </div>
      </div>
    </Panel>
  );
}

/** `unread` is null when the count couldn't be read. */
export function NotificationsPanel({ unread, href }: { unread: number | null; href: string }) {
  const t = useT();
  return (
    <Panel title={t("Notifications")}>
      <div className="flex flex-col gap-3 text-sm sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-center gap-2 text-muted-foreground">
          <Bell className="size-4 shrink-0 text-primary" aria-hidden="true" />
          {unread === null
            ? t("Notifications couldn't load.")
            : unread === 0
              ? t("You're all caught up.")
              : t.n(unread, "{n} unread notification.", "{n} unread notifications.")}
        </p>
        <Button asChild variant="outline" size="lg">
          <Link href={href}>{t("Open notifications")}</Link>
        </Button>
      </div>
    </Panel>
  );
}
