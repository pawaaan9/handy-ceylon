import "server-only";

import type { UserRecord } from "firebase-admin/auth";
import { FieldValue, Timestamp, type DocumentData, type DocumentReference } from "firebase-admin/firestore";
import { after } from "next/server";

import { getMessagingConfig, readyChannels } from "@/config/messaging.server";
import { assertAdmin, type AdminActor } from "@/features/admin/server/actor";
import { accountLanguage } from "@/features/users/server/language";
import { defaultLocale } from "@/i18n/config";
import { translatorFor } from "@/i18n/dictionaries";
import { requestTranslator } from "@/i18n/request";
import { english } from "@/i18n/translate";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
import { collections, roleCollections } from "@/lib/firestore/collections";
import type { NotificationDeliveryDoc } from "@/lib/firestore/models";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import type { Page, PageRequest } from "@/lib/pagination";
import { UserFacingError } from "@/lib/errors";

import { renderEmail } from "../email";
import { isDeliverable, type DeliveryStatus, type NotificationType } from "../types";
import { channelAddress, getChannelProvider } from "./channels";
import type { SendResult } from "./channels/types";

/**
 * Email and other outside channels, sent through a saved queue
 * (notificationDeliveries). An entry is written in the same transaction as
 * its notification, and only when the channel can really send, so nothing is
 * lost if the server stops and nothing is sent for an event that rolled back.
 *
 * Each entry is tried right after the response (`after`). `after` is best
 * effort, so failed or missed entries are picked up by deliverDue: from the
 * scheduled endpoint, or at most once a minute alongside other sends.
 */
export const MAX_ATTEMPTS = 6;
const RETRY_MINUTES = [1, 5, 30, 120, 480];
/** Longer than any provider's own timeouts. */
export const LEASE_MS = 2 * 60_000;
/** An entry this overdue (channel switched off, no scheduler) would only confuse people. */
export const STALE_MS = 24 * 3_600_000;
const SWEEP_EVERY_MS = 60_000;

export const deliveriesRef = () => adminDb().collection(collections.notificationDeliveries);

/** The part of a transaction or batch that's needed to queue something. */
export type Writer = {
  create(ref: DocumentReference, data: DocumentData): unknown;
  set(ref: DocumentReference, data: DocumentData): unknown;
};

/** Queues a notification on every channel that is ready. Does nothing when none is. */
export function queueDeliveries(
  writer: Writer,
  recipientId: string,
  n: { type: NotificationType; title: string; body: string; link: string | null },
): void {
  if (!isDeliverable(n.type)) return;
  for (const channel of readyChannels()) {
    const ref = deliveriesRef().doc();
    writer.create(ref, {
      channel,
      recipientId,
      type: n.type,
      title: n.title,
      body: n.body,
      link: n.link,
      status: "queued",
      attempts: 0,
      nextAttemptAt: Timestamp.now(),
      provider: null,
      providerMessageId: null,
      lastError: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      sentAt: null,
    } satisfies Record<keyof NotificationDeliveryDoc, unknown>);
    deliverSoon(ref.id);
  }
}

let lastSweep = 0;

function deliverSoon(id: string): void {
  try {
    after(async () => {
      try {
        // Missing if the transaction was retried or rolled back: then there is nothing to send.
        await deliver(id);
        if (Date.now() - lastSweep > SWEEP_EVERY_MS) {
          lastSweep = Date.now();
          await deliverDue(10);
        }
      } catch (error) {
        console.error("[notifications] delivery failed", id, error);
      }
    });
  } catch {
    // Not inside a request (a script or test). The entry stays queued for deliverDue.
  }
}

async function lookUpUser(uid: string): Promise<UserRecord | null> {
  try {
    return await adminAuth().getUser(uid);
  } catch (error) {
    if ((error as { code?: string }).code === "auth/user-not-found") return null;
    throw error;
  }
}

/**
 * Tries one entry. Claiming it in a transaction means that however many
 * workers run, only one sends it. Returns its new status, or null when it
 * wasn't due, is held by another worker or its channel can't send.
 */
