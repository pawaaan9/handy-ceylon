import "server-only";

import type { UserRole } from "@/features/auth/roles";
import { AuthError } from "@/lib/errors";

/**
 * Admin reads check the caller themselves rather than trusting that the page
 * did: any server code that reaches them with another role is refused.
 */
export type AdminActor = { uid: string; role: UserRole | null };

export function assertAdmin(actor: AdminActor): void {
  if (actor.role !== "admin") throw new AuthError("Only administrators can view this.", 403);
}
