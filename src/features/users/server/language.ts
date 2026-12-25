import "server-only";

import { cookies } from "next/headers";

import { hasLocale, LOCALE_COOKIE, LOCALE_COOKIE_AGE, LOCALE_PICKED_COOKIE, type Locale } from "@/i18n/config";
import { requestLocale } from "@/i18n/request";

import { accountRef, resolveAccount, type ResolvedAccount } from "./account-store";

/** The language this account uses, for messages sent while the person is away. Null until it has one. */
export async function accountLanguage(uid: string): Promise<Locale | null> {
  const language = (await resolveAccount(uid))?.data.language;
  return hasLocale(language) ? language : null;
}

const saveLanguage = (account: ResolvedAccount, language: Locale) => accountRef(account.role, account.data.uid).update({ language });

/** Changes the language of this browser and, when signed in, of the account. */
export async function chooseLanguage(uid: string | null, language: Locale): Promise<void> {
  const jar = await cookies();
  jar.set(LOCALE_COOKIE, language, { path: "/", maxAge: LOCALE_COOKIE_AGE, sameSite: "lax" });
  const account = uid ? await resolveAccount(uid) : null;
  if (account) await saveLanguage(account, language);
  else jar.set(LOCALE_PICKED_COOKIE, "1", { path: "/", sameSite: "lax", httpOnly: true });
}

/**
 * Settles on one language at login: the one just picked on the way in, or
 * else the one the account already uses, on whatever device this is.
 */
export async function applyAccountLanguage(account: ResolvedAccount): Promise<void> {
  const jar = await cookies();
  const shown = await requestLocale();
  const { language } = account.data;
  if (jar.get(LOCALE_PICKED_COOKIE) || !hasLocale(language)) {
    if (language !== shown) await saveLanguage(account, shown);
    if (jar.get(LOCALE_PICKED_COOKIE)) jar.delete(LOCALE_PICKED_COOKIE);
  } else if (language !== shown) {
    jar.set(LOCALE_COOKIE, language, { path: "/", maxAge: LOCALE_COOKIE_AGE, sameSite: "lax" });
  }
}
