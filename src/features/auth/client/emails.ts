"use client";

import { sendEmailVerification, sendPasswordResetEmail, type User } from "firebase/auth";

import type { ActionResult } from "@/lib/action-result";
import { getFirebaseClient } from "@/lib/firebase/client";

import { authRoutes } from "../redirects";
import { requestPasswordResetAction, requestVerificationEmailAction } from "../server/actions";
import { continueUrl } from "./session";

/** No connection to this site: nothing was sent, so say so. */
const unreachable = () => ({ ok: false as const, error: "We couldn't reach Handy Ceylon. Check your connection and try again." });

/**
 * Asks this site to send its own email first. If it isn't set up to, or the
 * mail server refuses, Firebase sends its plain one. An error result means
 * nothing was sent and says why.
 */
export async function sendVerification(user: User, next: string | null | undefined): Promise<ActionResult> {
  const result = await requestVerificationEmailAction({ next }).catch(unreachable);
  if (!result.ok) return result;
  if (!result.data.sent) {
    const path = next ? `${authRoutes.verifyEmail}?next=${encodeURIComponent(next)}` : authRoutes.verifyEmail;
    await sendEmailVerification(user, { url: continueUrl(path) });
  }
  return { ok: true, data: undefined };
}

export async function sendPasswordResetLink(email: string): Promise<ActionResult> {
  const result = await requestPasswordResetAction({ email }).catch(unreachable);
  if (!result.ok) return result;
  if (!result.data.accepted) await sendPasswordResetEmail(getFirebaseClient().auth, email, { url: continueUrl(authRoutes.login) });
  return { ok: true, data: undefined };
}
