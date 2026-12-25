import "server-only";

import { z } from "zod";

import { setRoleClaim } from "@/features/auth/server/claims";
import { getApplicationStatus, getCurrentUser, type CurrentUser } from "@/features/auth/server/dal";
import { countUnreadNotifications } from "@/features/notifications/server/notify";
import type { TechnicianApplicationStatus } from "@/features/technicians/types";
import { accountRef, resolveAccount } from "@/features/users/server/account-store";
import { locales, type Locale } from "@/i18n/config";
import { requestLocale } from "@/i18n/request";
import { runAction, type ActionResult } from "@/lib/action-result";
import { adminAuth } from "@/lib/firebase/admin";
import { UserFacingError } from "@/lib/errors";

import { appCaller } from "./caller";

export type AppSession = {
  user: Pick<CurrentUser, "uid" | "email" | "emailVerified" | "role" | "displayName" | "phoneNumber" | "photoURL">;
  applicationStatus: TechnicianApplicationStatus | null;
  unread: number;
  /** The language to show from now on. */
  language: Locale;
  /** The role was just written into the sign-in: get a new token before reading anything live. */
  refreshToken: boolean;
};

const startSessionSchema = z.object({
  /** The person just picked this language in the app, so it wins over the account's older one. */
  picked: z.enum(locales).nullish(),
});

/**
 * What an app asks first, after every sign-in and every start. The website
 * does the same when it creates its session cookie.
 */
export async function startAppSession(values: unknown): Promise<ActionResult<AppSession>> {
  return runAction(async () => {
    const { picked } = startSessionSchema.parse(values ?? {});
    const user = await getCurrentUser();
    if (!user) throw new UserFacingError(await whyNot());
    if (user.role === "admin") throw new UserFacingError("Administrators use the Handy Ceylon website.");

    const account = await resolveAccount(user.uid);
    let refreshToken = false;
    let language = picked ?? (await requestLocale());
    if (account) {
      const record = await adminAuth().getUser(user.uid);
      if (record.customClaims?.role !== account.role) await setRoleClaim(user.uid, account.role);
      refreshToken = (await claimedRole()) !== account.role;
      const saved = locales.find((l) => l === account.data.language);
      if (saved && !picked) language = saved;
      else if (saved !== language) {
        await accountRef(account.role, user.uid)
          .update({ language })
          .catch((error) => console.error("[apps] language not saved", user.uid, error));
      }
    }
    const [applicationStatus, unread] = await Promise.all([
      user.role === "customer" ? getApplicationStatus(user.uid) : null,
      user.role ? countUnreadNotifications(user.uid).catch(() => 0) : 0,
    ]);
    const { uid, email, emailVerified, role, displayName, phoneNumber, photoURL } = user;
    return { user: { uid, email, emailVerified, role, displayName, phoneNumber, photoURL }, applicationStatus, unread, language, refreshToken };
  });
}

/** The role in the token the app holds now, which is what Security Rules go by. */
async function claimedRole(): Promise<unknown> {
  const idToken = appCaller()?.idToken;
  return idToken ? (await adminAuth().verifyIdToken(idToken)).role : null;
}

/** A suspended account's owner is told so; anyone else is simply signed out. */
async function whyNot(): Promise<string> {
  const idToken = appCaller()?.idToken;
  const decoded = idToken ? await adminAuth().verifyIdToken(idToken, true).catch(() => null) : null;
  const account = decoded && (await resolveAccount(decoded.uid));
  return account && account.data.accountStatus !== "active"
    ? "This account has been suspended. Please contact Handy Ceylon support."
    : "Your session has expired. Please log in again.";
}
