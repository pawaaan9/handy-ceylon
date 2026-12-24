import "server-only";

import { FieldValue, Timestamp } from "firebase-admin/firestore";

import { adminDb, adminStorage } from "@/lib/firebase/admin";
import type {
  OfferDoc,
  QuotationDoc,
  ServiceRequestDoc,
  TechnicianCalendarDoc,
  TechnicianDoc,
} from "@/lib/firestore/models";
import { AuthError, UserFacingError } from "@/lib/errors";
import { formatLkr } from "@/lib/format";
import { keyedId } from "@/lib/keyed-id";

import { notify, notifyTopic } from "@/features/notifications/server/notify";
import { timeSlotLabels } from "@/features/requests/types";
import { visitSlotConflict } from "@/features/technicians/availability";

import { formatVisitSlot } from "../components/visit-slot";
import { accountReadiness, isPastDeadline, technicianEligibility } from "../eligibility";
import { computeQuotationTotals } from "../quotation";
import {
  MAX_QUOTATION_VERSIONS,
  type SelectVisitOfferInput,
  type SubmitRemoteQuotationInput,
  type SubmitVisitOfferInput,
} from "../schemas";
import { assertTransition, offerTransitions, quotationTransitions, serviceRequestTransitions } from "../state-machine";
import { sameSlot, slotHasPassed } from "../reschedule";
import { bookingModeLabels, type BookingMode } from "../types";
import type { RemoteQuotationView, TechnicianRequestView, VisitOfferView } from "../views";
import { toQuotationView } from "./repository";
import {
  REQUEST_GONE,
  aboutBooking,
  aboutRequest,
  conversationIdFor,
  createBooking,
  customerLinks,
  iso,
  loadTechnicianViews,
  recordBookingEvent,
  recordRequestEvent,
  refs,
  technicianLinks,
  writeConversation,
  type Actor,
} from "./shared";

/**
 * Get a Quote, before a booking exists:
 * - Technician Visit: eligible technicians offer a visit fee and visit times;
 *   the customer selects one offer.
 * - Quote Online: eligible technicians send sealed, itemized quotations; the
 *   customer selects one, which confirms the job at that price.
 * Selection runs in a transaction on the request, so two selections (or a
 * selection racing a withdrawal) can never both succeed.
 */
const db = () => adminDb();
const DAY_MS = 24 * 60 * 60 * 1000;

/** Request + technician checks shared by offers and quotations. */
function assertCanRespond(request: ServiceRequestDoc | undefined, mode: BookingMode, technicianUid: string, tech: TechnicianDoc | undefined) {
  if (!request) throw new UserFacingError(REQUEST_GONE);
  if (request.mode !== mode) throw new UserFacingError(`This isn't a ${bookingModeLabels[mode]} request.`);
  if (request.status !== "open" || isPastDeadline(request.expiresAt)) throw new UserFacingError(REQUEST_GONE);
  if (!tech) throw new AuthError("Your technician profile could not be found.", 403);
  const eligibility = technicianEligibility(technicianUid, tech, request);
  if (!eligibility.eligible) throw new UserFacingError(eligibility.reason);
}

// ── Technician Visit: offers ────────────────────────────────────────────────

