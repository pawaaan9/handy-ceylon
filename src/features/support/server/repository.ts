import "server-only";

import { FieldValue } from "firebase-admin/firestore";

import { saveWithUploads } from "@/features/attachments/server/store";
import type { CurrentUser } from "@/features/auth/server/dal";
import { iso, refs, requireParticipant, technicianLinks } from "@/features/bookings/server/shared";
import { notify, notifyAdmins } from "@/features/notifications/server/notify";
import { adminDb } from "@/lib/firebase/admin";
import { storagePaths } from "@/lib/firestore/collections";
import type { BookingDoc, StoredFile, SupportCaseDoc, SupportEventDoc } from "@/lib/firestore/models";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import type { Page, PageRequest } from "@/lib/pagination";
import { UserFacingError } from "@/lib/errors";
import { keyedId } from "@/lib/keyed-id";
import { countAgainstLimit, rateLimitRef } from "@/lib/rate-limit";

import type { CaseEventView, CaseSummaryView, CaseView, OpenCaseInput, ReplyInput } from "../schemas";
import { supportCategoryLabels, supportLimits } from "../types";
import {
  aboutCase,
  addCaseEvent,
  adminCaseLink,
  caseEvents,
  caseRef,
  casesRef,
  changeCaseStatus,
  createCase,
  customerCaseLink,
  resolveCaseRecord,
  type CaseActor,
} from "./records";

/**
 * Support cases as customers and technicians use them. A report is between
 * the customer and Handy Ceylon; only a disagreement about completion is
 * shared with the technician. Opening a case never moves money or changes the
 * job. Administrators' side: admin.ts.
 */
export const CASE_NOT_FOUND = "This case could not be found.";

/** Who may open a case. Internal notes are never part of what this unlocks. */
export function canSeeCase(viewer: { uid: string; role: CurrentUser["role"] }, c: SupportCaseDoc): boolean {
  if (viewer.role === "admin") return true;
  if (viewer.role === "customer") return c.customerId === viewer.uid;
  return viewer.role === "technician" && c.kind === "completion_dispute" && c.technicianId === viewer.uid;
}

// ── Customers ───────────────────────────────────────────────────────────────

/** Reports a problem with one of the customer's own bookings. */
export async function openCase(customerUid: string, input: OpenCaseInput): Promise<{ id: string }> {
  const id = keyedId(`case:${customerUid}`, input.submissionKey);
  const eventId = keyedId(`case-entry:${customerUid}`, input.submissionKey);
  const actor = { uid: customerUid, role: "customer" as const };
  const { title } = requireParticipant((await refs.booking(input.bookingId).get()).data() as BookingDoc | undefined, actor).summary;
  if ((await caseRef(id).get()).exists) return { id };

  await saveWithUploads({
    uploads: input.attachments,
    draftPrefix: storagePaths.evidenceDraftPrefix(customerUid, input.submissionKey),
    mediaPrefix: storagePaths.supportMediaPrefix(eventId),
    isSaved: async () => (await caseRef(id).get()).exists,
    save: (files) =>
      adminDb().runTransaction(async (tx) => {
        const [bookingSnap, existing, usage] = await tx.getAll(refs.booking(input.bookingId), caseRef(id), rateLimitRef("support", customerUid));
        const booking = requireParticipant(bookingSnap.data() as BookingDoc | undefined, actor);
        if (existing.exists) return;
        countAgainstLimit(tx, usage, supportLimits.cases, "You've opened several cases today. Add to one of those, or try again tomorrow.");
        createCase(tx, id, eventId, {
          kind: "report",
          category: input.category,
          description: input.description,
          attachments: files,
          bookingId: input.bookingId,
          booking,
        });
      }),
  });
  await notifyAdmins(`support-case:${id}`, {
    type: "admin_alert",
    title: `New support case: ${supportCategoryLabels[input.category].toLowerCase()}`,
    body: title,
    link: adminCaseLink(id),
    entity: { type: "support_case", id },
  });
  return { id };
}

