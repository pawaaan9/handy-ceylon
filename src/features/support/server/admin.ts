import "server-only";

import { FieldValue, type Query, type Transaction } from "firebase-admin/firestore";

import { assertAdmin, type AdminActor } from "@/features/admin/server/actor";
import { recordAudit } from "@/features/admin/server/audit";
import { iso, refs, technicianLinks } from "@/features/bookings/server/shared";
import { notify } from "@/features/notifications/server/notify";
import { adminDb } from "@/lib/firebase/admin";
import { collections } from "@/lib/firestore/collections";
import type { BookingDoc, RefundDoc, SupportCaseDoc, SupportNoteDoc } from "@/lib/firestore/models";
import { displayNames } from "@/lib/firestore/names";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import type { Page, PageRequest } from "@/lib/pagination";
import { UserFacingError } from "@/lib/errors";
import { keyedId } from "@/lib/keyed-id";

import type { AdminCaseView, AdminReplyInput, CaseSummaryView, InternalNoteInput, InternalNoteView, ResolveCaseInput } from "../schemas";
import { caseResolutionLabels, caseStatusLabels, openCaseStatuses, type CaseStatus, type SupportCategory } from "../types";
import {
  aboutCase,
  addCaseEvent,
  adminCaseLink,
  addInternalNote,
  caseEvents,
  caseInternal,
  caseRef,
  casesRef,
  changeCaseStatus,
  customerCaseLink,
  resolveCaseRecord,
} from "./records";
import { CASE_NOT_FOUND, readCaseView, toCaseSummary } from "./repository";

/**
 * How administrators work a case: take it, write to the people in it, keep
 * private notes, and record the outcome. Resolving a case never moves money:
 * "refunded" and "price reduced" can only be recorded once that has happened.
 */
async function requireCase(tx: Transaction, caseId: string): Promise<SupportCaseDoc> {
  const found = (await tx.get(caseRef(caseId))).data() as SupportCaseDoc | undefined;
  if (!found) throw new UserFacingError(CASE_NOT_FOUND);
  return found;
}

/** Tells the customer — and, when it's about completion, the technician. */
function notifyParties(tx: Transaction, caseId: string, c: SupportCaseDoc, title: string, body: string) {
  const about = aboutCase(caseId, c.requestId);
  notify(tx, c.customerId, { type: "support", title, body, link: customerCaseLink(caseId), ...about });
  if (c.kind === "completion_dispute") {
    notify(tx, c.technicianId, { type: "support", title, body, link: technicianLinks.job(c.bookingId), ...about });
  }
}

const auditTarget = (caseId: string, c: SupportCaseDoc) => ({ type: "support_case" as const, id: caseId, label: c.title, link: adminCaseLink(caseId) });

/** Takes the case, so the others know who is on it and replies reach them. */
export async function takeCase(actor: AdminActor, caseId: string): Promise<void> {
  assertAdmin(actor);
  await adminDb().runTransaction(async (tx) => {
    const found = await requireCase(tx, caseId);
    if (found.assignedTo === actor.uid) return;
    if (found.status === "resolved") throw new UserFacingError("This case is already resolved.");
    if (found.status === "open") {
      changeCaseStatus(tx, caseId, found, "investigating", { uid: actor.uid, role: "admin" });
      addCaseEvent(tx, caseId, { uid: actor.uid, role: "admin" }, { type: "status", from: "open", to: "investigating" });
    }
    tx.update(caseRef(caseId), { assignedTo: actor.uid, updatedAt: FieldValue.serverTimestamp() });
    addInternalNote(tx, caseId, actor.uid, "assigned", found.assignedTo ? "Took over the case" : "Took the case");
  });
}

