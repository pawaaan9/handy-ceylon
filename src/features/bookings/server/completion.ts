import "server-only";

import { FieldValue, type DocumentSnapshot, type Transaction } from "firebase-admin/firestore";

import { assertAdmin, type AdminActor } from "@/features/admin/server/actor";
import { jobTarget, recordAudit } from "@/features/admin/server/audit";
import { saveWithUploads } from "@/features/attachments/server/store";
import type { CurrentUser } from "@/features/auth/server/dal";
import { notify, notifyAdmins } from "@/features/notifications/server/notify";
import {
  addCaseEvent,
  aboutCase,
  adminCaseLink,
  caseEvents,
  caseRef,
  changeCaseStatus,
  createCase,
  customerCaseLink,
  resolveCaseRecord,
} from "@/features/support/server/records";
import { adminDb } from "@/lib/firebase/admin";
import { storagePaths } from "@/lib/firestore/collections";
import type { BookingDoc, CompletionDoc, StoredFile } from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";
import { formatLkr } from "@/lib/format";
import { keyedId } from "@/lib/keyed-id";
import { countAgainstLimit, rateLimitRef } from "@/lib/rate-limit";

import type { CompletionOnlyInput, DecideCompletionInput, DisputeCompletionInput, RequestCompletionInput } from "../schemas";
import { bookingStatusLabels } from "../types";
import { decideCompletionRecord, readCompletion, type CompletionReads } from "./completion-records";
import { cancelBooking } from "./repository";
import {
  BOOKING_NOT_FOUND,
  aboutBooking,
  assertBookingStep,
  assertTechnicianActive,
  customerLinks,
  paymentWrites,
  recordBookingEvent,
  refs,
  requireParticipant,
  technicianLinks,
  type Actor,
} from "./shared";

/**
 * Finishing a job. The technician asks for completion with notes and optional
 * photos; the customer confirms it or reports a problem. Only a confirmation,
 * or an administrator's decision, completes the job — that is the one place
 * where the balance becomes payable and the job counts for the technician.
 * Accepted quotations are never touched: each request records the quotation
 * and price it was made under.
 */
const REQUEST_LIMITS = [
  { name: "hour", limit: 5, windowMs: 3_600_000 },
  { name: "day", limit: 20, windowMs: 86_400_000 },
] as const;
const CHANGED = "The technician has updated this since the page loaded. Refresh to see the latest.";

const loadBooking = async (bookingId: string, actor: Actor) =>
  requireParticipant((await refs.booking(bookingId).get()).data() as BookingDoc | undefined, actor);

/** Moves the job and its request together, with a history entry. */
function moveBooking(
  tx: Transaction,
  bookingId: string,
  booking: BookingDoc,
  to: BookingDoc["status"],
  actor: Actor,
  note: string | null,
  changes: Partial<Record<keyof BookingDoc, unknown>> = {},
) {
  const now = FieldValue.serverTimestamp();
  tx.update(refs.booking(bookingId), { status: to, updatedAt: now, ...changes });
  tx.update(refs.request(booking.requestId), { bookingStatus: to, updatedAt: now });
  recordBookingEvent(tx, bookingId, booking.status, to, actor, note);
}

// ── The technician ──────────────────────────────────────────────────────────

/** Asks the customer to confirm the work: the first time, or again after putting a problem right. */
export async function requestCompletion(technicianUid: string, input: RequestCompletionInput): Promise<{ id: string }> {
  const actor: Actor = { uid: technicianUid, role: "technician" };
  const id = keyedId(`completion:${input.bookingId}:${technicianUid}`, input.submissionKey);
  const ref = refs.completion(input.bookingId, id);

  // Check before touching any file. The transaction below decides for real.
  const before = await loadBooking(input.bookingId, actor);
  if ((await ref.get()).exists) return { id };
  assertBookingStep(before, "completion_requested", "technician");

  await saveWithUploads({
    uploads: input.photos,
    draftPrefix: storagePaths.evidenceDraftPrefix(technicianUid, input.submissionKey),
    mediaPrefix: storagePaths.completionMediaPrefix(input.bookingId, id),
    photosOnly: true,
    isSaved: async () => (await ref.get()).exists,
    save: (files) => saveCompletionRequest(actor, id, input, files),
  });
  return { id };
}

