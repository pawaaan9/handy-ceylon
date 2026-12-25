"use client";

import { Menu } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useT } from "#i18n";

import { AppNav } from "./app-nav";
import type { NavBadge, NavItem } from "./nav-config";
import { SidebarAccount, type SidebarAccountInfo } from "./sidebar-account";

export function MobileNav({
  items,
  badges,
  account,
}: {
  items: NavItem[];
  badges?: Partial<Record<NavBadge, number>>;
  /** When given, the account and Log out sit at the bottom of the menu. */
  account?: SidebarAccountInfo;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" size="icon-lg" className="lg:hidden" aria-label={t("Open menu")}>
          <Menu aria-hidden="true" />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-72">
        <SheetHeader>
          <SheetTitle>{t("Menu")}</SheetTitle>
          <SheetDescription className="sr-only">{t("Account navigation")}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-3 pb-4">
          <AppNav items={items} tone="light" badges={badges} />
        </div>
        {account ? <SidebarAccount account={account} tone="light" /> : null}
      </SheetContent>
    </Sheet>
  );
}