/** Closes the customer's own report. A disagreement about completion ends by settling the job instead. */
export async function withdrawCase(customerUid: string, caseId: string): Promise<void> {
  await adminDb().runTransaction(async (tx) => {
    const found = (await tx.get(caseRef(caseId))).data() as SupportCaseDoc | undefined;
    if (!found || found.customerId !== customerUid) throw new UserFacingError(CASE_NOT_FOUND);
    if (found.kind === "completion_dispute") throw new UserFacingError("Confirm the job on its booking page to close this.");
    if (found.status === "resolved") return;
    resolveCaseRecord(tx, caseId, found, { uid: customerUid, role: "customer" }, "withdrawn", "The customer closed this case.");
  });
}

// ── Both parties ────────────────────────────────────────────────────────────

/** Adds a message (and files) to a case the person can see. */
export async function replyToCase(author: { uid: string; role: "customer" | "technician" }, input: ReplyInput): Promise<void> {
  const { caseId } = input;
  const eventId = keyedId(`case-reply:${caseId}:${author.uid}`, input.submissionKey);
  const eventRef = caseEvents(caseId).doc(eventId);
  const requireOpen = (found: SupportCaseDoc | undefined): SupportCaseDoc => {
    if (!found || !canSeeCase(author, found)) throw new UserFacingError(CASE_NOT_FOUND);
    if (found.status === "resolved") throw new UserFacingError("This case is resolved. Open a new one if something else is wrong.");
    return found;
  };
  requireOpen((await caseRef(caseId).get()).data() as SupportCaseDoc | undefined);
  if ((await eventRef.get()).exists) return;

  let unassigned: SupportCaseDoc | null = null;
  await saveWithUploads({
    uploads: input.attachments,
    draftPrefix: storagePaths.evidenceDraftPrefix(author.uid, input.submissionKey),
    mediaPrefix: storagePaths.supportMediaPrefix(eventId),
    isSaved: async () => (await eventRef.get()).exists,
    save: (files) => adminDb().runTransaction(async (tx) => {
      unassigned = null;
      const [caseSnap, existing, usage] = await tx.getAll(caseRef(caseId), eventRef, rateLimitRef("support-reply", author.uid));
      const found = requireOpen(caseSnap.data() as SupportCaseDoc | undefined);
      if (existing.exists) return;
      countAgainstLimit(tx, usage, supportLimits.replies, "You're sending messages too quickly. Wait a little and try again.");
      const actor: CaseActor = author;
      const answered = author.role === "customer" && found.status === "waiting_for_customer";
      if (answered) changeCaseStatus(tx, caseId, found, "investigating", actor);
      else tx.update(caseSnap.ref, { updatedAt: FieldValue.serverTimestamp() });
      addCaseEvent(
        tx,
        caseId,
        actor,
        { type: "message", body: input.body, attachments: files, ...(answered ? { from: found.status, to: "investigating" as const } : {}) },
        eventId,
      );
      const about = aboutCase(caseId, found.requestId);
      const news = { type: "support" as const, title: `New reply on a case: ${found.title}`, body: input.body.slice(0, 200), ...about };
      if (found.assignedTo) notify(tx, found.assignedTo, { ...news, type: "admin_alert", link: adminCaseLink(caseId) });
      else unassigned = found;
      if (found.kind === "completion_dispute") {
        if (author.role === "customer") notify(tx, found.technicianId, { ...news, link: technicianLinks.job(found.bookingId) });
        else notify(tx, found.customerId, { ...news, link: customerCaseLink(caseId) });
      }
    }),
  });
  // Nobody has taken the case yet, so tell every administrator.
  const waiting = unassigned as SupportCaseDoc | null;
  if (waiting) {
    await notifyAdmins(`support-reply:${eventId}`, {
      type: "admin_alert",
      title: `New reply on a case: ${waiting.title}`,
      body: input.body.slice(0, 200),
      link: adminCaseLink(caseId),
      entity: { type: "support_case", id: caseId },
    });
  }
}

// ── Reads ───────────────────────────────────────────────────────────────────