/** Creates or updates this technician's pending offer (visit fee + visit times). */
export async function submitVisitOffer(technicianUid: string, input: SubmitVisitOfferInput): Promise<void> {
  const conversationId = conversationIdFor(input.requestId, technicianUid);
  await db().runTransaction(async (tx) => {
    const [reqSnap, techSnap, offerSnap, conversationSnap] = await tx.getAll(
      refs.request(input.requestId),
      refs.technician(technicianUid),
      refs.offer(input.requestId, technicianUid),
      refs.conversation(conversationId),
    );
    const request = reqSnap.data() as ServiceRequestDoc | undefined;
    assertCanRespond(request, "quote_visit", technicianUid, techSnap.data() as TechnicianDoc | undefined);
    const existing = offerSnap.data() as OfferDoc | undefined;
    if (existing && existing.status !== "pending") {
      throw new UserFacingError(
        existing.status === "withdrawn" || existing.status === "declined"
          ? "You've already passed on this request."
          : "Your offer can no longer be changed.",
      );
    }
    // Availability: working days and hours, days off, and visits already booked.
    const tech = techSnap.data() as TechnicianDoc;
    const conflict = input.proposedVisits.map((slot) => visitSlotConflict(tech, slot)).find(Boolean);
    if (conflict) throw new UserFacingError(conflict, "proposedVisits");
    const booked = (await tx.getAll(...input.proposedVisits.map((slot) => refs.calendarSlot(technicianUid, slot)))).find(
      (s) => s.exists,
    );
    if (booked) {
      throw new UserFacingError(
        `You already have a visit booked on ${booked.get("date")} (${timeSlotLabels[booked.get("timeSlot") as keyof typeof timeSlotLabels].toLowerCase()}). Choose another time.`,
        "proposedVisits",
      );
    }
    const now = FieldValue.serverTimestamp();
    tx.set(offerSnap.ref, {
      technicianId: technicianUid,
      status: "pending",
      inspectionFeeLkr: input.inspectionFeeLkr,
      etaMinutes: null,
      proposedVisits: input.proposedVisits,
      chosenVisit: null,
      message: input.message,
      bookingId: null,
      conversationId,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    } satisfies Record<keyof OfferDoc, unknown>);
    if (!existing) {
      tx.update(reqSnap.ref, { offerCount: FieldValue.increment(1), updatedAt: now });
      notify(tx, request!.customerId, {
        type: "request_offer",
        title: "New visit offer",
        body: `${tech.displayName} offered to visit for ${input.inspectionFeeLkr > 0 ? formatLkr(input.inspectionFeeLkr) : "free"}: ${request!.title}`,
        link: customerLinks.request(input.requestId),
        ...aboutRequest(input.requestId),
      });
    } else {
      // Edits can come in bursts: one notification per offer, always showing the latest.
      notifyTopic(tx, request!.customerId, `offer-updated:${input.requestId}:${technicianUid}`, {
        type: "request_offer",
        title: "A technician updated their visit offer",
        body: `${tech.displayName}: ${input.inspectionFeeLkr > 0 ? formatLkr(input.inspectionFeeLkr) : "free visit"} — ${request!.title}`,
        link: customerLinks.request(input.requestId),
        ...aboutRequest(input.requestId),
      });
    }
    writeConversation(tx, conversationSnap, {
      requestId: input.requestId,
      customerId: request!.customerId,
      technicianId: technicianUid,
    });
  });
}

export async function withdrawVisitOffer(technicianUid: string, requestId: string): Promise<void> {
  await db().runTransaction(async (tx) => {
    const [offerSnap, reqSnap, techSnap] = await tx.getAll(
      refs.offer(requestId, technicianUid),
      refs.request(requestId),
      refs.technician(technicianUid),
    );
    const offer = offerSnap.data() as OfferDoc | undefined;
    if (!offer) throw new UserFacingError("You haven't made an offer on this request.");
    if (offer.status === "withdrawn") return;
    if (offer.status === "selected") throw new UserFacingError("The customer selected your offer. Cancel the job instead.");
    assertTransition(offerTransitions, offer.status, "withdrawn", "technician");
    tx.update(offerSnap.ref, { status: "withdrawn", updatedAt: FieldValue.serverTimestamp() });
    tx.update(refs.request(requestId), { offerCount: FieldValue.increment(-1) });
    const request = reqSnap.data() as ServiceRequestDoc;
    if (request.status !== "open") return; // the customer already chose or cancelled
    notify(tx, request.customerId, {
      type: "request_offer",
      title: "A technician withdrew their visit offer",
      body: `${techSnap.get("displayName") ?? "The technician"}: ${request.title}`,
      link: customerLinks.request(requestId),
      ...aboutRequest(requestId),
      inAppOnly: true,
    });
  });
}

/**
 * Customer selects one technician's offer and visit time. Creates the booking
 * at "visit_scheduled" (the customer has seen and accepted the full visit
 * fee), marks every other pending offer not selected, and is idempotent.
 */
