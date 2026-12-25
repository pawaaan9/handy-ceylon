import "server-only";

import { createHash, randomUUID } from "node:crypto";

import type { UserRecord } from "firebase-admin/auth";

import { getMessagingConfig } from "@/config/messaging.server";
import type { RenderedMessage } from "@/features/notifications/email";
import { getChannelProvider } from "@/features/notifications/server/channels";
import { accountLanguage } from "@/features/users/server/language";
import { defaultLocale, type Locale } from "@/i18n/config";
import { translatorFor } from "@/i18n/dictionaries";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
import { UserFacingError } from "@/lib/errors";
import { countAgainstLimit, rateLimitRef, type RateRule } from "@/lib/rate-limit";

import { renderPasswordResetEmail, renderVerificationEmail } from "../email";
import { authRoutes, safeNextPath } from "../redirects";

/**
 * The emails an account needs before anything else works: confirming an
 * address and resetting a password. When this site can send email they go out
 * in its own design, with a link to its own page (/auth/action). When it can't,
 * Firebase's plain email is used instead, so nobody is locked out.
 *
 * These skip the saved delivery queue on purpose: the links are secrets, so
 * they are never stored or logged.
 */
function mailer() {
  const provider = getChannelProvider("email");
  const { publicUrl } = getMessagingConfig();
  return provider && publicUrl ? { provider, publicUrl } : null;
}
type Mailer = NonNullable<ReturnType<typeof mailer>>;

export const canSendAccountEmails = (): boolean => mailer() !== null;

const HOUR = 60 * 60_000;
const verificationLimits: RateRule[] = [
  { name: "hour", limit: 5, windowMs: HOUR },
  { name: "day", limit: 15, windowMs: 24 * HOUR },
];
/** Per inbox, so nobody can flood somebody else's. */
const resetLimits: RateRule[] = [
  { name: "hour", limit: 4, windowMs: HOUR },
  { name: "day", limit: 10, windowMs: 24 * HOUR },
];
/** Generous, because many people can share one mobile network address. */
const resetAddressLimits: RateRule[] = [
  { name: "hour", limit: 20, windowMs: HOUR },
  { name: "day", limit: 100, windowMs: 24 * HOUR },
];

const count = (action: string, key: string, rules: RateRule[], message: string) =>
  adminDb().runTransaction(async (tx) => {
    const ref = rateLimitRef(action, key);
    countAgainstLimit(tx, await tx.get(ref), rules, message);
  });
const hashed = (value: string) => createHash("sha256").update(value).digest("base64url").slice(0, 22);

/** This site's page for a link Firebase made. Only the one-time code is taken from it. */
export function accountLink(firebaseLink: string, publicUrl: string, mode: "verifyEmail" | "resetPassword", continuePath?: string, locale: Locale = defaultLocale): string {
  const code = new URL(firebaseLink).searchParams.get("oobCode");
  if (!code) throw new Error("Firebase's link has no code");
  const url = new URL(`${locale === defaultLocale ? "" : `/${locale}`}${authRoutes.authAction}`, publicUrl);
  url.searchParams.set("mode", mode);
  url.searchParams.set("oobCode", code);
  if (continuePath) url.searchParams.set("continueUrl", new URL(continuePath, publicUrl).href);
  return url.href;
}

/** True once the mail server has accepted the message. Never throws, so the caller can fall back. */
async function sendNow({ provider }: Mailer, to: string, make: () => Promise<RenderedMessage>): Promise<boolean> {
  try {
    const result = await provider.send({ id: `account-${randomUUID()}`, to, ...(await make()) });
    if (!result.ok) console.warn("[account email] not sent:", result.error);
    return result.ok;
  } catch (error) {
    console.error("[account email] failed", (error as { code?: string }).code ?? (error as Error).name);
    return false;
  }
}

/**
 * Sends the signed-in person a verification link, to the address on their own
 * sign-in record. False means nothing was sent and Firebase should send its own.
 */
export async function sendVerificationEmail(uid: string, next: string | null | undefined, locale: Locale = defaultLocale): Promise<boolean> {
  const mail = mailer();
  if (!mail) return false;
  const user = await adminAuth().getUser(uid);
  const { email } = user;
  if (!email) throw new UserFacingError("Add an email address to your account first.");
  if (user.emailVerified) throw new UserFacingError("Your email is already verified. Refresh this page to continue.");
  await count("verify-email", uid, verificationLimits, "We've sent you several emails already. Check your spam folder, or try again in an hour.");

  const path = safeNextPath(next);
  const back = path ? `${authRoutes.verifyEmail}?next=${encodeURIComponent(path)}` : authRoutes.verifyEmail;
  return sendNow(mail, email, async () =>
    renderVerificationEmail(
      user.displayName,
      accountLink(await adminAuth().generateEmailVerificationLink(email), mail.publicUrl, "verifyEmail", back, locale),
      await translatorFor(locale),
    ),
  );
}

/** Counted before looking the account up, so a refusal says nothing about whether it exists. */
export async function countPasswordReset(email: string, address: string | null): Promise<void> {
  if (address) await count("reset-from", hashed(address), resetAddressLimits, "Too many requests from your network. Try again in an hour.");
  await count("reset-to", hashed(email), resetLimits, "Several reset links were requested for this address. Check the inbox and spam folder, or try again in an hour.");
}

/**
 * Sends a password reset link if the account exists, in the account's language
 * or else the asker's. Run it after the response: how long it takes would
 * otherwise reveal whether it does.
 */
export async function sendPasswordReset(email: string, askedIn: Locale = defaultLocale): Promise<void> {
  const mail = mailer();
  let user: UserRecord;
  try {
    user = await adminAuth().getUserByEmail(email);
  } catch (error) {
    if ((error as { code?: string }).code === "auth/user-not-found") return;
    throw error;
  }
  if (user.disabled) return;
  const locale = (await accountLanguage(user.uid)) ?? askedIn;
  const sent =
    mail !== null &&
    (await sendNow(mail, email, async () =>
      renderPasswordResetEmail(
        user.displayName,
        accountLink(await adminAuth().generatePasswordResetLink(email), mail.publicUrl, "resetPassword", undefined, locale),
        await translatorFor(locale),
      ),
    ));
  if (!sent) await sendFirebaseReset(email);
}

/** Firebase's own reset email, the same request its browser library makes. */
async function sendFirebaseReset(email: string): Promise<void> {
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const api = emulator ? `http://${emulator}/identitytoolkit.googleapis.com` : "https://identitytoolkit.googleapis.com";
  const response = await fetch(`${api}/v1/accounts:sendOobCode?key=${process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? ""}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ requestType: "PASSWORD_RESET", email }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Firebase didn't send the reset email (HTTP ${response.status})`);
}
