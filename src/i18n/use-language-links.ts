"use client";

import { useTransition } from "react";

import { setLanguageAction } from "./actions";
import type { Locale } from "./config";
import { usePathname } from "./navigation";

/**
 * Props for links that show this same page in another language. They are real
 * addresses (`/si/services`), so they also work before the page is ready.
 */
export function useLanguageLinks() {
  const path = usePathname();
  const [changing, startTransition] = useTransition();
  return {
    changing,
    linkTo: (locale: Locale) => ({
      href: `/${locale}${path === "/" ? "" : path}`,
      hrefLang: locale,
      lang: locale,
      onClick: (event: React.MouseEvent<HTMLAnchorElement>) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const target = event.currentTarget.href;
        startTransition(async () => {
          try {
            if (!(await setLanguageAction(locale)).ok) throw new Error("not saved");
            // The whole page changes, so load it again, keeping the search and the plain address.
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a soft navigation would keep the old language
            window.location.assign(`${path}${window.location.search}`);
          } catch {
            window.location.assign(target);
          }
        });
      },
    }),
  };
}
