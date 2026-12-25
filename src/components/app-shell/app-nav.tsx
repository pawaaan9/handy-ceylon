"use client";

import Link from "next/link";
import { usePathname } from "@/i18n/navigation";

import { useUnreadCount } from "@/features/notifications/live";
import { formatUnread } from "@/features/notifications/types";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

import type { NavBadge, NavItem } from "./nav-config";
import { navIcons } from "./nav-icons";

/** Vertical navigation, grouped by section; `tone="dark"` for the navy sidebar, `light` for the mobile sheet. */
export function AppNav({
  items,
  tone,
  badges,
  onNavigate,
}: {
  items: NavItem[];
  tone: "dark" | "light";
  badges?: Partial<Record<NavBadge, number>>;
  onNavigate?: () => void;
}) {
  const t = useT();
  const pathname = usePathname();
  const unread = useUnreadCount(badges?.unreadNotifications ?? 0);
  if (items.length === 0) return null;
  const groups = items.reduce<{ section: string | undefined; items: NavItem[] }[]>((acc, item) => {
    const last = acc[acc.length - 1];
    if (last && last.section === item.section) last.items.push(item);
    else acc.push({ section: item.section, items: [item] });
    return acc;
  }, []);

  return (
    <nav aria-label={t("Account")} className="space-y-5">
      {groups.map((group, g) => (
        <div key={group.section ?? g}>
          {group.section ? (
            <p
              className={cn(
                "mb-1.5 px-3 text-[11px] font-semibold tracking-wider uppercase",
                tone === "dark" ? "text-white/65" : "text-muted-foreground",
              )}
            >
              {t(group.section)}
            </p>
          ) : null}
          <ul className="space-y-1">
            {group.items.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              const count = item.badge === "unreadNotifications" ? unread : item.badge ? badges?.[item.badge] : undefined;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-9 items-center gap-3 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors",
                      tone === "dark"
                        ? active
                          ? "border-white/15 bg-white/10 text-white"
                          : "border-transparent text-white/65 hover:bg-white/5 hover:text-white"
                        : active
                          ? "border-primary/30 bg-brand-soft text-primary"
                          : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {navIcons[item.icon]({ className: cn("size-4 shrink-0", active && tone === "dark" && "text-urgent") })}
                    <span className="flex-1">{t(item.label)}</span>
                    {count ? (
                      <span className="rounded-sm bg-urgent px-1.5 py-0.5 text-xs leading-4 font-semibold text-urgent-foreground tabular-nums">
                        {formatUnread(count)}
                        <span className="sr-only">{item.badge === "unreadNotifications" ? t(" unread") : t(" waiting")}</span>
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