/** Writes to the people in the case and says what happens next. */
export async function replyAsAdmin(actor: AdminActor, input: AdminReplyInput): Promise<void> {
  assertAdmin(actor);
  const { caseId, next } = input;
  const eventId = keyedId(`case-reply:${caseId}:${actor.uid}`, input.submissionKey);
  await adminDb().runTransaction(async (tx) => {
    const found = await requireCase(tx, caseId);
    if ((await tx.get(caseEvents(caseId).doc(eventId))).exists) return;
    if (found.status === "resolved") throw new UserFacingError("This case is resolved. Reopen it to write again.");
    const admin = { uid: actor.uid, role: "admin" as const };
    changeCaseStatus(tx, caseId, found, next, admin);
    if (!found.assignedTo) tx.update(caseRef(caseId), { assignedTo: actor.uid });
    addCaseEvent(tx, caseId, admin, { type: "message", body: input.body, from: found.status, to: next }, eventId);
    notifyParties(tx, caseId, found, next === "waiting_for_customer" ? "Handy Ceylon has a question about your case" : "Handy Ceylon replied to your case", input.body.slice(0, 200));
  });
}

/** A note only administrators can ever read. */
export async function addNote(actor: AdminActor, input: InternalNoteInput): Promise<void> {
  assertAdmin(actor);
  const noteId = keyedId(`case-note:${input.caseId}:${actor.uid}`, input.submissionKey);
  await adminDb().runTransaction(async (tx) => {
    await requireCase(tx, input.caseId);
    if ((await tx.get(caseInternal(input.caseId).doc(noteId))).exists) return;
    addInternalNote(tx, input.caseId, actor.uid, "note", input.body, noteId);
  });
}

export async function resolveCase(actor: AdminActor, input: ResolveCaseInput): Promise<void> {
  assertAdmin(actor);
  const { caseId, resolution, note } = input;
  await adminDb().runTransaction(async (tx) => {
    const found = await requireCase(tx, caseId);
    if (found.status === "resolved") {
      if (found.resolution === resolution && found.resolutionNote === note) return; // a retry
      throw new UserFacingError("This case is already resolved. Reopen it to change the outcome.");
    }
    const [bookingSnap, refundsSnap, reduced] = await Promise.all([
      tx.get(refs.booking(found.bookingId)),
      tx.get(adminDb().collection(collections.refunds).where("caseId", "==", caseId)),
      tx.get(caseInternal(caseId).where("type", "==", "adjustment").limit(1)),
    ]);
    const booking = bookingSnap.data() as BookingDoc | undefined;
    if (found.kind === "completion_dispute" && booking?.status === "completion_disputed" && booking.disputeCaseId === caseId) {
      throw new UserFacingError("Decide what happens to the job first. This case closes with that decision, or after it.");
    }
    const refunds = refundsSnap.docs.map((d) => d.data() as RefundDoc);
    if (refunds.some((r) => r.status === "processing" || r.status === "needs_review")) {
      throw new UserFacingError("A refund for this case isn't confirmed yet. Record its result on the payment page first.");
    }
    if (resolution === "refunded" && !refunds.some((r) => r.status === "completed")) {
      throw new UserFacingError("No confirmed refund is linked to this case. Issue one first, or choose another outcome.", "resolution");
    }
    if (resolution === "price_reduced" && reduced.empty) {
      throw new UserFacingError("The price hasn't been reduced from this case. Do that first, or choose another outcome.", "resolution");
    }
    resolveCaseRecord(tx, caseId, found, { uid: actor.uid, role: "admin" }, resolution, note);
    if (!found.assignedTo) tx.update(caseRef(caseId), { assignedTo: actor.uid });
    recordAudit(tx, actor, {
      action: "case_resolved",
      target: auditTarget(caseId, found),
      reason: note,
      changes: [
        { field: "Status", from: caseStatusLabels[found.status], to: caseStatusLabels.resolved },
        { field: "Outcome", from: null, to: caseResolutionLabels[resolution] },
      ],
    });
    notifyParties(tx, caseId, found, `Your case is resolved: ${caseResolutionLabels[resolution].toLowerCase()}`, note);
  });
}