export async function deliver(id: string, now = Date.now()): Promise<DeliveryStatus | null> {
  const ref = deliveriesRef().doc(id);
  const channel = (await ref.get()).get("channel") as NotificationDeliveryDoc["channel"] | undefined;
  const provider = channel ? getChannelProvider(channel) : null;
  const publicUrl = getMessagingConfig().publicUrl;
  if (!provider || !publicUrl) return null;

  const claimed = await adminDb().runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data() as NotificationDeliveryDoc | undefined;
    if (!d || (d.status !== "queued" && d.status !== "sending") || d.nextAttemptAt.toMillis() > now) return null;
    const attempts = d.attempts + 1;
    tx.update(ref, {
      status: "sending",
      attempts,
      provider: provider.name,
      nextAttemptAt: Timestamp.fromMillis(now + LEASE_MS),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { ...d, attempts, overdueMs: now - d.nextAttemptAt.toMillis() };
  });
  if (!claimed) return null;

  const settle = (changes: Partial<Record<keyof NotificationDeliveryDoc, unknown>> & { status: DeliveryStatus }) =>
    adminDb().runTransaction(async (tx) => {
      const current = (await tx.get(ref)).data() as NotificationDeliveryDoc | undefined;
      // Someone else took over after the lease ran out: their result counts.
      if (current?.status !== "sending" || current.attempts !== claimed.attempts) return null;
      tx.update(ref, { ...changes, updatedAt: FieldValue.serverTimestamp() });
      return changes.status;
    });

  if (claimed.overdueMs > STALE_MS) {
    return settle({ status: "skipped", lastError: "It waited too long to still be useful." });
  }

  let result: SendResult;
  try {
    const address = channelAddress(provider.channel, await lookUpUser(claimed.recipientId));
    if ("skip" in address) return settle({ status: "skipped", lastError: address.skip });
    result = await provider.send({ id, to: address.to, ...renderEmail(claimed, publicUrl, await translatorFor((await accountLanguage(claimed.recipientId)) ?? defaultLocale)) });
  } catch (error) {
    console.error("[notifications] provider threw", provider.name, error);
    result = { ok: false, retryable: true, error: "Something went wrong while sending." };
  }

  if (result.ok) {
    return settle({
      status: "sent",
      providerMessageId: result.providerMessageId,
      lastError: null,
      sentAt: FieldValue.serverTimestamp(),
    });
  }
  console.warn("[notifications] not sent:", provider.name, id, result.error);
  if (!result.retryable || claimed.attempts >= MAX_ATTEMPTS) return settle({ status: "failed", lastError: result.error });
  const wait = RETRY_MINUTES[Math.min(claimed.attempts, RETRY_MINUTES.length) - 1] * 60_000;
  return settle({ status: "queued", lastError: result.error, nextAttemptAt: Timestamp.fromMillis(now + wait) });
}

export type SweepResult = { tried: number; sent: number; failed: number; retrying: number; skipped: number };

/** Sends whatever is due, oldest first, a few at a time. Safe to run in parallel. */
export async function deliverDue(limit = 50, now = Date.now()): Promise<SweepResult> {
  const result: SweepResult = { tried: 0, sent: 0, failed: 0, retrying: 0, skipped: 0 };
  if (readyChannels().length === 0) return result;
  const due = await deliveriesRef()
    .where("status", "in", ["queued", "sending"])
    .where("nextAttemptAt", "<=", Timestamp.fromMillis(now))
    .orderBy("nextAttemptAt")
    .limit(limit)
    .get();
  for (let i = 0; i < due.docs.length; i += 5) {
    const statuses = await Promise.all(
      due.docs.slice(i, i + 5).map((d) =>
        deliver(d.id, now).catch((error) => {
          console.error("[notifications] delivery failed", d.id, error);
          return null;
        }),
      ),
    );
    for (const status of statuses) {
      if (!status) continue;
      result.tried++;
      if (status === "sent") result.sent++;
      else if (status === "failed") result.failed++;
      else if (status === "skipped") result.skipped++;
      else result.retrying++;
    }
  }
  return result;
}

