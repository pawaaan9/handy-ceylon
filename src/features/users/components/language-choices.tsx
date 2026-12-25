"use client";

import { Check } from "lucide-react";
import { Suspense } from "react";

import { Spinner } from "@/components/ui/spinner";
import { localeNames, locales, type Locale } from "@/i18n/config";
import { useLanguageLinks } from "@/i18n/use-language-links";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

const greetings: Record<Locale, string> = { en: "Welcome", si: "ආයුබෝවන්", ta: "வணக்கம்" };

/** The three languages as cards, each speaking for itself. Picking one changes this page and is saved to the account. */
export function LanguageChoices() {
  return (
    <Suspense fallback={<div className="h-32 animate-pulse rounded-md bg-muted" />}>
      <Choices />
    </Suspense>
  );
}

function Choices() {
  const t = useT();
  const { linkTo, changing } = useLanguageLinks();
  return (
    <ul className="grid gap-3 sm:grid-cols-3" aria-busy={changing}>
      {locales.map((locale) => {
        const current = locale === t.locale;
        return (
          <li key={locale}>
            <a
              {...linkTo(locale)}
              aria-current={current ? "true" : undefined}
              className={cn(
                "relative flex h-full min-h-28 flex-col justify-between overflow-hidden rounded-md border p-4 transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                current ? "border-primary bg-brand-soft" : "bg-card hover:border-primary/50 hover:bg-muted/50",
              )}
            >
              <span className="flex items-start justify-between gap-2">
                <span className="text-lg leading-relaxed font-semibold text-foreground">{localeNames[locale]}</span>
                <span
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-sm border",
                    current ? "border-primary bg-primary text-primary-foreground" : "bg-card text-transparent",
                  )}
                  aria-hidden="true"
                >
                  {changing && !current ? <Spinner className="size-3.5 text-muted-foreground" /> : <Check className="size-4" />}
                </span>
              </span>
              <span className="text-sm text-muted-foreground">{greetings[locale]}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
