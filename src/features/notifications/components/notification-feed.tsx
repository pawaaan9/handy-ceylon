import Link from "next/link";

import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

import type { NotificationView } from "../server/notify";

/** A compact, read-only list of updates about one request or job. */
export function NotificationFeed({
  notifications,
  allHref,
  empty,
}: {
  notifications: NotificationView[];
  allHref: string;
  empty?: string;
}) {
  const t = useT();
  return (
    <div className="space-y-3">
      {notifications.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty ?? t("No updates yet.")}</p>
      ) : (
        <ol className="space-y-3">
          {notifications.map((n) => (
            <li key={n.id} className="flex gap-3 text-sm">
              <span
                className={cn("mt-1.5 size-2 shrink-0 rounded-[2px]", n.read ? "bg-muted-foreground/30" : "bg-urgent")}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className={cn("text-foreground", !n.read && "font-semibold")}>
                  {t.message(n.title)}
                  {!n.read ? <span className="sr-only">{" "}{t("(unread)")}</span> : null}
                </p>
                {n.body ? <p className="break-words text-muted-foreground">{t.message(n.body)}</p> : null}
                <time className="text-xs text-muted-foreground" dateTime={n.createdAt}>
                  {formatDateTime(new Date(n.createdAt), t.locale)}
                </time>
              </div>
            </li>
          ))}
        </ol>
      )}
      <Link href={allHref} className="inline-block text-sm font-medium text-primary hover:underline">
        {t("All notifications")}
      </Link>
    </div>
  );
}