export async function selectVisitOffer(
  customerUid: string,
  input: SelectVisitOfferInput,
): Promise<{ bookingId: string; created: boolean }> {
  const reqRef = refs.request(input.requestId);
  const bookingRef = refs.bookings().doc();
  const actor: Actor = { uid: customerUid, role: "customer" };
  const conversationId = conversationIdFor(input.requestId, input.technicianId);

  const result = await db().runTransaction(async (tx) => {
    const [reqSnap, offerSnap, techSnap, conversationSnap] = await tx.getAll(
      reqRef,
      refs.offer(input.requestId, input.technicianId),
      refs.technician(input.technicianId),
      refs.conversation(conversationId),
    );
    const request = reqSnap.data() as ServiceRequestDoc | undefined;
    if (!request || request.customerId !== customerUid) throw new UserFacingError("This request could not be found.");
    if (request.status === "assigned" && request.selectedTechnicianId === input.technicianId && request.bookingId) {
      return { bookingId: request.bookingId, created: false, expired: false }; // retried selection
    }
    if (request.mode !== "quote_visit") throw new UserFacingError("This isn't a Technician Visit request.");
    if (request.status === "assigned") throw new UserFacingError("You've already selected a technician for this request.");
    if (request.status !== "open") throw new UserFacingError(REQUEST_GONE);
    if (isPastDeadline(request.expiresAt)) {
      tx.update(reqRef, { status: "expired", updatedAt: FieldValue.serverTimestamp() });
      recordRequestEvent(tx, reqRef.id, "open", "expired", null, "No offer was selected before the deadline.");
      return { bookingId: null, created: false, expired: true };
    }
    const offer = offerSnap.data() as OfferDoc | undefined;
    if (!offer || offer.status !== "pending") {
      throw new UserFacingError("This offer is no longer available. The technician may have withdrawn it.");
    }
    const visit = offer.proposedVisits.find((slot) => sameSlot(slot, input.visit));
    if (!visit) throw new UserFacingError("The technician no longer offers that visit time. Choose one of their current times.", "visit");
    const feeLkr = offer.inspectionFeeLkr ?? 0;
    if (feeLkr !== input.inspectionFeeLkr) {
      throw new UserFacingError(
        `The technician has changed their visit fee to ${feeLkr > 0 ? formatLkr(feeLkr) : "free"}. Check the offer, then choose again.`,
        "inspectionFeeLkr",
      );
    }
    if (slotHasPassed(visit)) throw new UserFacingError("That visit time has passed. Choose another.", "visit");
    const tech = techSnap.data() as TechnicianDoc | undefined;
    const eligibility = tech ? technicianEligibility(input.technicianId, tech, request) : null;
    if (!eligibility?.eligible) throw new UserFacingError("This technician can't take jobs right now. Choose another offer.");
    if (visitSlotConflict(tech!, visit)) {
      throw new UserFacingError("The technician is no longer available at that time. Choose another time or offer.", "visit");
    }
    // The slot document is created below; a concurrent booking of the same
    // technician and slot conflicts on it, so only one can succeed.
    const slotSnap = await tx.get(refs.calendarSlot(input.technicianId, visit));
    if (slotSnap.exists) {
      throw new UserFacingError(
        "The technician has since been booked at that time. Choose another of their times or another offer.",
        "visit",
      );
    }
    const others = await tx.get(refs.offers(input.requestId).where("status", "==", "pending"));

    assertTransition(serviceRequestTransitions, "open", "assigned", "customer", "quote_visit");
    assertTransition(offerTransitions, "pending", "selected", "customer");
    const now = FieldValue.serverTimestamp();
    tx.update(offerSnap.ref, { status: "selected", chosenVisit: visit, bookingId: bookingRef.id, updatedAt: now });
    for (const other of others.docs) {
      if (other.id === input.technicianId) continue;
      tx.update(other.ref, { status: "not_selected", updatedAt: now });
      notify(tx, other.id, {
        type: "request_offer",
        title: "The customer chose another technician",
        body: request.title,
        link: technicianLinks.request(input.requestId),
        ...aboutRequest(input.requestId),
      });
    }
    tx.create(slotSnap.ref, {
      date: visit.date,
      timeSlot: visit.timeSlot,
      bookingId: bookingRef.id,
      requestId: input.requestId,
      createdAt: now,
    } satisfies Record<keyof TechnicianCalendarDoc, unknown>);
    const visitSummary = `${request.title} — ${formatVisitSlot(visit)}. ${feeLkr > 0 ? `Visit fee ${formatLkr(feeLkr)}.` : "The visit is free."}`;
    notify(tx, input.technicianId, {
      type: "visit_confirmed",
      title: "Your visit offer was selected",
      body: visitSummary,
      link: technicianLinks.job(bookingRef.id),
      ...aboutBooking(bookingRef.id, input.requestId),
    });
    notify(tx, customerUid, {
      type: "visit_confirmed",
      title: `Your visit with ${tech!.displayName} is booked`,
      body: visitSummary,
      link: customerLinks.booking(bookingRef.id),
      ...aboutBooking(bookingRef.id, input.requestId),
    });
    tx.update(reqRef, {
      status: "assigned",
      selectedTechnicianId: input.technicianId,
      bookingId: bookingRef.id,
      bookingStatus: "visit_scheduled",
      updatedAt: now,
    });
    createBooking(tx, bookingRef, {
      requestId: reqRef.id,
      request,
      technicianId: input.technicianId,
      status: "visit_scheduled",
      inspectionFeeLkr: feeLkr,
      technicianMessage: offer.message,
      scheduledVisit: visit,
      visitConfirmed: true,
      conversationId,
    });
    writeConversation(tx, conversationSnap, {
      requestId: reqRef.id,
      customerId: customerUid,
      technicianId: input.technicianId,
      bookingId: bookingRef.id,
    });
    recordRequestEvent(tx, reqRef.id, "open", "assigned", actor, "Offer selected");
    recordBookingEvent(
      tx,
      bookingRef.id,
      null,
      "visit_scheduled",
      actor,
      `Visit ${visit.date} (${visit.timeSlot}), visit fee ${formatLkr(feeLkr)}`,
    );
    return { bookingId: bookingRef.id, created: true, expired: false };
  });
  if (result.expired || !result.bookingId) throw new UserFacingError("This request has expired.");
  return { bookingId: result.bookingId, created: result.created };
}

