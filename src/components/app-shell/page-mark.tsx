"use client";

import { usePathname } from "@/i18n/navigation";
import { useT } from "#i18n";

import { navByRole, type NavIcon, type NavItem } from "./nav-config";
import { navIcons } from "./nav-icons";

const items: NavItem[] = Object.values(navByRole).flat();

/** The menu item a page belongs to: its own, or for a single request, job or case the list it came from. */
function useArea() {
  const pathname = usePathname();
  const item = items.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
  return { item, isDetail: item !== undefined && item.href !== pathname };
}

/** The filled icon tile at the start of a page header. */
export function PageIcon({ icon }: { icon?: NavIcon }) {
  const { item } = useArea();
  const name = icon ?? item?.icon;
  if (!name) return null;
  return (
    <span className="flex size-11 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
      {navIcons[name]({ className: "size-5" })}
    </span>
  );
}

/** The small label above a page's title: its menu section, or the list a detail page belongs to. */
export function PageEyebrow({ children }: { children?: React.ReactNode }) {
  const t = useT();
  const { item, isDetail } = useArea();
  const area = isDetail ? item?.label : item?.section;
  const text = children ?? (area && t(area));
  if (!text) return null;
  return <p className="text-[11px] leading-4 font-semibold tracking-[0.12em] text-primary uppercase">{text}</p>;
}
