import { z } from "zod";

import { requestTranslator } from "@/i18n/request";
import { english } from "@/i18n/translate";

import { AuthError, UserFacingError } from "./errors";
import { TransitionError } from "./state-machine";

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/**
 * Wraps a Server Action body: validation, auth and domain errors become
 * structured results; unexpected errors are logged server-side only. The
 * messages are written in English and leave here in the person's language.
 */
export async function runAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    // Let Next.js redirect()/notFound() propagate.
    if (isNextControlFlow(error)) throw error;
    // Outside a request (a script or a test) there is no language to look up.
    const t = await requestTranslator().catch(() => english);
    if (error instanceof z.ZodError) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of error.issues) {
        const key = issue.path.join(".");
        if (key && !fieldErrors[key]) fieldErrors[key] = t.message(issue.message);
      }
      return { ok: false, error: t("Please correct the highlighted fields."), fieldErrors };
    }
    if (error instanceof UserFacingError) {
      const message = t.message(error.message);
      return { ok: false, error: message, fieldErrors: error.field ? { [error.field]: message } : undefined };
    }
    if (error instanceof AuthError || error instanceof TransitionError) {
      return { ok: false, error: t.message(error.message) };
    }
    console.error("[action] unexpected error", error);
    return { ok: false, error: t("Something went wrong. Please try again.") };
  }
}

function isNextControlFlow(error: unknown): boolean {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return (
    typeof digest === "string" &&
    (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_HTTP_ERROR_FALLBACK"))
  );
}