async function saveCompletionRequest(actor: Actor, id: string, input: RequestCompletionInput, files: StoredFile[]) {
  const { bookingId } = input;
  await adminDb().runTransaction(async (tx) => {
    const ref = refs.completion(bookingId, id);
    const [bookingSnap, existing, usage] = await tx.getAll(refs.booking(bookingId), ref, rateLimitRef("completion", actor.uid));
    const booking = requireParticipant(bookingSnap.data() as BookingDoc | undefined, actor);
    if (existing.exists) return;
    assertBookingStep(booking, "completion_requested", "technician");
    // Defence in depth: finished work always rests on an accepted quotation.
    if (!booking.acceptedQuotationId || booking.agreedTotalLkr === null) {
      throw new UserFacingError("Only work under an approved quotation can be completed.");
    }
    await assertTechnicianActive(tx, actor.uid);
    const reads = await readCompletion(tx, bookingId, booking);
    countAgainstLimit(tx, usage, REQUEST_LIMITS, "You've asked for completion many times. Wait a while, or message the customer.");

    const number = (booking.completionCount ?? 0) + 1;
    const now = FieldValue.serverTimestamp();
    tx.create(ref, {
      number,
      technicianId: actor.uid,
      status: "waiting",
      notes: input.notes,
      photos: files.map((file, i) => ({ ...file, kind: input.photos[i].kind })),
      quotationId: booking.acceptedQuotationId,
      agreedTotalLkr: booking.agreedTotalLkr,
      requestedAt: now,
      decidedAt: null,
      decidedBy: null,
      decidedByRole: null,
      decisionNote: null,
    } satisfies Record<keyof CompletionDoc, unknown>);
    decideCompletionRecord(tx, bookingId, reads, "closed", actor, null); // a disputed one, now replaced
    moveBooking(tx, bookingId, booking, "completion_requested", actor, `Agreed price ${formatLkr(booking.agreedTotalLkr)}`, {
      currentCompletionId: id,
      completionCount: number,
    });
    if (reads.dispute && reads.caseId) {
      tx.update(caseRef(reads.caseId), { updatedAt: now });
      addCaseEvent(tx, reads.caseId, actor, { type: "completion", body: `Asked the customer to check the job again: ${input.notes}` });
    }
    notify(tx, booking.customerId, {
      type: "completion_requested",
      title: number > 1 ? "Please check your job again" : "Is your job finished?",
      body: `${booking.summary.title}: the technician says the work is done. Confirm it, or report a problem.`,
      link: customerLinks.booking(bookingId),
      ...aboutBooking(bookingId, booking.requestId),
    });
  });
}

/** Takes the request back while the customer hasn't answered, to carry on working. */
export async function withdrawCompletion(technicianUid: string, input: CompletionOnlyInput): Promise<void> {
  const actor: Actor = { uid: technicianUid, role: "technician" };
  await adminDb().runTransaction(async (tx) => {
    const booking = requireParticipant((await tx.get(refs.booking(input.bookingId))).data() as BookingDoc | undefined, actor);
    const reads = await readCompletion(tx, input.bookingId, booking);
    if (reads.id !== input.completionId) throw new UserFacingError(CHANGED);
    if (reads.completion?.status === "withdrawn") return;
    assertBookingStep(booking, "work_in_progress", "technician");
    decideCompletionRecord(tx, input.bookingId, reads, "withdrawn", actor, null);
    moveBooking(tx, input.bookingId, booking, "work_in_progress", actor, "The technician is still working on it");
    if (reads.dispute && reads.caseId) {
      addCaseEvent(tx, reads.caseId, actor, { type: "completion", body: "Took the completion request back to carry on working." });
    }
    notify(tx, booking.customerId, {
      type: "booking_status",
      title: "Your technician is still working on the job",
      body: booking.summary.title,
      link: customerLinks.booking(input.bookingId),
      ...aboutBooking(input.bookingId, booking.requestId),
      inAppOnly: true,
    });
  });
}

// ── The customer ────────────────────────────────────────────────────────────

/** The only writes that complete a job. Everything must have been read before. */
function completeJob(
  tx: Transaction,
  params: { bookingId: string; booking: BookingDoc; reads: CompletionReads; payment: DocumentSnapshot; actor: Actor; note: string | null },
) {
  const { bookingId, booking, reads, actor, note } = params;
  decideCompletionRecord(tx, bookingId, reads, "accepted", actor, note);
  moveBooking(tx, bookingId, booking, "completed", actor, note, { completedAt: FieldValue.serverTimestamp() });
  tx.update(refs.technician(booking.technicianId), { completedJobs: FieldValue.increment(1) });
  paymentWrites.completed(tx, params.payment);
  if (reads.dispute && reads.caseId) {
    if (actor.role === "admin") resolveCaseRecord(tx, reads.caseId, reads.dispute, actor, "job_completed", note ?? "");
    else resolveCaseRecord(tx, reads.caseId, reads.dispute, actor, "customer_confirmed", "The customer confirmed the job is finished.");
  }
}

