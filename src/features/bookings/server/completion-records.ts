import "server-only";

import { FieldValue, type DocumentSnapshot, type Transaction } from "firebase-admin/firestore";

import { openCaseOf, resolveCaseRecord, caseRef } from "@/features/support/server/records";
import { subcollections } from "@/lib/firestore/collections";
import type { BookingDoc, CompletionDoc, SupportCaseDoc } from "@/lib/firestore/models";

import { assertTransition, completionTransitions } from "../state-machine";
import type { CompletionStatus } from "../types";
import type { CompletionView } from "../views";
import { iso, refs, type Actor } from "./shared";

/** Reads and writes on completion requests that both finishing and cancelling a job need. */
export type CompletionReads = {
  id: string | null;
  completion: CompletionDoc | null;
  /** The disagreement about completion, if it's still open. */
  caseId: string | null;
  dispute: SupportCaseDoc | null;
};

export async function readCompletion(tx: Transaction, bookingId: string, booking: BookingDoc): Promise<CompletionReads> {
  const [completionSnap, caseSnap]: (DocumentSnapshot | null)[] = await Promise.all([
    booking.currentCompletionId ? tx.get(refs.completion(bookingId, booking.currentCompletionId)) : null,
    booking.disputeCaseId ? tx.get(caseRef(booking.disputeCaseId)) : null,
  ]);
  return {
    id: booking.currentCompletionId ?? null,
    completion: (completionSnap?.data() as CompletionDoc | undefined) ?? null,
    caseId: booking.disputeCaseId ?? null,
    dispute: openCaseOf(caseSnap),
  };
}

/** Records the answer to a completion request. Older, already-decided requests are left as they are. */
export function decideCompletionRecord(tx: Transaction, bookingId: string, reads: CompletionReads, to: CompletionStatus, actor: Actor, note: string | null) {
  const { id, completion } = reads;
  if (!id || !completion || (completion.status !== "waiting" && completion.status !== "disputed")) return;
  assertTransition(completionTransitions, completion.status, to, actor.role);
  // Closing a disputed request keeps the customer's answer, and who gave it, on record.
  const answered = completion.status === "disputed" && to === "closed";
  tx.update(refs.completion(bookingId, id), {
    status: to,
    ...(answered
      ? {}
      : { decidedAt: FieldValue.serverTimestamp(), decidedBy: actor.uid, decidedByRole: actor.role, ...(note ? { decisionNote: note } : {}) }),
  } satisfies Partial<Record<keyof CompletionDoc, unknown>>);
}

export function closeWithCancelledJob(tx: Transaction, bookingId: string, reads: CompletionReads, actor: Actor, reason: string) {
  decideCompletionRecord(tx, bookingId, reads, "closed", actor, null);
  if (reads.dispute && reads.caseId) resolveCaseRecord(tx, reads.caseId, reads.dispute, actor, "job_cancelled", reason);
}

/** Where a completion photo is served. The route checks who's asking every time. */
const photoHref = (bookingId: string, completionId: string, index: number) =>
  `/api/bookings/${encodeURIComponent(bookingId)}/completions/${encodeURIComponent(completionId)}/${index}`;

/** Every completion request on a job, newest first, for people already allowed to open the job. */
export async function toCompletionViews(bookingId: string): Promise<CompletionView[]> {
  const snap = await refs.booking(bookingId).collection(subcollections.completions).get();
  return snap.docs
    .map((d): CompletionView => {
      const c = d.data() as CompletionDoc;
      return {
        id: d.id,
        number: c.number,
        status: c.status,
        notes: c.notes,
        agreedTotalLkr: c.agreedTotalLkr,
        photos: c.photos.map((p, i) => ({
          kind: p.kind,
          name: p.name,
          contentType: p.contentType,
          sizeBytes: p.sizeBytes,
          href: photoHref(bookingId, d.id, i),
        })),
        requestedAt: iso(c.requestedAt)!,
        decidedAt: iso(c.decidedAt),
        decidedByRole: c.decidedByRole,
        decisionNote: c.decisionNote,
      };
    })
    .sort((a, b) => b.number - a.number);
}
