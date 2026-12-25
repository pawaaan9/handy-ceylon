"use client";

import { Check, Languages } from "lucide-react";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { localeNames, locales, type Locale } from "@/i18n/config";
import { useLanguageLinks } from "@/i18n/use-language-links";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

const shortNames: Record<Locale, string> = { en: "EN", si: "සිං", ta: "தமி" };

/** The language button in the site header. */
export function LanguageMenu({ className }: { className?: string }) {
  const t = useT();
  const button = (
    <Button variant="ghost" size="lg" className={cn("h-10 gap-1.5 px-2.5 text-white/85 hover:bg-white/10 hover:text-white aria-expanded:bg-white/10 aria-expanded:text-white", className)} aria-label={`${shortNames[t.locale]}, ${t("Language")}: ${localeNames[t.locale]}`}>
      <Languages aria-hidden="true" />
      <span aria-hidden="true">{shortNames[t.locale]}</span>
    </Button>
  );
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={10} className="w-44">
        <Suspense>
          <LanguageItems />
        </Suspense>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function LanguageItems() {
  const t = useT();
  const { linkTo } = useLanguageLinks();
  return locales.map((locale) => (
    <DropdownMenuItem key={locale} asChild className="min-h-10 text-base">
      <a {...linkTo(locale)} aria-current={locale === t.locale ? "true" : undefined}>
        <span className="flex-1">{localeNames[locale]}</span>
        {locale === t.locale ? <Check className="text-primary" aria-hidden="true" /> : null}
      </a>
    </DropdownMenuItem>
  ));
}

/** The three languages side by side, for menus and the footer. `dark` is for navy backgrounds. */
export function LanguageRow({ tone = "dark", className }: { tone?: "dark" | "light"; className?: string }) {
  return (
    <Suspense fallback={<div className="h-10" />}>
      <LanguageLinks tone={tone} className={className} />
    </Suspense>
  );
}

function LanguageLinks({ tone, className }: { tone: "dark" | "light"; className?: string }) {
  const t = useT();
  const { linkTo, changing } = useLanguageLinks();
  const dark = tone === "dark";
  return (
    <nav aria-label={t("Language")} aria-busy={changing} className={className}>
      <ul className={cn("grid grid-cols-3 gap-0.5 rounded-md border p-0.5", dark ? "border-white/15 bg-white/[0.06]" : "bg-card")}>
        {locales.map((locale) => {
          const current = locale === t.locale;
          return (
            <li key={locale}>
              <a
                {...linkTo(locale)}
                aria-current={current ? "true" : undefined}
                className={cn(
                  "flex h-9 items-center justify-center rounded-sm px-1.5 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                  current
                    ? "bg-primary text-primary-foreground"
                    : dark
                      ? "text-white/80 hover:bg-white/10 hover:text-white"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {localeNames[locale]}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
