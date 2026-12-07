import "server-only";

import { FieldValue, type DocumentSnapshot, type Timestamp, type Transaction } from "firebase-admin/firestore";

import { adminDb } from "@/lib/firebase/admin";
import { collections, subcollections } from "@/lib/firestore/collections";
import type { NotificationDoc } from "@/lib/firestore/models";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import type { Page, PageRequest } from "@/lib/pagination";
import { UserFacingError } from "@/lib/errors";

/**
 * In-app notifications: notifications/{uid}/items/{id}. Written only by the
 * server, inside the same transaction as the event they describe, so a
 * notification exists exactly when its event happened. The owner may only
 * flip `read` (through markNotificationsRead or Security Rules).
 */
export type NotificationInput = Pick<NotificationDoc, "type" | "title" | "body" | "link"> & {
  requestId?: string | null;
};

export type NotificationView = Omit<NotificationInput, "requestId"> & { id: string; read: boolean; createdAt: string };

const items = (uid: string) =>
  adminDb().collection(collections.notifications).doc(uid).collection(subcollections.notificationItems);

/** Queue a notification as part of a transaction (call after all the transaction's reads). */
export function notify(tx: Transaction, uid: string, input: NotificationInput): void {
  tx.create(items(uid).doc(), {
    type: input.type,
    title: input.title,
    body: input.body,
    link: input.link,
    requestId: input.requestId ?? null,
    read: false,
    createdAt: FieldValue.serverTimestamp(),
  } satisfies Record<keyof NotificationDoc, unknown>);
}

/** Outside a transaction (e.g. after an Auth change). */
export async function notifyNow(uid: string, input: NotificationInput): Promise<void> {
  await items(uid).add({ ...input, requestId: input.requestId ?? null, read: false, createdAt: FieldValue.serverTimestamp() });
}

function toView(d: DocumentSnapshot): NotificationView {
  const n = d.data() as NotificationDoc;
  return {
    id: d.id,
    type: n.type,
    title: n.title,
    body: n.body,
    link: n.link,
    read: n.read === true,
    createdAt: ((n.createdAt as Timestamp | null)?.toDate() ?? new Date(0)).toISOString(),
  };
}

export async function listNotifications(uid: string, limit = 50): Promise<NotificationView[]> {
  const snap = await items(uid).orderBy("createdAt", "desc").limit(limit).get();
  return snap.docs.map(toView);
}

/** One page of the user's notifications, newest first. */
export async function listNotificationsPage(uid: string, page: PageRequest): Promise<Page<NotificationView>> {
  return scanPage({
    query: items(uid).orderBy("createdAt", "desc"),
    after: await resolveCursor(items(uid), page.after),
    keep: (docs) => docs.map(toView),
  });
}

/** The user's own notifications about one request (and its booking), newest first. */
export async function listRequestNotifications(uid: string, requestId: string, limit = 10): Promise<NotificationView[]> {
  // Equality only (no composite index); a request has few notifications per person.
  const snap = await items(uid).where("requestId", "==", requestId).limit(100).get();
  return snap.docs
    .map(toView)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

export async function countUnreadNotifications(uid: string): Promise<number> {
  const agg = await items(uid).where("read", "==", false).count().get();
  return agg.data().count;
}

/** Marks the caller's own notifications read: the given ids, or every unread one. */
export async function markNotificationsRead(uid: string, ids: string[] | "all"): Promise<number> {
  const db = adminDb();
  const refs =
    ids === "all"
      ? (await items(uid).where("read", "==", false).limit(400).get()).docs.map((d) => d.ref)
      : ids.map((id) => items(uid).doc(id));
  if (refs.length === 0) return 0;
  if (refs.length > 400) throw new UserFacingError("Too many notifications at once.");
  const batch = db.batch();
  // update() fails for ids that aren't the caller's, so nobody can touch another user's items.
  const existing = ids === "all" ? refs : (await db.getAll(...refs)).filter((s) => s.exists).map((s) => s.ref);
  for (const ref of existing) batch.update(ref, { read: true });
  await batch.commit();
  return existing.length;
}