export function toCaseSummary(id: string, c: SupportCaseDoc): CaseSummaryView {
  return {
    id,
    kind: c.kind,
    category: c.category,
    status: c.status,
    title: c.title,
    bookingId: c.bookingId,
    resolution: c.resolution,
    createdAt: iso(c.createdAt)!,
    updatedAt: iso(c.updatedAt)!,
  };
}

const fileHref = (caseId: string, eventId: string, index: number) =>
  `/api/support/${encodeURIComponent(caseId)}/${encodeURIComponent(eventId)}/${index}`;

/** What anyone who can open the case sees. Never reads the internal notes. */
export async function readCaseView(viewer: { uid: string; role: CurrentUser["role"] }, id: string, c: SupportCaseDoc): Promise<CaseView> {
  const [events, booking] = await Promise.all([caseEvents(id).orderBy("at", "asc").get(), refs.booking(c.bookingId).get()]);
  const open = c.status !== "resolved";
  return {
    ...toCaseSummary(id, c),
    description: c.description,
    bookingStatus: (booking.data() as BookingDoc | undefined)?.status ?? null,
    resolutionNote: c.resolutionNote,
    resolvedAt: iso(c.resolvedAt),
    events: events.docs.map((d): CaseEventView => {
      const e = d.data() as SupportEventDoc;
      return {
        id: d.id,
        type: e.type,
        by: e.actorId === viewer.uid ? "you" : e.actorRole === "customer" || e.actorRole === "technician" ? e.actorRole : "support",
        from: e.from,
        to: e.to,
        body: e.body,
        attachments: e.attachments.map((f, i) => ({
          name: f.name,
          contentType: f.contentType,
          sizeBytes: f.sizeBytes,
          href: fileHref(id, d.id, i),
        })),
        at: iso(e.at)!,
      };
    }),
    allowed: {
      reply: open && viewer.role !== "admin",
      withdraw: open && viewer.role === "customer" && c.kind === "report",
    },
  };
}

/** A case for someone who may see it; null for anyone else, exactly as if it didn't exist. */
export async function getCase(viewer: { uid: string; role: CurrentUser["role"] }, caseId: string): Promise<CaseView | null> {
  const found = (await caseRef(caseId).get()).data() as SupportCaseDoc | undefined;
  return found && canSeeCase(viewer, found) ? readCaseView(viewer, caseId, found) : null;
}

export async function listOwnCases(customerUid: string, page: PageRequest): Promise<Page<CaseSummaryView>> {
  const after = await resolveCursor(casesRef(), page.after);
  return scanPage({
    query: casesRef().where("customerId", "==", customerUid).orderBy("updatedAt", "desc"),
    // Never page into someone else's records, whatever cursor is passed.
    after: after && after.get("customerId") === customerUid ? after : null,
    keep: (docs) => docs.map((d) => toCaseSummary(d.id, d.data() as SupportCaseDoc)),
  });
}

/** The customer's own cases about one booking, newest first. */
export async function listCasesForBooking(customerUid: string, bookingId: string): Promise<CaseSummaryView[]> {
  const snap = await casesRef().where("bookingId", "==", bookingId).limit(50).get();
  return snap.docs
    .map((d) => ({ id: d.id, c: d.data() as SupportCaseDoc }))
    .filter(({ c }) => c.customerId === customerUid)
    .map(({ id, c }) => toCaseSummary(id, c))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** One file of a case, for someone who may see the case; null for anyone else. */
export async function openCaseFile(
  viewer: Pick<CurrentUser, "uid" | "role">,
  caseId: string,
  eventId: string,
  index: number,
): Promise<StoredFile | null> {
  const [caseSnap, eventSnap] = await adminDb().getAll(caseRef(caseId), caseEvents(caseId).doc(eventId));
  const found = caseSnap.data() as SupportCaseDoc | undefined;
  if (!found || !canSeeCase(viewer, found)) return null;
  return (eventSnap.data() as SupportEventDoc | undefined)?.attachments[index] ?? null;
}