export async function confirmCompletion(customerUid: string, input: CompletionOnlyInput): Promise<void> {
  const actor: Actor = { uid: customerUid, role: "customer" };
  await adminDb().runTransaction(async (tx) => {
    const booking = requireParticipant((await tx.get(refs.booking(input.bookingId))).data() as BookingDoc | undefined, actor);
    if (booking.status === "completed") return; // a retry
    assertBookingStep(booking, "completed", "customer");
    if (booking.currentCompletionId !== input.completionId) throw new UserFacingError(CHANGED);
    const [reads, payment] = await Promise.all([readCompletion(tx, input.bookingId, booking), tx.get(refs.payment(input.bookingId))]);
    completeJob(tx, { bookingId: input.bookingId, booking, reads, payment, actor, note: null });
    notify(tx, booking.technicianId, {
      type: "booking_status",
      title: "The customer confirmed the job is finished",
      body: booking.summary.title,
      link: technicianLinks.job(input.bookingId),
      ...aboutBooking(input.bookingId, booking.requestId),
    });
  });
}

/**
 * The customer doesn't agree the work is finished. The job stops there, with a
 * case both parties can follow; it isn't completed, cancelled or refunded.
 * A later disagreement on the same job continues the open case.
 */
export async function disputeCompletion(customerUid: string, input: DisputeCompletionInput): Promise<{ caseId: string }> {
  const actor: Actor = { uid: customerUid, role: "customer" };
  const { bookingId, completionId } = input;
  const newCaseId = keyedId(`dispute:${bookingId}:${customerUid}`, input.submissionKey);
  const eventId = keyedId(`dispute-entry:${bookingId}:${customerUid}`, input.submissionKey);
  /** The case this submission is saved in, once it is. */
  const savedIn = async () => {
    const caseId = (await refs.booking(bookingId).get()).get("disputeCaseId") as string | null | undefined;
    return caseId && (await caseEvents(caseId).doc(eventId).get()).exists ? caseId : null;
  };

  const before = await loadBooking(bookingId, actor);
  const already = await savedIn();
  if (already) return { caseId: already };
  assertBookingStep(before, "completion_disputed", "customer");

  let caseId = newCaseId;
  await saveWithUploads({
    uploads: input.attachments,
    draftPrefix: storagePaths.evidenceDraftPrefix(customerUid, input.submissionKey),
    mediaPrefix: storagePaths.supportMediaPrefix(eventId),
    isSaved: async () => {
      const found = await savedIn();
      if (found) caseId = found;
      return found !== null;
    },
    save: async (files) => {
      caseId = await saveDispute(files);
    },
  });
  await notifyAdmins(`dispute:${eventId}`, {
    type: "admin_alert",
    title: "A customer reported a problem with finished work",
    body: before.summary.title,
    link: adminCaseLink(caseId),
    entity: { type: "support_case", id: caseId },
  });
  return { caseId };

  function saveDispute(files: StoredFile[]): Promise<string> {
    return adminDb().runTransaction(async (tx) => {
      const booking = requireParticipant((await tx.get(refs.booking(bookingId))).data() as BookingDoc | undefined, actor);
      assertBookingStep(booking, "completion_disputed", "customer");
      if (booking.currentCompletionId !== completionId) throw new UserFacingError(CHANGED);
      const reads = await readCompletion(tx, bookingId, booking);
      decideCompletionRecord(tx, bookingId, reads, "disputed", actor, input.description);

      const continues = reads.dispute !== null && reads.caseId !== null;
      const id = continues ? reads.caseId! : newCaseId;
      if (continues) {
        if (reads.dispute!.status === "waiting_for_customer") changeCaseStatus(tx, id, reads.dispute!, "investigating", actor);
        else tx.update(caseRef(id), { updatedAt: FieldValue.serverTimestamp() });
        addCaseEvent(tx, id, actor, { type: "completion", body: input.description, attachments: files }, eventId);
      } else {
        createCase(tx, id, eventId, {
          kind: "completion_dispute",
          category: "work",
          description: input.description,
          attachments: files,
          bookingId,
          booking,
        });
      }
      moveBooking(tx, bookingId, booking, "completion_disputed", actor, "The customer reported a problem", { disputeCaseId: id });
      notify(tx, booking.technicianId, {
        type: "completion_disputed",
        title: "The customer reported a problem",
        body: `${booking.summary.title}: ${input.description.slice(0, 200)}`,
        link: technicianLinks.job(bookingId),
        ...aboutBooking(bookingId, booking.requestId),
      });
      return id;
    });
  }
}