// ── Quote Online: remote quotations ─────────────────────────────────────────

/**
 * Sends (or revises, before selection) this technician's sealed quotation.
 * A newer version supersedes their previous pending one; other technicians
 * can never read it. Retries with the same key return the same quotation.
 */
export async function submitRemoteQuotation(
  technicianUid: string,
  input: SubmitRemoteQuotationInput,
): Promise<{ id: string; created: boolean }> {
  const id = keyedId(`${input.requestId}:${technicianUid}`, input.submissionKey);
  const conversationId = conversationIdFor(input.requestId, technicianUid);
  return db().runTransaction(async (tx) => {
    const [reqSnap, techSnap, existing, conversationSnap] = await tx.getAll(
      refs.request(input.requestId),
      refs.technician(technicianUid),
      refs.quotation(id),
      refs.conversation(conversationId),
    );
    if (existing.exists) return { id, created: false };
    const request = reqSnap.data() as ServiceRequestDoc | undefined;
    assertCanRespond(request, "quote_online", technicianUid, techSnap.data() as TechnicianDoc | undefined);
    const mine = await tx.get(
      refs.quotations().where("requestId", "==", input.requestId).where("technicianId", "==", technicianUid),
    );
    if (mine.size >= MAX_QUOTATION_VERSIONS) {
      throw new UserFacingError(`You can send up to ${MAX_QUOTATION_VERSIONS} versions of a quotation.`);
    }
    const pending = mine.docs.find((d) => d.get("status") === "submitted");
    const latest = mine.docs.sort((a, b) => b.get("version") - a.get("version"))[0];

    const totals = computeQuotationTotals(input.lineItems, 0);
    const now = FieldValue.serverTimestamp();
    if (pending) {
      assertTransition(quotationTransitions, "submitted", "superseded", "technician");
      tx.update(pending.ref, { status: "superseded", supersededAt: now, decidedAt: now });
    }
    tx.create(refs.quotation(id), {
      requestId: input.requestId,
      bookingId: null,
      customerId: request!.customerId,
      technicianId: technicianUid,
      mode: "quote_online",
      status: "submitted",
      version: (latest?.get("version") ?? 0) + 1,
      previousQuotationId: latest?.id ?? null,
      inspectionFindings: null,
      ...totals,
      estimatedDurationHours: input.estimatedDurationHours,
      exclusions: input.exclusions,
      assumptions: input.assumptions,
      notes: input.notes,
      revisionOfQuotationId: null,
      revisionReason: null,
      differences: null,
      decisionReason: null,
      validUntil: Timestamp.fromMillis(Date.now() + input.validForDays * DAY_MS),
      conversationId,
      createdAt: now,
      decidedAt: null,
      acceptedAt: null,
      supersededAt: null,
    } satisfies Record<keyof QuotationDoc, unknown>);
    if (!pending) tx.update(reqSnap.ref, { quotationCount: FieldValue.increment(1), updatedAt: now });
    notify(tx, request!.customerId, {
      type: pending ? "quotation_revised" : "quotation_received",
      title: pending ? "A technician updated their quotation" : "New quotation",
      body: `${(techSnap.data() as TechnicianDoc).displayName} quoted ${formatLkr(totals.totalLkr)}: ${request!.title}`,
      link: customerLinks.request(input.requestId),
      ...aboutRequest(input.requestId),
    });
    writeConversation(tx, conversationSnap, {
      requestId: input.requestId,
      customerId: request!.customerId,
      technicianId: technicianUid,
    });
    return { id, created: true };
  });
}

