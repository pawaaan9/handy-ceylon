import "server-only";

import type { Locale } from "./config";
import { createTranslator, english, type Translator } from "./translate";

const translators = new Map<Locale, Promise<Translator>>([["en", Promise.resolve(english)]]);

const load = {
  en: async () => ({}),
  si: () => import("./messages/si.json").then((m) => m.default),
  ta: () => import("./messages/ta.json").then((m) => m.default),
};

/** The whole dictionary of a language, read once per server. */
export function translatorFor(locale: Locale): Promise<Translator> {
  const known = translators.get(locale);
  if (known) return known;
  const loading = load[locale]().then((messages) => createTranslator(locale, messages));
  translators.set(locale, loading);
  return loading;
}
