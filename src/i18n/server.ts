import { lang } from "next/root-params";
import { cache, use } from "react";

import { defaultLocale, hasLocale, type Locale } from "./config";
import { translatorFor } from "./dictionaries";

/** The language of the page being rendered: its address decides (see proxy.ts). */
export const getLocale = cache(async (): Promise<Locale> => {
  const value = await lang();
  return hasLocale(value) ? value : defaultLocale;
});

/** Translates in async Server Components: `const t = await getT();` */
export const getT = cache(async () => translatorFor(await getLocale()));

/** Translates in ordinary components, here and in the browser: `const t = useT();` */
export function useT() {
  return use(getT());
}
