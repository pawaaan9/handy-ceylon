import "server-only";

import { FieldValue, type Timestamp } from "firebase-admin/firestore";

import { notify } from "@/features/notifications/server/notify";
import { visitSlotConflict } from "@/features/technicians/availability";
import { adminDb } from "@/lib/firebase/admin";
import type { BookingDoc, RescheduleDoc, TechnicianCalendarDoc, TechnicianDoc } from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";

import { formatVisitSlot } from "../components/visit-slot";
import { MAX_RESCHEDULE_REQUESTS, canReschedule, sameSlot, slotHasPassed } from "../reschedule";
import type { RequestRescheduleInput, RespondRescheduleInput } from "../schemas";
import type { RescheduleView } from "../views";
import {
  aboutBooking,
  assertTechnicianActive,
  customerLinks,
  recordBookingEvent,
  refs,
  requireParticipant,
  technicianLinks,
  type Actor,
} from "./shared";

/**
 * Moving a booked visit: one party asks, the other approves or declines.
 * Approval moves the technician's calendar slot in the same transaction —
 * creating the new slot document fails if anyone else booked that time, so
 * two changes can never land on the same technician slot.
 */
const db = () => adminDb();
const roleName = { customer: "The customer", technician: "Your technician" } as const;

function parties(actor: Actor): "customer" | "technician" {
  if (actor.role === "admin") throw new UserFacingError("Only the customer or the technician can change the visit time.");
  return actor.role;
}

function linkFor(party: "customer" | "technician", bookingId: string) {
  return party === "customer" ? customerLinks.booking(bookingId) : technicianLinks.job(bookingId);
}

function assertMovable(booking: BookingDoc) {
  if (canReschedule(booking.mode, booking.status)) return;
  throw new UserFacingError(
    booking.mode === "urgent"
      ? "Get Help Now jobs don't have a booked time to move. Message the technician, or cancel if the timing no longer works."
      : "The visit time can't be changed at this stage of the job.",
  );
}

export async function requestReschedule(actor: Actor, input: RequestRescheduleInput): Promise<{ id: string }> {
  const party = parties(actor);
  const ref = refs.reschedules(input.bookingId).doc();
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(refs.booking(input.bookingId));
    const booking = requireParticipant(snap.data() as BookingDoc | undefined, actor);
    assertMovable(booking);
    if (booking.pendingRescheduleId) {
      throw new UserFacingError("There's already a request to move this visit. Reply to it or withdraw it first.");
    }
    if (slotHasPassed(input.to)) throw new UserFacingError("That time has already passed. Choose another.", "to");
    if (sameSlot(booking.scheduledVisit, input.to)) throw new UserFacingError("That's already the visit time.", "to");
    const [earlier, techSnap, slotSnap] = await Promise.all([
      tx.get(refs.reschedules(input.bookingId)),
      tx.get(refs.technician(booking.technicianId)),
      tx.get(refs.calendarSlot(booking.technicianId, input.to)),
    ]);
    if (party === "technician") await assertTechnicianActive(tx, actor.uid);
    if (earlier.size >= MAX_RESCHEDULE_REQUESTS) {
      throw new UserFacingError(
        `This visit has been asked to move ${MAX_RESCHEDULE_REQUESTS} times. Message the other party, or cancel if no time works.`,
      );
    }
    if (slotSnap.exists && slotSnap.get("bookingId") !== input.bookingId) {
      throw new UserFacingError(
        party === "technician"
          ? "You already have a visit booked at that time. Choose another."
          : "The technician is already booked at that time. Choose another.",
        "to",
      );
    }
    if (party === "technician") {
      const conflict = visitSlotConflict(techSnap.data() as TechnicianDoc, input.to);
      if (conflict) throw new UserFacingError(conflict, "to");
    }

    const now = FieldValue.serverTimestamp();
    tx.create(ref, {
      requestedBy: party,
      requesterId: actor.uid,
      from: booking.scheduledVisit ?? null,
      to: input.to,
      reason: input.reason,
      status: "pending",
      responseNote: null,
      decidedBy: null,
      decidedAt: null,
      createdAt: now,
    } satisfies Record<keyof RescheduleDoc, unknown>);
    tx.update(snap.ref, { pendingRescheduleId: ref.id, updatedAt: now });
    recordBookingEvent(
      tx,
      input.bookingId,
      booking.status,
      booking.status,
      actor,
      `Asked to move the visit to ${formatVisitSlot(input.to)}: ${input.reason}`,
    );
    const other = party === "customer" ? "technician" : "customer";
    notify(tx, other === "customer" ? booking.customerId : booking.technicianId, {
      type: "visit_rescheduled",
      title: `${roleName[party]} asked to move the visit`,
      body: `${booking.summary.title}: ${formatVisitSlot(input.to)} — ${input.reason}`,
      link: linkFor(other, input.bookingId),
      ...aboutBooking(input.bookingId, booking.requestId),
    });
  });
  return { id: ref.id };
}

