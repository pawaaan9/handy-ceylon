"use server";

import { getCurrentUser } from "@/features/auth/server/dal";
import { chooseLanguage } from "@/features/users/server/language";
import { runAction, type ActionResult } from "@/lib/action-result";

import { hasLocale } from "./config";

/** Remembers the language somebody picked. Open to everyone: it only touches their own browser and account. */
export async function setLanguageAction(locale: unknown): Promise<ActionResult> {
  return runAction(async () => {
    if (hasLocale(locale)) await chooseLanguage((await getCurrentUser())?.uid ?? null, locale);
    return undefined;
  });
}
