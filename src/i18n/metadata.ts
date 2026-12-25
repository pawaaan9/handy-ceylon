import type { Metadata } from "next";

import { defaultLocale, locales, localeTags, type Locale } from "./config";

/** The address that always shows a page in this language. English has the plain one. */
export const localizedPath = (path: string, locale: Locale) =>
  locale === defaultLocale ? path : `/${locale}${path === "/" ? "" : path}`;

/** Tells search engines about the three versions of a public page. */
export const languageAlternates = (path: string, locale: Locale): Metadata["alternates"] => ({
  canonical: localizedPath(path, locale),
  languages: {
    ...Object.fromEntries(locales.map((l) => [localeTags[l], localizedPath(path, l)])),
    "x-default": path,
  },
});