export async function respondToReschedule(actor: Actor, input: RespondRescheduleInput): Promise<void> {
  const party = parties(actor);
  await db().runTransaction(async (tx) => {
    const [snap, rSnap] = await tx.getAll(refs.booking(input.bookingId), refs.reschedule(input.bookingId, input.rescheduleId));
    const booking = requireParticipant(snap.data() as BookingDoc | undefined, actor);
    const request = rSnap.data() as RescheduleDoc | undefined;
    if (!request) throw new UserFacingError("That request to move the visit could not be found.");
    if (request.status !== "pending") {
      const repeated = request.status === (input.decision === "approve" ? "approved" : "declined") && request.decidedBy === actor.uid;
      if (repeated) return; // a retried click
      throw new UserFacingError("This request to move the visit has already been answered or withdrawn.");
    }
    if (request.requestedBy === party) throw new UserFacingError("The other party has to answer your request.");
    if (booking.pendingRescheduleId !== input.rescheduleId) {
      throw new UserFacingError("This request to move the visit no longer applies.");
    }
    assertMovable(booking);

    const now = FieldValue.serverTimestamp();
    const decided = { decidedBy: actor.uid, decidedAt: now, responseNote: input.note };
    const requester = request.requestedBy;
    const requesterUid = requester === "customer" ? booking.customerId : booking.technicianId;

    if (input.decision === "decline") {
      tx.update(rSnap.ref, { status: "declined", ...decided });
      tx.update(snap.ref, { pendingRescheduleId: null, updatedAt: now });
      recordBookingEvent(tx, input.bookingId, booking.status, booking.status, actor,
        `Declined moving the visit to ${formatVisitSlot(request.to)}` + (input.note ? `: ${input.note}` : ""));
      notify(tx, requesterUid, {
        type: "visit_rescheduled",
        title: "Your request to move the visit was declined",
        body: `${booking.summary.title}${input.note ? `: ${input.note}` : ""}. ${`The visit stays ${booking.scheduledVisit ? formatVisitSlot(booking.scheduledVisit) : "as agreed"}.`}`,
        link: linkFor(requester, input.bookingId),
        ...aboutBooking(input.bookingId, booking.requestId),
      });
      return;
    }

    // The request may have waited past the time it proposed.
    if (slotHasPassed(request.to)) {
      throw new UserFacingError("The proposed time has already passed. Decline this request and suggest another time.");
    }
    const newSlotRef = refs.calendarSlot(booking.technicianId, request.to);
    const [newSlot, oldSlot] = await Promise.all([
      tx.get(newSlotRef),
      booking.scheduledVisit ? tx.get(refs.calendarSlot(booking.technicianId, booking.scheduledVisit)) : Promise.resolve(null),
    ]);
    if (party === "technician") await assertTechnicianActive(tx, actor.uid);
    if (newSlot.exists && newSlot.get("bookingId") !== input.bookingId) {
      throw new UserFacingError(
        "The technician has since been booked at that time. Decline this request and suggest another time.",
      );
    }
    if (!newSlot.exists) {
      tx.create(newSlotRef, {
        date: request.to.date,
        timeSlot: request.to.timeSlot,
        bookingId: input.bookingId,
        requestId: booking.requestId,
        createdAt: now,
      } satisfies Record<keyof TechnicianCalendarDoc, unknown>);
    }
    if (oldSlot?.exists && oldSlot.get("bookingId") === input.bookingId && !sameSlot(booking.scheduledVisit, request.to)) {
      tx.delete(oldSlot.ref);
    }
    tx.update(rSnap.ref, { status: "approved", ...decided });
    tx.update(snap.ref, { scheduledVisit: request.to, pendingRescheduleId: null, updatedAt: now });
    recordBookingEvent(tx, input.bookingId, booking.status, booking.status, actor,
      booking.scheduledVisit
        ? `Visit moved from ${formatVisitSlot(booking.scheduledVisit)} to ${formatVisitSlot(request.to)}`
        : `Visit moved to ${formatVisitSlot(request.to)}`);
    // Both get the new time in writing, including whoever just approved it.
    for (const party of ["customer", "technician"] as const) {
      notify(tx, party === "customer" ? booking.customerId : booking.technicianId, {
        type: "visit_rescheduled",
        title: "The visit has been moved",
        body: `${booking.summary.title}: now ${formatVisitSlot(request.to)}.`,
        link: linkFor(party, input.bookingId),
        ...aboutBooking(input.bookingId, booking.requestId),
      });
    }
  });
}