export async function withdrawRemoteQuotation(technicianUid: string, quotationId: string): Promise<void> {
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(refs.quotation(quotationId));
    const q = snap.data() as QuotationDoc | undefined;
    if (!q || q.technicianId !== technicianUid || q.bookingId) throw new UserFacingError("This quotation could not be found.");
    if (q.status === "withdrawn") return;
    if (q.status !== "submitted") throw new UserFacingError("This quotation has already been decided.");
    assertTransition(quotationTransitions, "submitted", "withdrawn", "technician");
    const reqSnap = await tx.get(refs.request(q.requestId));
    tx.update(snap.ref, { status: "withdrawn", decidedAt: FieldValue.serverTimestamp() });
    tx.update(reqSnap.ref, { quotationCount: FieldValue.increment(-1) });
    if (reqSnap.get("status") !== "open") return;
    notify(tx, q.customerId, {
      type: "quotation_decided",
      title: "A technician withdrew their quotation",
      body: `${formatLkr(q.totalLkr)}: ${reqSnap.get("title")}`,
      link: customerLinks.request(q.requestId),
      ...aboutRequest(q.requestId),
      inAppOnly: true,
    });
  });
}

/**
 * Customer selects one quotation. In one transaction: the quotation is
 * accepted (if still pending and unexpired, and the technician still
 * eligible), every other pending quotation becomes not selected, and a
 * booking is created already confirmed at that price, with its payment record.
 */
