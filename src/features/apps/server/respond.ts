import "server-only";

import { getCurrentUser, type CurrentUser } from "@/features/auth/server/dal";
import type { UserRole } from "@/features/auth/roles";
import { requestTranslator } from "@/i18n/request";
import { runAction, type ActionResult } from "@/lib/action-result";

/** Why a request got no answer, for the app to act on. The message is already in the person's language. */
export type Refusal = "signed_out" | "wrong_role" | "not_found" | "too_large" | "invalid";
const statusOf: Record<Refusal, number> = { signed_out: 401, wrong_role: 403, not_found: 404, too_large: 413, invalid: 400 };
const messageOf: Record<Refusal, string> = {
  signed_out: "Your session has expired. Please log in again.",
  wrong_role: "You do not have permission to perform this action.",
  not_found: "This page could not be found.",
  too_large: "That's too much to send at once.",
  invalid: "Something went wrong. Please try again.",
};

/** People's own data: nothing between the server and the app may keep a copy. */
const PRIVATE = { "Cache-Control": "private, no-store" };

export async function refuse(code: Refusal): Promise<Response> {
  const t = await requestTranslator();
  return Response.json({ ok: false, code, error: t(messageOf[code]) }, { status: statusOf[code], headers: PRIVATE });
}

/** Thrown while reading something that isn't there, or that isn't this person's: the two look the same. */
export class NotFound extends Error {}

export type AppRole = Exclude<UserRole, "admin">;
/** "anyone": no account needed. "signed-in": signed in, but may not have finished signing up. */
export type Access = "anyone" | "signed-in" | readonly AppRole[];

/** Null when this person may go on, or the answer that turns them away. */
export async function turnAway(access: Access): Promise<Response | null> {
  if (access === "anyone") return null;
  const user = await getCurrentUser();
  if (!user) return refuse("signed_out");
  // Administrators work on the website only.
  if (user.role === "admin") return refuse("wrong_role");
  if (access === "signed-in") return null;
  return user.role && access.includes(user.role) ? null : refuse("wrong_role");
}

/** The person asking, after `turnAway` let them through. */
export async function caller(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new Error("asked who is calling before checking");
  return user;
}

/** Runs one action or read and sends what came of it. */
export async function respond<T>(work: () => Promise<ActionResult<T>>, headers: Record<string, string> = PRIVATE): Promise<Response> {
  const result = await work();
  return Response.json(result.ok ? { ok: true, data: result.data ?? null } : result, { status: result.ok ? 200 : 400, headers: result.ok ? headers : PRIVATE });
}

export async function respondWith<T>(read: () => Promise<T>, headers?: Record<string, string>): Promise<Response> {
  let missing = false;
  const result = await respond(
    () =>
      runAction(async () => {
        try {
          return await read();
        } catch (error) {
          if (!(error instanceof NotFound)) throw error;
          missing = true;
          return null;
        }
      }),
    headers,
  );
  return missing ? refuse("not_found") : result;
}
