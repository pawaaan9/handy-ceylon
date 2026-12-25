import type { MetadataRoute } from "next";

import { routes } from "@/config/site";
import { siteUrl } from "@/config/site-url";
import { getCatalogue } from "@/features/catalogue/server/queries";
import { locales, localeTags } from "@/i18n/config";
import { localizedPath } from "@/i18n/metadata";

const pages = [routes.home, routes.services, routes.getHelpNow, routes.getAQuote, routes.becomeATechnician, routes.terms, routes.privacy];

/** Public pages only, each in every language. Empty until APP_PUBLIC_URL is set: search engines need full addresses. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  if (!base) return [];
  const result = await getCatalogue();
  const categories = result.status === "ok" ? result.catalogue.categories.map((c) => `${routes.services}/${encodeURIComponent(c.id)}`) : [];
  const addresses = (path: string) => locales.map((locale) => [locale, new URL(localizedPath(path, locale), base).href] as const);
  return [...pages, ...categories].flatMap((path) => {
    const languages = Object.fromEntries(addresses(path).map(([locale, url]) => [localeTags[locale], url]));
    return addresses(path).map(([, url]) => ({ url, alternates: { languages } }));
  });
}
