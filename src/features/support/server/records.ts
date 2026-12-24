import "server-only";

import { FieldValue, type DocumentSnapshot, type Transaction } from "firebase-admin/firestore";

import { adminDb } from "@/lib/firebase/admin";
import { collections, subcollections } from "@/lib/firestore/collections";
import type { BookingDoc, StoredFile, SupportCaseDoc, SupportEventDoc, SupportNoteDoc } from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";
import { canTransition } from "@/lib/state-machine";

import { caseStatusLabels, caseTransitions, type CaseKind, type CaseResolution, type CaseStatus, type SupportCategory, type SupportEventType } from "../types";

/**
 * The writes every support case shares, used by the support pages, the
 * completion workflow and refunds. All are write-only: call them after the
 * transaction's reads. What people see goes to `events`; what only
 * administrators may see goes to `internal`, a separate collection, so a
 * private note can't be shown by forgetting a filter.
 */
export type CaseActor = { uid: string; role: "customer" | "technician" | "admin" };

export const casesRef = () => adminDb().collection(collections.supportCases);
export const caseRef = (id: string) => casesRef().doc(id);
export const caseEvents = (id: string) => caseRef(id).collection(subcollections.supportEvents);
export const caseInternal = (id: string) => caseRef(id).collection(subcollections.supportInternal);

export const customerCaseLink = (caseId: string) => `/customer/support/${caseId}`;
export const adminCaseLink = (caseId: string) => `/admin/support/${caseId}`;
export const aboutCase = (caseId: string, requestId: string) => ({
  entity: { type: "support_case" as const, id: caseId },
  requestId,
});

/** The pre-read case if it's still open, for writes that follow from something else happening. */
export function openCaseOf(snap: DocumentSnapshot | null): SupportCaseDoc | null {
  const found = snap?.data() as SupportCaseDoc | undefined;
  return found && found.status !== "resolved" ? found : null;
}

type EventInput = { type: SupportEventType; body?: string | null; attachments?: StoredFile[]; from?: CaseStatus | null; to?: CaseStatus | null };

export function addCaseEvent(tx: Transaction, caseId: string, actor: CaseActor, input: EventInput, eventId?: string) {
  const events = caseEvents(caseId);
  tx.create(eventId ? events.doc(eventId) : events.doc(), {
    type: input.type,
    actorId: actor.uid,
    actorRole: actor.role,
    from: input.from ?? null,
    to: input.to ?? null,
    body: input.body ?? null,
    attachments: input.attachments ?? [],
    at: FieldValue.serverTimestamp(),
  } satisfies Record<keyof SupportEventDoc, unknown>);
}

export function addInternalNote(tx: Transaction, caseId: string, adminId: string, type: SupportNoteDoc["type"], body: string, noteId?: string) {
  const notes = caseInternal(caseId);
  tx.create(noteId ? notes.doc(noteId) : notes.doc(), {
    type,
    adminId,
    body,
    at: FieldValue.serverTimestamp(),
  } satisfies Record<keyof SupportNoteDoc, unknown>);
}

export function createCase(
  tx: Transaction,
  caseId: string,
  eventId: string,
  params: {
    kind: CaseKind;
    category: SupportCategory;
    description: string;
    attachments: StoredFile[];
    bookingId: string;
    booking: Pick<BookingDoc, "requestId" | "customerId" | "technicianId" | "summary">;
  },
) {
  const now = FieldValue.serverTimestamp();
  const { booking } = params;
  tx.create(caseRef(caseId), {
    kind: params.kind,
    category: params.category,
    description: params.description,
    bookingId: params.bookingId,
    requestId: booking.requestId,
    customerId: booking.customerId,
    technicianId: booking.technicianId,
    title: booking.summary.title,
    status: "open",
    assignedTo: null,
    resolution: null,
    resolutionNote: null,
    resolvedBy: null,
    resolvedAt: null,
    createdAt: now,
    updatedAt: now,
  } satisfies Record<keyof SupportCaseDoc, unknown>);
  addCaseEvent(
    tx,
    caseId,
    { uid: booking.customerId, role: "customer" },
    { type: "opened", to: "open", body: params.description, attachments: params.attachments },
    eventId,
  );
}

/** Moves a case to another status, or explains why it can't. */
export function changeCaseStatus(tx: Transaction, caseId: string, supportCase: Pick<SupportCaseDoc, "status">, to: CaseStatus, actor: CaseActor) {
  if (supportCase.status !== to && !canTransition(caseTransitions, supportCase.status, to, actor.role)) {
    throw new UserFacingError(`This case is "${caseStatusLabels[supportCase.status].toLowerCase()}", so that isn't possible now. Refresh to see the latest.`);
  }
  tx.update(caseRef(caseId), { status: to, updatedAt: FieldValue.serverTimestamp() });
}

/** Closes a case with its outcome and the time it was settled. */
export function resolveCaseRecord(
  tx: Transaction,
  caseId: string,
  supportCase: Pick<SupportCaseDoc, "status">,
  actor: CaseActor,
  resolution: CaseResolution,
  note: string,
) {
  changeCaseStatus(tx, caseId, supportCase, "resolved", actor);
  const now = FieldValue.serverTimestamp();
  tx.update(caseRef(caseId), { resolution, resolutionNote: note, resolvedBy: actor.uid, resolvedAt: now });
  addCaseEvent(tx, caseId, actor, { type: "resolved", from: supportCase.status, to: "resolved", body: note });
}