export async function selectRemoteQuotation(
  customerUid: string,
  quotationId: string,
): Promise<{ bookingId: string; created: boolean }> {
  const bookingRef = refs.bookings().doc();
  const actor: Actor = { uid: customerUid, role: "customer" };

  const result = await db().runTransaction(async (tx) => {
    const qSnap = await tx.get(refs.quotation(quotationId));
    const quotation = qSnap.data() as QuotationDoc | undefined;
    if (!quotation || quotation.customerId !== customerUid || quotation.mode !== "quote_online") {
      throw new UserFacingError("This quotation could not be found.");
    }
    const conversationId = conversationIdFor(quotation.requestId, quotation.technicianId);
    const [reqSnap, techSnap, conversationSnap] = await tx.getAll(
      refs.request(quotation.requestId),
      refs.technician(quotation.technicianId),
      refs.conversation(conversationId),
    );
    const request = reqSnap.data() as ServiceRequestDoc;
    if (request.status === "assigned" && request.acceptedQuotationId === quotationId && request.bookingId) {
      return { bookingId: request.bookingId, created: false, failure: null }; // retried selection
    }
    if (request.status === "assigned") throw new UserFacingError("You've already selected a quotation for this request.");
    if (request.status !== "open") throw new UserFacingError(REQUEST_GONE);
    const now = FieldValue.serverTimestamp();
    if (isPastDeadline(request.expiresAt)) {
      tx.update(reqSnap.ref, { status: "expired", updatedAt: now });
      recordRequestEvent(tx, reqSnap.id, "open", "expired", null, "No quotation was selected before the deadline.");
      return { bookingId: null, created: false, failure: "This request has expired." };
    }
    if (quotation.status !== "submitted") {
      throw new UserFacingError("This quotation is no longer available. The technician may have replaced or withdrawn it.");
    }
    if (isPastDeadline(quotation.validUntil)) {
      assertTransition(quotationTransitions, "submitted", "expired", "system");
      tx.update(qSnap.ref, { status: "expired", decidedAt: now });
      return { bookingId: null, created: false, failure: "This quotation has expired. Ask the technician for a new one." };
    }
    const tech = techSnap.data() as TechnicianDoc | undefined;
    const eligibility = tech ? technicianEligibility(quotation.technicianId, tech, request) : null;
    if (!eligibility?.eligible) throw new UserFacingError("This technician can't take jobs right now. Choose another quotation.");
    const others = await tx.get(
      refs.quotations().where("requestId", "==", quotation.requestId).where("status", "==", "submitted"),
    );

    assertTransition(serviceRequestTransitions, "open", "assigned", "customer", "quote_online");
    assertTransition(quotationTransitions, "submitted", "accepted", "customer");
    tx.update(qSnap.ref, { status: "accepted", bookingId: bookingRef.id, acceptedAt: now, decidedAt: now });
    for (const other of others.docs) {
      if (other.id === quotationId) continue;
      tx.update(other.ref, { status: "not_selected", decidedAt: now });
      notify(tx, other.get("technicianId") as string, {
        type: "quotation_decided",
        title: "The customer chose another quotation",
        body: request.title,
        link: technicianLinks.request(quotation.requestId),
        ...aboutRequest(quotation.requestId),
      });
    }
    notify(tx, quotation.technicianId, {
      type: "quotation_decided",
      title: `Quotation selected: ${formatLkr(quotation.totalLkr)}`,
      body: `${request.title} is confirmed. Arrange the visit with the customer.`,
      link: technicianLinks.job(bookingRef.id),
      ...aboutBooking(bookingRef.id, quotation.requestId),
    });
    notify(tx, customerUid, {
      type: "booking_status",
      title: `Your job with ${tech!.displayName} is confirmed`,
      body: `${request.title}: ${formatLkr(quotation.totalLkr)} for the scope in the quotation.`,
      link: customerLinks.booking(bookingRef.id),
      ...aboutBooking(bookingRef.id, quotation.requestId),
    });
    tx.update(reqSnap.ref, {
      status: "assigned",
      selectedTechnicianId: quotation.technicianId,
      bookingId: bookingRef.id,
      bookingStatus: "confirmed",
      acceptedQuotationId: quotationId,
      updatedAt: now,
    });
    createBooking(tx, bookingRef, {
      requestId: reqSnap.id,
      request,
      technicianId: quotation.technicianId,
      status: "confirmed",
      inspectionFeeLkr: 0,
      accepted: { quotationId, quotation },
      conversationId,
    });
    writeConversation(tx, conversationSnap, {
      requestId: reqSnap.id,
      customerId: customerUid,
      technicianId: quotation.technicianId,
      bookingId: bookingRef.id,
    });
    recordRequestEvent(tx, reqSnap.id, "open", "assigned", actor, "Quotation selected");
    recordBookingEvent(tx, bookingRef.id, null, "confirmed", actor, `Quotation selected: ${formatLkr(quotation.totalLkr)}`);
    return { bookingId: bookingRef.id, created: true, failure: null };
  });
  if (result.failure || !result.bookingId) throw new UserFacingError(result.failure ?? REQUEST_GONE);
  return { bookingId: result.bookingId, created: result.created };
}

// ── Reads ───────────────────────────────────────────────────────────────────

const toOfferView = (o: OfferDoc, technician: VisitOfferView["technician"]): VisitOfferView => ({
  technicianId: o.technicianId,
  status: o.status,
  inspectionFeeLkr: o.inspectionFeeLkr ?? 0,
  proposedVisits: o.proposedVisits ?? [],
  chosenVisit: o.chosenVisit ?? null,
  message: o.message,
  conversationId: o.conversationId ?? null,
  createdAt: iso(o.createdAt)!,
  technician,
});

/** Technician Visit offers for the customer to compare, cheapest first. Null if not their request. */
export async function listVisitOffers(customerUid: string, requestId: string): Promise<VisitOfferView[] | null> {
  const reqSnap = await refs.request(requestId).get();
  if (!reqSnap.exists || reqSnap.get("customerId") !== customerUid) return null;
  const snap = await refs.offers(requestId).where("status", "in", ["pending", "selected"]).get();
  const offers = snap.docs.map((d) => d.data() as OfferDoc);
  const technicians = await loadTechnicianViews(offers.map((o) => o.technicianId));
  return offers
    .map((o) => toOfferView(o, technicians.get(o.technicianId) ?? null))
    .sort((a, b) => a.inspectionFeeLkr - b.inspectionFeeLkr);
}

