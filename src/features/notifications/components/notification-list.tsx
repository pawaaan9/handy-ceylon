"use client";

import { Bell, CheckCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

import { useUnreadCount } from "../live";
import { markNotificationsReadAction } from "../server/actions";
import type { NotificationView } from "../server/notify";
import { formatUnread } from "../types";

/** The signed-in user's own notifications. Opening one marks it read. */
export function NotificationList({
  notifications,
  unreadTotal,
}: {
  notifications: NotificationView[];
  /** Across every page, not just this one. */
  unreadTotal: number;
}) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const unread = useUnreadCount(unreadTotal);

  function markRead(ids: string[] | "all", then?: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await markNotificationsReadAction({ ids }).catch(() => ({
        ok: false as const,
        error: t("We couldn't reach Handy Ceylon. Try again."),
      }));
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (then) then();
      else router.refresh();
    });
  }

  if (notifications.length === 0) {
    return (
      <div className="flex flex-col items-center rounded-lg border border-dashed bg-card px-6 py-16 text-center">
        <span className="flex size-12 items-center justify-center rounded-md bg-brand-soft text-primary">
          <Bell className="size-6" aria-hidden="true" />
        </span>
        <h2 className="mt-4 text-base font-semibold text-foreground">{t("No notifications yet")}</h2>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">
          {t("Updates about your requests, jobs, payments and account appear here.")}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {unread === 0 ? t("All caught up.") : t("{unread} unread", { unread: formatUnread(unread) })}
        </p>
        <Button variant="outline" size="lg" disabled={pending || unread === 0} onClick={() => markRead("all")}>
          {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : <CheckCheck data-icon="inline-start" aria-hidden="true" />}
          {t("Mark all as read")}
        </Button>
      </div>
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
      <ul className="divide-y overflow-hidden rounded-lg border bg-card">
        {notifications.map((n) => (
          <li key={n.id} className={cn("flex gap-3 px-4 py-4 sm:px-5", !n.read && "bg-brand-soft/40")}>
            <span
              className={cn("mt-2 size-2 shrink-0 rounded-[2px]", n.read ? "bg-transparent" : "bg-urgent")}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className={cn("text-foreground", !n.read && "font-semibold")}>
                {t.message(n.title)}
                {!n.read ? <span className="sr-only">{" "}{t("(unread)")}</span> : null}
              </p>
              {n.body ? <p className="mt-0.5 text-sm break-words text-muted-foreground">{t.message(n.body)}</p> : null}
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <time dateTime={n.createdAt}>{formatDateTime(new Date(n.createdAt), t.locale)}</time>
                {n.link ? (
                  <Link
                    href={n.link}
                    className="font-medium text-primary hover:underline"
                    onClick={() => {
                      if (!n.read) markRead([n.id], () => {});
                    }}
                  >
                    {t("Open")}
                  </Link>
                ) : null}
                {!n.read ? (
                  <button
                    type="button"
                    className="font-medium text-muted-foreground hover:text-foreground hover:underline disabled:opacity-50"
                    disabled={pending}
                    onClick={() => markRead([n.id])}
                  >
                    {t("Mark as read")}
                  </button>
                ) : null}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
