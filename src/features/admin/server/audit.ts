import "server-only";

import { FieldValue, type Query, type Timestamp, type Transaction, type WriteBatch } from "firebase-admin/firestore";

import { adminDb } from "@/lib/firebase/admin";
import { collections } from "@/lib/firestore/collections";
import type { AuditEntryDoc } from "@/lib/firestore/models";
import { displayNames } from "@/lib/firestore/names";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import type { Page, PageRequest } from "@/lib/pagination";

import { auditActionGroup, type AuditAction, type AuditChange, type AuditFilters, type AuditTargetType } from "../audit";
import { adminLinks } from "../links";
import { assertAdmin, type AdminActor } from "./actor";

/**
 * The record of what administrators did. An entry is created in the same
 * transaction as the action, so neither can exist without the other. Nothing
 * in the app updates or deletes entries, and Security Rules give no browser —
 * an administrator's included — any access to them.
 */
const auditRef = () => adminDb().collection(collections.adminAuditLog);

export type AuditInput = {
  action: AuditAction;
  target: { type: AuditTargetType; id: string; label: string; link: string | null };
  reason?: string | null;
  changes?: AuditChange[];
};

/** A job as the target of an entry; money decisions link to its payment page. */
export const jobTarget = (bookingId: string, title: string, page: "job" | "payment" = "job") => ({
  type: "booking" as const,
  id: bookingId,
  label: title,
  link: adminLinks[page](bookingId),
});

const toDoc = (actor: AdminActor, { action, target, reason, changes }: AuditInput) =>
  ({
    actorId: actor.uid,
    action,
    targetType: target.type,
    targetId: target.id,
    targetLabel: target.label,
    link: target.link,
    reason: reason || null,
    changes: changes ?? [],
    at: FieldValue.serverTimestamp(),
  }) satisfies Record<keyof AuditEntryDoc, unknown>;

/** Write-only: call after the transaction's reads. */
export function recordAudit(tx: Transaction | WriteBatch, actor: AdminActor, input: AuditInput): void {
  assertAdmin(actor);
  tx.create(auditRef().doc(), toDoc(actor, input));
}

/** For looking at something private: call it first, so nothing is shown unless it was recorded. */
export async function recordAuditNow(actor: AdminActor, input: AuditInput): Promise<void> {
  assertAdmin(actor);
  await auditRef().doc().create(toDoc(actor, input));
}

export type AuditView = {
  id: string;
  action: AuditAction;
  actorId: string;
  actorName: string;
  targetType: AuditTargetType;
  targetId: string;
  targetLabel: string;
  link: string | null;
  reason: string | null;
  changes: AuditChange[];
  at: string;
};

async function toViews(entries: { id: string; e: AuditEntryDoc }[]): Promise<AuditView[]> {
  const names = await displayNames(collections.admins, entries.map(({ e }) => e.actorId));
  return entries.map(({ id, e }) => ({
    id,
    action: e.action,
    actorId: e.actorId,
    actorName: names.get(e.actorId) ?? (e.actorId === "grant-admin-script" ? "Server script" : `Former administrator (${e.actorId})`),
    targetType: e.targetType,
    targetId: e.targetId,
    targetLabel: e.targetLabel,
    link: e.link,
    reason: e.reason,
    changes: e.changes ?? [],
    at: (e.at as unknown as Timestamp).toDate().toISOString(),
  }));
}

/** The log, newest first. Looking for one record uses its index; the other filters apply while reading. */
export async function listAuditPage(actor: AdminActor, filters: AuditFilters, page: PageRequest, pageSize?: number): Promise<Page<AuditView>> {
  assertAdmin(actor);
  const query: Query = filters.target ? auditRef().where("targetId", "==", filters.target) : auditRef();
  return scanPage({
    query: query.orderBy("at", "desc"),
    after: await resolveCursor(auditRef(), page.after),
    pageSize,
    batchSize: filters.group || filters.adminId ? 60 : undefined,
    keep: async (docs) => {
      const kept = docs.map((d) => {
        const e = d.data() as AuditEntryDoc;
        const fits = (!filters.group || auditActionGroup(e.action) === filters.group) && (!filters.adminId || e.actorId === filters.adminId);
        return fits ? { id: d.id, e } : null;
      });
      const views = new Map((await toViews(kept.filter((k) => k !== null))).map((v) => [v.id, v]));
      return kept.map((k) => (k ? (views.get(k.id) ?? null) : null));
    },
  });
}

/** What administrators did to one record (or up to 30 that belong together), newest first, for its own page. */
export async function listAuditFor(actor: AdminActor, target: string | string[], limit = 50): Promise<AuditView[]> {
  assertAdmin(actor);
  const ids = [target].flat().slice(0, 30);
  const snap = await auditRef().where("targetId", "in", ids).orderBy("at", "desc").limit(limit).get();
  return toViews(snap.docs.map((d) => ({ id: d.id, e: d.data() as AuditEntryDoc })));
}

/** Everyone who is an administrator now, to filter by. */
export async function listAdministrators(actor: AdminActor): Promise<{ uid: string; name: string }[]> {
  assertAdmin(actor);
  const snap = await adminDb().collection(collections.admins).select("displayName").limit(200).get();
  return snap.docs.map((d) => ({ uid: d.id, name: String(d.get("displayName") ?? d.id) })).sort((a, b) => a.name.localeCompare(b.name));
}