/** Quote Online quotations for the customer to compare, cheapest first. Null if not their request. */
export async function listRemoteQuotations(customerUid: string, requestId: string): Promise<RemoteQuotationView[] | null> {
  const reqSnap = await refs.request(requestId).get();
  if (!reqSnap.exists || reqSnap.get("customerId") !== customerUid) return null;
  const snap = await refs
    .quotations()
    .where("requestId", "==", requestId)
    .where("status", "in", ["submitted", "accepted", "expired"])
    .get();
  const quotes = snap.docs
    // An accepted one counts only for the current job, not for one its technician has since left.
    .filter((d) => (d.get("status") === "accepted" ? d.get("bookingId") === reqSnap.get("bookingId") : d.get("bookingId") === null))
    .filter((d) => !d.get("revisionOfQuotationId"));
  const technicians = await loadTechnicianViews(quotes.map((d) => d.get("technicianId")));
  return quotes
    .map((d) => {
      const q = d.data() as QuotationDoc;
      return { ...toQuotationView(d.id, q), conversationId: q.conversationId ?? null, technician: technicians.get(q.technicianId) ?? null };
    })
    .sort((a, b) => a.totalLkr - b.totalLkr);
}

/**
 * A quote request as an eligible technician sees it — description, evidence
 * and area, never the address — plus their own offer or quotations. Null if
 * they're neither eligible nor already responding.
 */
export async function getTechnicianRequestView(
  technicianUid: string,
  requestId: string,
): Promise<TechnicianRequestView | null> {
  const [reqSnap, techSnap, offerSnap, quoteSnap] = await Promise.all([
    refs.request(requestId).get(),
    refs.technician(technicianUid).get(),
    refs.offer(requestId, technicianUid).get(),
    refs.quotations().where("requestId", "==", requestId).where("technicianId", "==", technicianUid).get(),
  ]);
  if (!reqSnap.exists || !techSnap.exists) return null;
  const request = reqSnap.data() as ServiceRequestDoc;
  if (request.mode === "urgent") return null;
  const tech = techSnap.data() as TechnicianDoc;
  const eligibility = technicianEligibility(technicianUid, tech, request);
  const responded = offerSnap.exists || !quoteSnap.empty;
  if (!responded && !eligibility.eligible) return null;
  if (!responded && (request.status !== "open" || isPastDeadline(request.expiresAt))) return null;

  const open = request.status === "open" && !isPastDeadline(request.expiresAt);
  const offer = offerSnap.data() as OfferDoc | undefined;
  const bucket = adminStorage().bucket();
  // Evidence links only for an active account (or the technician holding the job).
  const canSeeMedia = accountReadiness(tech).eligible || request.selectedTechnicianId === technicianUid;
  const attachments = await Promise.all(
    request.attachments.map(async (a) => {
      if (!canSeeMedia) return { name: a.name, kind: a.kind, url: null };
      try {
        const [url] = await bucket.file(a.storagePath).getSignedUrl({ action: "read", expires: Date.now() + 15 * 60 * 1000 });
        return { name: a.name, kind: a.kind, url };
      } catch {
        return { name: a.name, kind: a.kind, url: null };
      }
    }),
  );
  const myQuotations = quoteSnap.docs
    .filter((d) => d.get("bookingId") === null || d.get("status") === "accepted")
    .map((d) => toQuotationView(d.id, d.data() as QuotationDoc))
    .sort((a, b) => b.version - a.version);

  return {
    id: reqSnap.id,
    mode: request.mode,
    status: open ? "open" : request.status === "open" ? "expired" : request.status,
    title: request.title,
    description: request.description,
    categoryName: request.catalogue.categoryName,
    serviceName: request.catalogue.serviceName,
    city: request.city,
    district: request.district,
    urgency: request.urgency,
    preferredSchedule: request.preferredSchedule,
    attachmentCount: request.attachments.length,
    myResponse: offer?.status === "pending" ? "offer_pending" : myQuotations.some((q) => q.status === "submitted") ? "quote_submitted" : null,
    createdAt: iso(request.createdAt)!,
    expiresAt: iso(request.expiresAt)!,
    measurements: request.measurements,
    siteConditions: request.siteConditions ?? null,
    attachments,
    blockedReason: !open ? "This request is no longer open." : eligibility.eligible ? null : eligibility.reason,
    suggestedVisitFeeLkr: tech.baseVisitFeeLkr ?? null,
    myOffer: offer && offer.status !== "declined" ? toOfferView(offer, null) : null,
    myQuotations,
    conversationId: conversationIdFor(requestId, technicianUid),
    bookingId: request.selectedTechnicianId === technicianUid ? request.bookingId : null,
  };
}
