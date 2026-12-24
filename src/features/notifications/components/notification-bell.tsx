"use client";

import { Bell } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";

import { useUnreadCount } from "../live";
import { formatUnread } from "../types";

/** The bell in the top bar on small screens, where the menu (and its count) is closed. */
export function NotificationBell({ href, unread }: { href: string; unread: number }) {
  const count = useUnreadCount(unread);
  return (
    <Button asChild variant="ghost" size="icon-lg" className="relative">
      <Link href={href} aria-label={count > 0 ? `Notifications, ${formatUnread(count)} unread` : "Notifications"}>
        <Bell aria-hidden="true" />
        {count > 0 ? (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-urgent px-1 text-center text-[11px] leading-5 font-semibold text-urgent-foreground tabular-nums"
          >
            {formatUnread(count)}
          </span>
        ) : null}
      </Link>
    </Button>
  );
}
