import "server-only";

import { createHash } from "node:crypto";

import { FieldValue, type DocumentReference, type DocumentSnapshot, type Timestamp } from "firebase-admin/firestore";

import { adminDb } from "@/lib/firebase/admin";
import { collections, subcollections } from "@/lib/firestore/collections";
import type { NotificationDoc } from "@/lib/firestore/models";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import type { Page, PageRequest } from "@/lib/pagination";

import type { NotificationEntity, NotificationType } from "../types";
import { queueDeliveries, type Writer } from "./deliveries";

/**
 * In-app notifications: notifications/{uid}/items/{id}. Written only by the
 * server, inside the same transaction as the event they describe. The event's
 * own state check makes a repeated request a no-op, so it can't notify twice.
 * Email and other channels are queued in the same write when configured.
 */
export type NotificationInput = {
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  /** The record this is about. */
  entity: NotificationEntity;
  /** The service request it belongs to, if any, so its page can list related updates. */
  requestId?: string | null;
  /** Keep it inside the app even when email is configured (frequent or minor updates). */
  inAppOnly?: boolean;
};

export type NotificationView = {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  read: boolean;
  createdAt: string;
};

export const notificationItems = (uid: string) =>
  adminDb().collection(collections.notifications).doc(uid).collection(subcollections.notificationItems);

const keyedId = (key: string) => createHash("sha256").update(key).digest("base64url").slice(0, 28);

const toDoc = (uid: string, input: NotificationInput, count: number) =>
  ({
    recipientId: uid,
    type: input.type,
    title: input.title,
    body: input.body,
    link: input.link,
    entityType: input.entity.type,
    entityId: input.entity.id,
    requestId: input.requestId ?? null,
    count,
    read: false,
    readAt: null,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  }) satisfies Record<keyof NotificationDoc, unknown>;

/** Queue a notification as part of a transaction (call after all the transaction's reads). */
export function notify(tx: Writer, uid: string, input: NotificationInput): void {
  tx.create(notificationItems(uid).doc(), toDoc(uid, input, 1));
  if (!input.inAppOnly) queueDeliveries(tx, uid, input);
}

/** The single notification that stands for a running topic, such as one conversation's messages. */
export const topicNotificationRef = (uid: string, topic: string): DocumentReference =>
  notificationItems(uid).doc(keyedId(topic));

/**
 * Replaces a topic's notification with its latest state, unread and at the
 * top, instead of adding another. In-app only. `count` is how many unread
 * events it now stands for.
 */
export function notifyTopic(tx: Writer, uid: string, topic: string, input: NotificationInput, count = 1): void {
  tx.set(topicNotificationRef(uid, topic), toDoc(uid, input, count));
}

/**
 * Outside a transaction, for events that can be reported more than once: the
 * same key reaches the same person only once. Returns false for a repeat.
 */
export async function notifyOnce(uid: string, eventKey: string, input: NotificationInput): Promise<boolean> {
  const batch = adminDb().batch();
  batch.create(notificationItems(uid).doc(keyedId(eventKey)), toDoc(uid, input, 1));
  if (!input.inAppOnly) queueDeliveries(batch, uid, input);
  try {
    await batch.commit();
    return true;
  } catch (error) {
    if ((error as { code?: unknown }).code === 6) return false; // ALREADY_EXISTS
    throw error;
  }
}

/**
 * Tells every active administrator, once per event key. Never fails the
 * action it follows: the admin pages list the same work anyway.
 */
export async function notifyAdmins(eventKey: string, input: NotificationInput): Promise<void> {
  try {
    const admins = await adminDb().collection(collections.admins).where("accountStatus", "==", "active").limit(50).get();
    await Promise.all(admins.docs.map((d) => notifyOnce(d.id, eventKey, input)));
  } catch (error) {
    console.error("[notifications] administrators were not notified", input.type, error);
  }
}

// ── Reads ───────────────────────────────────────────────────────────────────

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
  const snap = await notificationItems(uid).orderBy("createdAt", "desc").limit(limit).get();
  return snap.docs.map(toView);
}

/** One page of the user's notifications, newest first. */
export async function listNotificationsPage(uid: string, page: PageRequest): Promise<Page<NotificationView>> {
  return scanPage({
    query: notificationItems(uid).orderBy("createdAt", "desc"),
    after: await resolveCursor(notificationItems(uid), page.after),
    keep: (docs) => docs.map(toView),
  });
}

/** The user's own notifications about one request (and its booking), newest first. */
export async function listRequestNotifications(uid: string, requestId: string, limit = 10): Promise<NotificationView[]> {
  // Equality only (no composite index); a request has few notifications per person.
  const snap = await notificationItems(uid).where("requestId", "==", requestId).limit(100).get();
  return snap.docs
    .map(toView)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

export async function countUnreadNotifications(uid: string): Promise<number> {
  const agg = await notificationItems(uid).where("read", "==", false).count().get();
  return agg.data().count;
}

// ── Read status ─────────────────────────────────────────────────────────────

const markedRead = () => ({ read: true, readAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
const MARK_BATCH = 400;

/**
 * Marks the caller's own notifications read: the given ids, or every unread
 * one. Ids are looked up under the caller's own folder, so another person's
 * notification is simply not found.
 */
export async function markNotificationsRead(uid: string, ids: string[] | "all"): Promise<number> {
  const db = adminDb();
  if (ids !== "all") {
    if (ids.length === 0) return 0;
    const snaps = await db.getAll(...ids.slice(0, MARK_BATCH).map((id) => notificationItems(uid).doc(id)));
    const unread = snaps.filter((s) => s.exists && s.get("read") !== true);
    if (unread.length === 0) return 0;
    const batch = db.batch();
    for (const snap of unread) batch.update(snap.ref, markedRead());
    await batch.commit();
    return unread.length;
  }
  let updated = 0;
  // Bounded, in case new ones keep arriving while this runs.
  for (let round = 0; round < 25; round++) {
    const snap = await notificationItems(uid).where("read", "==", false).limit(MARK_BATCH).get();
    if (snap.empty) break;
    const batch = db.batch();
    for (const d of snap.docs) batch.update(d.ref, markedRead());
    await batch.commit();
    updated += snap.size;
    if (snap.size < MARK_BATCH) break;
  }
  return updated;
}

/** Someone opened a topic (e.g. a conversation), so its notification is no longer news. */
export async function markTopicRead(uid: string, topic: string): Promise<boolean> {
  const ref = topicNotificationRef(uid, topic);
  return adminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.get("read") === true) return false;
    tx.update(ref, markedRead());
    return true;
  });
}