// ── Administrators ──────────────────────────────────────────────────────────

/**
 * Settles a job the two people can't: they disagree, or the customer never
 * answers. No money moves here — a refund or price reduction is a separate
 * decision on the case.
 */
export async function decideCompletion(actor: AdminActor, input: DecideCompletionInput): Promise<void> {
  assertAdmin(actor);
  const admin: Actor = { uid: actor.uid, role: "admin" };
  const { bookingId, outcome, note } = input;
  if (outcome === "cancelled") {
    await loadCompletionDecision(bookingId);
    await cancelBooking(admin, { bookingId, reason: note });
    return;
  }
  const to = outcome === "completed" ? ("completed" as const) : ("work_in_progress" as const);
  await adminDb().runTransaction(async (tx) => {
    const booking = (await tx.get(refs.booking(bookingId))).data() as BookingDoc | undefined;
    if (!booking) throw new UserFacingError(BOOKING_NOT_FOUND);
    assertBookingStep(booking, to, "admin");
    const [reads, payment] = await Promise.all([readCompletion(tx, bookingId, booking), tx.get(refs.payment(bookingId))]);
    const about = aboutBooking(bookingId, booking.requestId);
    if (to === "completed") {
      completeJob(tx, { bookingId, booking, reads, payment, actor: admin, note });
    } else {
      decideCompletionRecord(tx, bookingId, reads, "closed", admin, null);
      moveBooking(tx, bookingId, booking, to, admin, note);
      if (reads.dispute && reads.caseId) {
        if (reads.dispute.status !== "investigating") changeCaseStatus(tx, reads.caseId, reads.dispute, "investigating", admin);
        addCaseEvent(tx, reads.caseId, admin, { type: "completion", body: `The technician was asked to carry on with the work. ${note}` });
      }
    }
    recordAudit(tx, actor, {
      action: to === "completed" ? "job_completed" : "job_sent_back",
      target: jobTarget(bookingId, booking.summary.title),
      reason: note,
      changes: [{ field: "Status", from: bookingStatusLabels[booking.status], to: bookingStatusLabels[to] }],
    });
    const title = to === "completed" ? "Handy Ceylon decided the job is complete" : "Handy Ceylon asked for more work on the job";
    const body = `${booking.summary.title}: ${note}`;
    notify(tx, booking.customerId, {
      type: "booking_status",
      title,
      body,
      link: reads.dispute && reads.caseId ? customerCaseLink(reads.caseId) : customerLinks.booking(bookingId),
      ...(reads.dispute && reads.caseId ? aboutCase(reads.caseId, booking.requestId) : about),
    });
    notify(tx, booking.technicianId, { type: "booking_status", title, body, link: technicianLinks.job(bookingId), ...about });
  });
}

/** Cancelling from here is only for jobs whose completion is being decided. */
async function loadCompletionDecision(bookingId: string) {
  const booking = (await refs.booking(bookingId).get()).data() as BookingDoc | undefined;
  if (!booking) throw new UserFacingError(BOOKING_NOT_FOUND);
  if (booking.status !== "completion_requested" && booking.status !== "completion_disputed") {
    throw new UserFacingError("This job isn't waiting for a decision about completion. Refresh to see the latest.");
  }
}

// ── Photos ──────────────────────────────────────────────────────────────────

/** One completion photo, for the job's customer, its technician or an administrator; null for anyone else. */
export async function openCompletionPhoto(
  viewer: Pick<CurrentUser, "uid" | "role">,
  bookingId: string,
  completionId: string,
  index: number,
): Promise<StoredFile | null> {
  const [bookingSnap, completionSnap] = await adminDb().getAll(refs.booking(bookingId), refs.completion(bookingId, completionId));
  const booking = bookingSnap.data() as BookingDoc | undefined;
  const allowed = booking && (viewer.role === "admin" || booking.participantIds.includes(viewer.uid));
  return allowed ? ((completionSnap.data() as CompletionDoc | undefined)?.photos[index] ?? null) : null;
}
