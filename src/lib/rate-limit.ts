import "server-only";

import { FieldValue, type DocumentReference, type DocumentSnapshot, type Transaction } from "firebase-admin/firestore";

import { adminDb } from "@/lib/firebase/admin";
import { collections } from "@/lib/firestore/collections";
import type { RateLimitDoc } from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";

export type RateRule = { name: string; limit: number; windowMs: number };

/** One counter document per person and action. Read it with the transaction's other reads. */
export const rateLimitRef = (action: string, uid: string): DocumentReference =>
  adminDb().collection(collections.rateLimits).doc(`${action}_${uid}`);

/**
 * Counts one use in each fixed window, or throws when a window is full. It
 * runs in the action's own transaction, so parallel requests can't slip past
 * the limit and a use is counted only if the action succeeds. Write-only:
 * call after the transaction's reads.
 */
export function countAgainstLimit(
  tx: Transaction,
  snap: DocumentSnapshot,
  rules: readonly RateRule[],
  message: string,
  now = Date.now(),
): void {
  const saved = (snap.data() as RateLimitDoc | undefined)?.windows ?? {};
  const windows: RateLimitDoc["windows"] = {};
  for (const rule of rules) {
    const current = saved[rule.name];
    const active = current && now - current.startedAt < rule.windowMs;
    if (active && current.count >= rule.limit) throw new UserFacingError(message);
    windows[rule.name] = active ? { startedAt: current.startedAt, count: current.count + 1 } : { startedAt: now, count: 1 };
  }
  // Firestore deletes the counter some time after this, once no window can still be open (firestore.indexes.json).
  const expiresAt = new Date(now + Math.max(...rules.map((r) => r.windowMs)));
  tx.set(snap.ref, { windows, updatedAt: FieldValue.serverTimestamp(), expiresAt });
}
