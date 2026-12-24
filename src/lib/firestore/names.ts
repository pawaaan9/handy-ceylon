import "server-only";

import { adminDb } from "@/lib/firebase/admin";

/** Display names by uid for people in one account collection. Missing accounts are left out. */
export async function displayNames(collection: string, uids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(uids.filter((u): u is string => Boolean(u)))];
  if (unique.length === 0) return new Map();
  const db = adminDb();
  const snaps = await db.getAll(...unique.map((uid) => db.collection(collection).doc(uid)));
  return new Map(snaps.filter((s) => s.exists).map((s) => [s.id, String(s.get("displayName") ?? s.id)]));
}
