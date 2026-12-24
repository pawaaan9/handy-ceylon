import "server-only";

import { createHash } from "node:crypto";

/** The same scope and submission key always give the same document id, so a retried submit saves once. */
export const keyedId = (scope: string, submissionKey: string): string =>
  createHash("sha256").update(`${scope}:${submissionKey}`).digest("base64url").slice(0, 24);
