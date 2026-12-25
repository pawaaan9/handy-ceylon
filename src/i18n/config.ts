/** English is the language the app is written in; the others are translations of it. */
export const locales = ["en", "si", "ta"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "en";

/** Each language named in its own script, so anyone can find theirs. */
export const localeNames: Record<Locale, string> = { en: "English", si: "සිංහල", ta: "தமிழ்" };
/** For dates, numbers and the page's `lang`. */
export const localeTags: Record<Locale, string> = { en: "en-LK", si: "si-LK", ta: "ta-LK" };

/** Remembers the choice in this browser. Accounts remember it too, for emails and other devices. */
export const LOCALE_COOKIE = "lang";
/** Set while someone picks a language signed out, so logging in keeps that choice instead of the account's older one. */
export const LOCALE_PICKED_COOKIE = "lang_picked";
export const LOCALE_COOKIE_AGE = 60 * 60 * 24 * 365;

export const hasLocale = (value: unknown): value is Locale => locales.includes(value as Locale);

/** `/si/services` → si and `/services`. Addresses without a language are left as they are. */
export function splitLocale(pathname: string): { locale: Locale | null; path: string } {
  const first = pathname.split("/", 2)[1];
  if (!hasLocale(first)) return { locale: null, path: pathname };
  return { locale: first, path: pathname.slice(first.length + 1) || "/" };
}

/** The first language in the browser's own list that the app has, for people who haven't chosen one. */
export function preferredLocale(acceptLanguage: string | null): Locale {
  const wanted = (acceptLanguage ?? "")
    .split(",")
    .map((part) => {
      const [tag, ...options] = part.trim().toLowerCase().split(";");
      const q = Number(options.find((o) => o.trim().startsWith("q="))?.trim().slice(2) ?? 1);
      return { language: tag.split("-")[0], q: Number.isFinite(q) ? q : 0 };
    })
    .filter((w) => w.q > 0)
    .sort((a, b) => b.q - a.q);
  return wanted.map((w) => w.language).find(hasLocale) ?? defaultLocale;
}
