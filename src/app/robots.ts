import type { MetadataRoute } from "next";

import { routes } from "@/config/site";
import { siteUrl } from "@/config/site-url";
import { locales } from "@/i18n/config";

/** An address as it is typed, and as each language's own version. */
const everyLanguage = (path: string) => [path, ...locales.map((locale) => `/${locale}${path}`)];

export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return {
    rules: {
      userAgent: "*",
      allow: ["/", ...everyLanguage(routes.becomeATechnician)],
      disallow: ["/api/", ...["/admin/", "/customer/", "/technician/"].flatMap(everyLanguage)],
    },
    ...(base ? { sitemap: new URL("/sitemap.xml", base).href } : {}),
  };
}
