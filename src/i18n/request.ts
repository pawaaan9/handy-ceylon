import "server-only";

import { cookies, headers } from "next/headers";

import { appCaller } from "@/features/apps/server/caller";

import { hasLocale, LOCALE_COOKIE, preferredLocale, type Locale } from "./config";
import { translatorFor } from "./dictionaries";

/** The language of whoever sent this request. For Server Actions and API routes, which have no page address. The phone apps have no cookies. */
export async function requestLocale(): Promise<Locale> {
  const chosen = appCaller() ? undefined : (await cookies()).get(LOCALE_COOKIE)?.value;
  return hasLocale(chosen) ? chosen : preferredLocale((await headers()).get("accept-language"));
}

export const requestTranslator = async () => translatorFor(await requestLocale());