export async function withdrawReschedule(actor: Actor, bookingId: string, rescheduleId: string): Promise<void> {
  const party = parties(actor);
  await db().runTransaction(async (tx) => {
    const [snap, rSnap] = await tx.getAll(refs.booking(bookingId), refs.reschedule(bookingId, rescheduleId));
    const booking = requireParticipant(snap.data() as BookingDoc | undefined, actor);
    const request = rSnap.data() as RescheduleDoc | undefined;
    if (!request || request.requestedBy !== party) {
      throw new UserFacingError("That request to move the visit could not be found.");
    }
    if (request.status === "withdrawn") return;
    if (request.status !== "pending") throw new UserFacingError("This request has already been answered.");
    const now = FieldValue.serverTimestamp();
    tx.update(rSnap.ref, { status: "withdrawn", decidedBy: actor.uid, decidedAt: now });
    if (booking.pendingRescheduleId === rescheduleId) tx.update(snap.ref, { pendingRescheduleId: null, updatedAt: now });
    recordBookingEvent(tx, bookingId, booking.status, booking.status, actor, `Withdrew the request to move the visit to ${formatVisitSlot(request.to)}`);
    const other = party === "customer" ? "technician" : "customer";
    notify(tx, other === "customer" ? booking.customerId : booking.technicianId, {
      type: "visit_rescheduled",
      title: "A request to move the visit was withdrawn",
      body: `${booking.summary.title}: the visit stays ${booking.scheduledVisit ? formatVisitSlot(booking.scheduledVisit) : "as agreed"}.`,
      link: linkFor(other, bookingId),
      ...aboutBooking(bookingId, booking.requestId),
    });
  });
}

/** Every request to move this booking's visit, newest first. Callers have already checked access. */
export async function listReschedules(bookingId: string): Promise<RescheduleView[]> {
  const snap = await refs.reschedules(bookingId).orderBy("createdAt", "desc").get();
  const iso = (t: unknown) => (t as Timestamp | null | undefined)?.toDate().toISOString() ?? null;
  return snap.docs.map((d) => {
    const r = d.data() as RescheduleDoc;
    return {
      id: d.id,
      requestedBy: r.requestedBy,
      from: r.from,
      to: r.to,
      reason: r.reason,
      status: r.status,
      responseNote: r.responseNote,
      createdAt: iso(r.createdAt) ?? new Date(0).toISOString(),
      decidedAt: iso(r.decidedAt),
    };
  });
}