export async function reopenCase(actor: AdminActor, input: { caseId: string; reason: string }): Promise<void> {
  assertAdmin(actor);
  await adminDb().runTransaction(async (tx) => {
    const found = await requireCase(tx, input.caseId);
    if (found.status !== "resolved") return;
    const admin = { uid: actor.uid, role: "admin" as const };
    changeCaseStatus(tx, input.caseId, found, "investigating", admin);
    tx.update(caseRef(input.caseId), { assignedTo: actor.uid, resolution: null, resolutionNote: null, resolvedBy: null, resolvedAt: null });
    addCaseEvent(tx, input.caseId, admin, { type: "reopened", from: "resolved", to: "investigating", body: input.reason });
    // The outcome it had is cleared above, so the log keeps it.
    recordAudit(tx, actor, {
      action: "case_reopened",
      target: auditTarget(input.caseId, found),
      reason: input.reason,
      changes: [
        { field: "Outcome", from: found.resolution ? caseResolutionLabels[found.resolution] : null, to: null },
        { field: "Outcome note", from: found.resolutionNote, to: null },
      ],
    });
    notifyParties(tx, input.caseId, found, "Your case was reopened", input.reason);
  });
}

// ── Reads ───────────────────────────────────────────────────────────────────

export type AdminCaseFilters = { group: "open" | "mine" | "resolved"; category: SupportCategory | null };
export type AdminCaseRow = CaseSummaryView & { assignedToName: string | null };

export async function listCasesPage(actor: AdminActor, filters: AdminCaseFilters, page: PageRequest): Promise<Page<AdminCaseRow>> {
  assertAdmin(actor);
  const statuses: readonly CaseStatus[] = filters.group === "resolved" ? ["resolved"] : openCaseStatuses;
  let query: Query = casesRef().where("status", "in", [...statuses]);
  if (filters.group === "mine") query = query.where("assignedTo", "==", actor.uid);
  return scanPage({
    query: query.orderBy("updatedAt", "desc"),
    after: await resolveCursor(casesRef(), page.after),
    batchSize: filters.category ? 60 : undefined,
    keep: async (docs) => {
      const cases = docs.map((d) => ({ id: d.id, c: d.data() as SupportCaseDoc }));
      const admins = await displayNames(collections.admins, cases.map(({ c }) => c.assignedTo));
      return cases.map(({ id, c }) =>
        filters.category && c.category !== filters.category
          ? null
          : { ...toCaseSummary(id, c), assignedToName: c.assignedTo ? (admins.get(c.assignedTo) ?? "Unknown") : null },
      );
    },
  });
}

/** Cases an administrator still has to act on. */
export async function countOpenCases(actor: AdminActor): Promise<number> {
  assertAdmin(actor);
  return (await casesRef().where("status", "in", ["open", "investigating"]).count().get()).data().count;
}

/** Every case about one job, for its admin pages. */
export async function listBookingCases(actor: AdminActor, bookingId: string): Promise<CaseSummaryView[]> {
  assertAdmin(actor);
  const snap = await casesRef().where("bookingId", "==", bookingId).limit(50).get();
  return snap.docs.map((d) => toCaseSummary(d.id, d.data() as SupportCaseDoc)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** The whole case, including what the customer and technician never receive. */
export async function getAdminCase(actor: AdminActor, caseId: string): Promise<AdminCaseView | null> {
  assertAdmin(actor);
  const found = (await caseRef(caseId).get()).data() as SupportCaseDoc | undefined;
  if (!found) return null;
  const [view, internal, customers, technicians] = await Promise.all([
    readCaseView(actor, caseId, found),
    caseInternal(caseId).orderBy("at", "desc").get(),
    displayNames(collections.customers, [found.customerId]),
    displayNames(collections.technicians, [found.technicianId]),
  ]);
  const notes = internal.docs.map((d) => ({ id: d.id, n: d.data() as SupportNoteDoc }));
  const admins = await displayNames(collections.admins, [found.assignedTo, ...notes.map(({ n }) => n.adminId)]);
  return {
    ...view,
    customer: { uid: found.customerId, name: customers.get(found.customerId) ?? "Customer" },
    technician: { uid: found.technicianId, name: technicians.get(found.technicianId) ?? "Technician" },
    assignedTo: found.assignedTo ? { uid: found.assignedTo, name: admins.get(found.assignedTo) ?? "Unknown" } : null,
    internal: notes.map(({ id, n }): InternalNoteView => ({ id, type: n.type, adminName: admins.get(n.adminId) ?? "Unknown", body: n.body, at: iso(n.at)! })),
  };
}