/** An administrator asks for one failed entry to be tried again, now. */
export async function retryDelivery(actor: AdminActor, id: string): Promise<DeliveryStatus | null> {
  assertAdmin(actor);
  const ref = deliveriesRef().doc(id);
  await adminDb().runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data() as NotificationDeliveryDoc | undefined;
    if (!d) throw new UserFacingError("This message could not be found.");
    if (getMessagingConfig().channels[d.channel].state !== "ready") {
      throw new UserFacingError("This channel isn't set up, so nothing can be sent.");
    }
    if (d.status !== "failed" && d.status !== "queued") {
      throw new UserFacingError("Only messages that failed or are waiting can be tried again.");
    }
    tx.update(ref, { status: "queued", attempts: 0, nextAttemptAt: Timestamp.now(), updatedAt: FieldValue.serverTimestamp() });
  });
  return deliver(id);
}

/** Sends a test email to the administrator's own verified address and reports what really happened. */
export async function sendTestEmail(actor: AdminActor): Promise<void> {
  assertAdmin(actor);
  const provider = getChannelProvider("email");
  const publicUrl = getMessagingConfig().publicUrl;
  if (!provider || !publicUrl) throw new UserFacingError("Email isn't set up, so nothing was sent.");
  const address = channelAddress("email", await lookUpUser(actor.uid));
  if ("skip" in address) throw new UserFacingError(`Nothing was sent. ${address.skip}`);
  const result = await provider.send({
    id: `test-${crypto.randomUUID()}`,
    to: address.to,
    ...renderEmail({ title: "Email is working", body: "This is a test from the admin panel.", link: "/admin/delivery" }, publicUrl, await requestTranslator().catch(() => english)),
  });
  if (!result.ok) throw new UserFacingError(`Nothing was sent. ${result.error}`);
}

// ── Admin reads ─────────────────────────────────────────────────────────────

export const deliveryFilters = ["all", "failed", "waiting", "sent", "skipped"] as const;
export type DeliveryFilter = (typeof deliveryFilters)[number];
const filterStatuses: Record<Exclude<DeliveryFilter, "all">, DeliveryStatus[]> = {
  failed: ["failed"],
  waiting: ["queued", "sending"],
  sent: ["sent"],
  skipped: ["skipped"],
};

export type DeliveryView = {
  id: string;
  channel: NotificationDeliveryDoc["channel"];
  recipientName: string;
  title: string;
  status: DeliveryStatus;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  nextAttemptAt: string | null;
};

/** One page of what was queued for outside channels, newest first. */
export async function listDeliveriesPage(actor: AdminActor, filter: DeliveryFilter, page: PageRequest): Promise<Page<DeliveryView>> {
  assertAdmin(actor);
  const query = filter === "all" ? deliveriesRef() : deliveriesRef().where("status", "in", filterStatuses[filter]);
  return scanPage({
    query: query.orderBy("createdAt", "desc"),
    after: await resolveCursor(deliveriesRef(), page.after),
    keep: async (docs) => {
      const entries = docs.map((d) => d.data() as NotificationDeliveryDoc);
      const names = await recipientNames(entries.map((d) => d.recipientId));
      return entries.map((d, i) => ({
        id: docs[i].id,
        channel: d.channel,
        recipientName: names.get(d.recipientId) ?? "Deleted account",
        title: d.title,
        status: d.status,
        attempts: d.attempts,
        lastError: d.lastError,
        createdAt: d.createdAt.toDate().toISOString(),
        nextAttemptAt: d.status === "queued" ? d.nextAttemptAt.toDate().toISOString() : null,
      }));
    },
  });
}

async function recipientNames(uids: string[]): Promise<Map<string, string>> {
  const db = adminDb();
  const refs = [...new Set(uids)].flatMap((uid) => Object.values(roleCollections).map((c) => db.collection(c).doc(uid)));
  if (refs.length === 0) return new Map();
  const snaps = await db.getAll(...refs);
  return new Map(snaps.filter((s) => s.exists).map((s) => [s.id, s.get("displayName") as string]));
}

export async function countDeliveries(actor: AdminActor): Promise<Record<Exclude<DeliveryFilter, "all">, number>> {
  assertAdmin(actor);
  const count = async (statuses: DeliveryStatus[]) =>
    (await deliveriesRef().where("status", "in", statuses).count().get()).data().count;
  const [failed, waiting, sent, skipped] = await Promise.all([
    count(filterStatuses.failed),
    count(filterStatuses.waiting),
    count(filterStatuses.sent),
    count(filterStatuses.skipped),
  ]);
  return { failed, waiting, sent, skipped };
}
