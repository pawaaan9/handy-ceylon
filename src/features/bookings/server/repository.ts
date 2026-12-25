import "server-only";

import { FieldValue, Timestamp, type DocumentSnapshot, type Transaction } from "firebase-admin/firestore";

import { adminDb } from "@/lib/firebase/admin";
import { collections } from "@/lib/firestore/collections";
import type {
  BookingDoc,
  BookingStatusEventDoc,
  OfferDoc,
  PaymentDoc,
  QuotationDoc,
  ServiceRequestDoc,
  TechnicianDoc,
} from "@/lib/firestore/models";
import { AuthError, UserFacingError } from "@/lib/errors";
import { formatLkr } from "@/lib/format";
import { keyedId } from "@/lib/keyed-id";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import { PAGE_SIZE, type Page, type PageRequest } from "@/lib/pagination";

import { jobTarget, recordAudit } from "@/features/admin/server/audit";
import { notify } from "@/features/notifications/server/notify";

import {
  accountReadiness,
  isPastDeadline,
  serviceCoverage,
  technicianEligibility,
  technicianReadiness,
} from "../eligibility";
import { matchesQueueFilters, type QueueFilters } from "../queue";
import { computeQuotationTotals, quotationDifferences } from "../quotation";
import { MAX_RESCHEDULE_REQUESTS, canReschedule } from "../reschedule";
import {
  MAX_QUOTATION_VERSIONS,
  ON_SITE_QUOTE_VALID_DAYS,
  bookingSteps,
  type AcceptUrgentRequestInput,
  type BookingStep,
  type CancelBookingInput,
  type DecideQuotationInput,
  type SubmitQuotationInput,
} from "../schemas";
import {
  assertTransition,
  bookingTransitions,
  canTransition,
  cancellationOutcome,
  quotationTransitions,
  serviceRequestTransitions,
  type CancellationOutcome,
} from "../state-machine";
import { bookingStatusLabels, finishedBookingStatuses, type BookingStatus, type ServiceRequestStatus } from "../types";
import type { AvailableRequestView, BookingSummaryView, BookingView, MyResponse, QuotationView } from "../views";
import { closeWithCancelledJob, readCompletion, toCompletionViews, type CompletionReads } from "./completion-records";
import {
  BOOKING_NOT_FOUND,
  REQUEST_GONE,
  aboutBooking,
  assertBookingStep,
  assertTechnicianActive,
  closePendingReschedule,
  conversationIdFor,
  customerLinks,
  createBooking,
  iso,
  paymentWrites,
  recordBookingEvent,
  recordRequestEvent,
  refs,
  requireParticipant,
  technicianLinks,
  toTechnicianView,
  writeConversation,
  type Actor,
} from "./shared";
import { listReschedules } from "./reschedule";

export type { Actor } from "./shared";

/**
 * Get Help Now, plus everything that happens to a booking once it exists
 * (steps, quotations and revisions, decisions, cancellation) for all three
 * options. Clients only ever name a step; the state machine decides whether
 * it is allowed from the current status and booking mode.
 */
const db = () => adminDb();
const DAY_MS = 24 * 60 * 60 * 1000;

/** An urgent job the technician is already travelling to or inspecting: one at a time. */
export const URGENT_DISPATCH_STATUSES: readonly BookingStatus[] = [
  "technician_assigned",
  "visit_scheduled",
  "en_route",
  "inspecting",
];
export const BUSY_WITH_URGENT_JOB = "You're already on an urgent job. Finish the inspection or cancel it before accepting another.";

const activeUrgentJobs = (technicianUid: string) =>
  refs
    .bookings()
    .where("technicianId", "==", technicianUid)
    .where("mode", "==", "urgent")
    .where("status", "in", [...URGENT_DISPATCH_STATUSES])
    .limit(1);


// ── Technician: find, accept and decline requests ──────────────────────────

/**
 * Accepts an urgent request in one transaction. Firestore serialises
 * transactions that touch the same request, so when several technicians
 * accept at once exactly one sees status "open" and wins; the rest are told
 * someone else accepted. A retry by the winner returns the same booking.
 */
export async function acceptUrgentRequest(
  technicianUid: string,
  input: AcceptUrgentRequestInput,
): Promise<{ bookingId: string; created: boolean }> {
  const reqRef = refs.request(input.requestId);
  const newBookingRef = refs.bookings().doc();
  const actor: Actor = { uid: technicianUid, role: "technician" };
  const conversationId = conversationIdFor(input.requestId, technicianUid);

  const result = await db().runTransaction(async (tx) => {
    const [reqSnap, techSnap, offerSnap, conversationSnap] = await tx.getAll(
      reqRef,
      refs.technician(technicianUid),
      refs.offer(input.requestId, technicianUid),
      refs.conversation(conversationId),
    );
    if (!reqSnap.exists) throw new UserFacingError(REQUEST_GONE);
    const request = reqSnap.data() as ServiceRequestDoc;

    if (request.status === "assigned" && request.selectedTechnicianId === technicianUid && request.bookingId) {
      return { bookingId: request.bookingId, created: false, expired: false }; // network retry
    }
    if (request.mode !== "urgent") throw new UserFacingError("Only Get Help Now requests can be accepted directly.");
    if (request.status === "assigned") throw new UserFacingError("Another technician has already accepted this request.");
    if (request.status !== "open") throw new UserFacingError(REQUEST_GONE);
    if (isPastDeadline(request.expiresAt)) {
      // Commit the expiry, then report it (throwing here would roll it back).
      tx.update(reqRef, { status: "expired", updatedAt: FieldValue.serverTimestamp() });
      recordRequestEvent(tx, reqRef.id, "open", "expired", null, "No technician accepted before the deadline.");
      return { bookingId: null, created: false, expired: true };
    }
    const previous = offerSnap.data() as OfferDoc | undefined;
    if (previous && (previous.status === "declined" || previous.status === "withdrawn")) {
      throw new UserFacingError("You've already passed on this request.");
    }
    if (!techSnap.exists) throw new AuthError("Your technician profile could not be found.", 403);
    const eligibility = technicianEligibility(technicianUid, techSnap.data() as TechnicianDoc, request);
    if (!eligibility.eligible) throw new UserFacingError(eligibility.reason);
    // Existing assignments: one urgent dispatch at a time.
    if (!(await tx.get(activeUrgentJobs(technicianUid))).empty) throw new UserFacingError(BUSY_WITH_URGENT_JOB);
    assertTransition(serviceRequestTransitions, "open", "assigned", "technician", "urgent");

    const now = FieldValue.serverTimestamp();
    // Writing the profile makes this technician's concurrent acceptances
    // conflict, so the busy check above can't be raced.
    tx.update(techSnap.ref, { lastUrgentAcceptedAt: now });
    notify(tx, request.customerId, {
      type: "technician_accepted",
      title: "A technician accepted your request",
      body: `${(techSnap.data() as TechnicianDoc).displayName} can arrive in about ${input.etaMinutes} minutes. Confirm the visit to go ahead.`,
      link: customerLinks.booking(newBookingRef.id),
      ...aboutBooking(newBookingRef.id, reqRef.id),
    });
    tx.update(reqRef, {
      status: "assigned",
      selectedTechnicianId: technicianUid,
      bookingId: newBookingRef.id,
      bookingStatus: "technician_assigned",
      offerCount: FieldValue.increment(1),
      updatedAt: now,
    });
    tx.set(refs.offer(reqRef.id, technicianUid), {
      technicianId: technicianUid,
      status: "selected",
      inspectionFeeLkr: input.inspectionFeeLkr,
      etaMinutes: input.etaMinutes,
      proposedVisits: [],
      chosenVisit: null,
      message: input.message,
      bookingId: newBookingRef.id,
      conversationId,
      createdAt: now,
      updatedAt: now,
    } satisfies Record<keyof OfferDoc, unknown>);
    createBooking(tx, newBookingRef, {
      requestId: reqRef.id,
      request,
      technicianId: technicianUid,
      status: "technician_assigned",
      inspectionFeeLkr: input.inspectionFeeLkr,
      etaMinutes: input.etaMinutes,
      technicianMessage: input.message,
      conversationId,
    });
    writeConversation(tx, conversationSnap, {
      requestId: reqRef.id,
      customerId: request.customerId,
      technicianId: technicianUid,
      bookingId: newBookingRef.id,
    });
    recordRequestEvent(tx, reqRef.id, "open", "assigned", actor);
    recordBookingEvent(
      tx,
      newBookingRef.id,
      null,
      "technician_assigned",
      actor,
      input.inspectionFeeLkr > 0 ? `Inspection fee ${formatLkr(input.inspectionFeeLkr)}` : "Free inspection",
    );
    return { bookingId: newBookingRef.id, created: true, expired: false };
  });

  if (result.expired || !result.bookingId) throw new UserFacingError("This request has expired.");
  return { bookingId: result.bookingId, created: result.created };
}

/** The technician passes on a request (any option); it disappears from their list. Idempotent. */
export async function declineRequest(technicianUid: string, requestId: string): Promise<void> {
  await db().runTransaction(async (tx) => {
    const [reqSnap, offerSnap] = await tx.getAll(refs.request(requestId), refs.offer(requestId, technicianUid));
    if (!reqSnap.exists) throw new UserFacingError(REQUEST_GONE);
    const offer = offerSnap.data() as OfferDoc | undefined;
    if (offer?.status === "declined") return;
    if (offer?.status === "selected" && reqSnap.get("selectedTechnicianId") === technicianUid) {
      throw new UserFacingError("You've got this job. Cancel the job instead.");
    }
    if (offer?.status === "pending") throw new UserFacingError("Withdraw your offer first.");
    const now = FieldValue.serverTimestamp();
    tx.set(refs.offer(requestId, technicianUid), {
      technicianId: technicianUid,
      status: "declined",
      inspectionFeeLkr: null,
      etaMinutes: null,
      proposedVisits: [],
      chosenVisit: null,
      message: null,
      bookingId: null,
      conversationId: offer?.conversationId ?? null,
      createdAt: offer?.createdAt ?? now,
      updatedAt: now,
    } satisfies Record<keyof OfferDoc, unknown>);
  });
}

export type AvailableRequests = {
  /** null when the account has no technician profile. */
  technician: {
    availability: TechnicianDoc["availability"];
    canAcceptUrgent: boolean;
    canQuote: boolean;
    blockedReason: string | null;
    /** Usual visit / inspection fee from the profile, to pre-fill responses. */
    baseVisitFeeLkr: number | null;
  } | null;
  requests: AvailableRequestView[];
};

/**
 * Open requests this technician could respond to: in their categories (and
 * specific services) and districts, not expired, not their own and not
 * declined. Urgent requests they already answered drop out; quote requests
 * stay, marked with their response. Shown even while offline (accepting
 * re-checks inside the transaction). Filters only ever narrow this set.
 */
export async function browseAvailableRequests(
  technicianUid: string,
  filters: QueueFilters,
  page: PageRequest,
  pageSize = PAGE_SIZE,
): Promise<{ technician: AvailableRequests["technician"]; page: Page<AvailableRequestView> }> {
  const empty: Page<AvailableRequestView> = { items: [], nextAfter: null, partial: false };
  const techSnap = await refs.technician(technicianUid).get();
  if (!techSnap.exists) return { technician: null, page: empty };
  const tech = techSnap.data() as TechnicianDoc;
  const quoting = accountReadiness(tech);
  // Only approved, active technicians see customer requests at all.
  if (!quoting.eligible) {
    return {
      technician: {
        availability: tech.availability,
        canAcceptUrgent: false,
        canQuote: false,
        blockedReason: quoting.reason,
        baseVisitFeeLkr: tech.baseVisitFeeLkr ?? null,
      },
      page: empty,
    };
  }
  const urgent = technicianReadiness(tech);
  const busy = urgent.eligible && !(await activeUrgentJobs(technicianUid).get()).empty;
  const technician = {
    availability: tech.availability,
    canAcceptUrgent: urgent.eligible && !busy,
    canQuote: true,
    blockedReason: !urgent.eligible ? urgent.reason : busy ? BUSY_WITH_URGENT_JOB : null,
    baseVisitFeeLkr: tech.baseVisitFeeLkr ?? null,
  };
  const covered = (tech.serviceDistricts ?? []).slice(0, 30);
  const districts = filters.district ? covered.filter((d) => d === filters.district) : covered;
  if (districts.length === 0 || (tech.categoryIds ?? []).length === 0) return { technician, page: empty };

  const requests = db().collection(collections.serviceRequests);
  const [after, quotes] = await Promise.all([
    resolveCursor(requests, page.after),
    refs.quotations().where("technicianId", "==", technicianUid).where("status", "==", "submitted").get(),
  ]);
  const quoted = new Set(quotes.docs.map((d) => d.get("requestId") as string));

  const result = await scanPage<AvailableRequestView>({
    query: requests.where("status", "==", "open").where("district", "in", districts).orderBy("createdAt", "desc"),
    after,
    pageSize,
    batchSize: Math.max(pageSize + 1, 40),
    keep: async (docs) => {
      const candidates = docs.map((d) => {
        const r = d.data() as ServiceRequestDoc;
        const ok =
          serviceCoverage(tech, r).eligible &&
          r.customerId !== technicianUid &&
          !isPastDeadline(r.expiresAt) &&
          matchesQueueFilters(r, filters);
        return ok ? r : null;
      });
      const toCheck = docs.filter((_, i) => candidates[i]);
      const offers = toCheck.length ? await db().getAll(...toCheck.map((d) => refs.offer(d.id, technicianUid))) : [];
      const offerStatus = new Map(offers.filter((o) => o.exists).map((o) => [o.ref.parent.parent!.id, o.get("status") as string]));
      return docs.map((d, i) => {
        const r = candidates[i];
        if (!r) return null;
        const offered = offerStatus.get(d.id);
        if (offered === "declined" || offered === "withdrawn") return null;
        if (r.mode === "urgent" && offered) return null;
        const myResponse: MyResponse = offered === "pending" ? "offer_pending" : quoted.has(d.id) ? "quote_submitted" : null;
        return {
          id: d.id,
          mode: r.mode,
          title: r.title,
          description: r.description,
          categoryName: r.catalogue.categoryName,
          serviceName: r.catalogue.serviceName,
          city: r.city,
          district: r.district,
          urgency: r.urgency,
          preferredSchedule: r.preferredSchedule,
          attachmentCount: r.attachments.length,
          myResponse,
          createdAt: iso(r.createdAt)!,
          expiresAt: iso(r.expiresAt)!,
        };
      });
    },
  });
  return { technician, page: result };
}

/** The first requests in the technician's queue, unfiltered (dashboard summary). */
export async function listAvailableRequests(technicianUid: string, limit = 100): Promise<AvailableRequests> {
  const { technician, page } = await browseAvailableRequests(
    technicianUid,
    { mode: null, categoryId: null, serviceId: null, district: null, urgency: null, timing: null },
    { after: null, trail: [] },
    limit,
  );
  return { technician, requests: page.items };
}

/**
 * Approved, active technicians covering this category and district — and,
 * for Get Help Now, marked online right now. What customers are told while
 * waiting; never estimated.
 */
export async function countAvailableTechnicians(
  categoryId: string,
  district: string,
  { requireOnline = true, serviceId }: { requireOnline?: boolean; serviceId?: string } = {},
): Promise<number> {
  let query = db()
    .collection(collections.technicians)
    .where("verificationStatus", "==", "approved")
    .where("categoryIds", "array-contains", categoryId);
  if (requireOnline) query = query.where("availability", "==", "online");
  const snap = await query.get();
  return snap.docs.filter((d) => {
    const t = d.data() as TechnicianDoc;
    return (
      t.accountStatus === "active" &&
      (t.serviceDistricts ?? []).includes(district as TechnicianDoc["district"]) &&
      serviceCoverage(t, { categoryId, serviceId }).eligible
    );
  }).length;
}

export async function setAvailability(technicianUid: string, availability: TechnicianDoc["availability"]) {
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(refs.technician(technicianUid));
    if (!snap.exists) throw new AuthError("Your technician profile could not be found.", 403);
    const tech = snap.data() as TechnicianDoc;
    if (availability === "online" && !accountReadiness(tech).eligible) {
      throw new UserFacingError("Your technician account isn't active, so you can't go online.");
    }
    tx.update(refs.technician(technicianUid), { availability, updatedAt: FieldValue.serverTimestamp() });
  });
}

// ── Booking steps ───────────────────────────────────────────────────────────

const stepDefinitions: Record<
  BookingStep,
  { to: BookingStatus; role: "customer" | "technician"; stamp: keyof BookingDoc }
> = {
  confirm_visit: { to: "visit_scheduled", role: "customer", stamp: "visitConfirmedAt" },
  start_travel: { to: "en_route", role: "technician", stamp: "enRouteAt" },
  arrive: { to: "inspecting", role: "technician", stamp: "arrivedAt" },
  start_work: { to: "work_in_progress", role: "technician", stamp: "workStartedAt" },
};

/**
 * After asking the customer to confirm, going back to work means taking that
 * request back (completion.ts), which also closes it — never "Start work" again.
 */
const stepApplies = (step: BookingStep, status: BookingStatus) => !(step === "start_work" && status === "completion_requested");

/**
 * Moves a booking one named step forward. A retried step that already happened
 * is a no-op. Finishing isn't a step: see completion.ts.
 */
export async function runBookingStep(actor: Actor, bookingId: string, step: BookingStep): Promise<void> {
  const def = stepDefinitions[step];
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(refs.booking(bookingId));
    const booking = requireParticipant(snap.data() as BookingDoc | undefined, actor);
    if (actor.role !== def.role) throw new UserFacingError("Only the other party can do that step.");
    if (booking.status === def.to) return;
    assertBookingStep(booking, def.to, actor.role);
    if (!stepApplies(step, booking.status)) throw new UserFacingError("Take back your completion request first.");
    if (actor.role === "technician") await assertTechnicianActive(tx, actor.uid);
    // Defence in depth: paid work always rests on an accepted quotation.
    if (def.to === "work_in_progress" && !booking.acceptedQuotationId) {
      throw new UserFacingError("Work can start only after the customer approves a quotation.");
    }

    const now = FieldValue.serverTimestamp();
    tx.update(refs.booking(bookingId), { status: def.to, [def.stamp]: now, updatedAt: now });
    tx.update(refs.request(booking.requestId), { bookingStatus: def.to, updatedAt: now });
    // A pending visit-time change no longer applies once the technician sets off.
    closePendingReschedule(tx, bookingId, booking, def.to);
    recordBookingEvent(tx, bookingId, booking.status, def.to, actor);
    const { title, ...update } = stepNotifications[step];
    notify(tx, actor.role === "customer" ? booking.technicianId : booking.customerId, {
      type: "booking_status",
      title,
      body: booking.summary.title,
      link: actor.role === "customer" ? technicianLinks.job(bookingId) : customerLinks.booking(bookingId),
      ...aboutBooking(bookingId, booking.requestId),
      ...update,
    });
    if (step === "confirm_visit") {
      const away = booking.etaMinutes ? `about ${booking.etaMinutes} minutes away` : null;
      notify(tx, booking.customerId, {
        type: "visit_confirmed",
        title: "Your visit is confirmed",
        body: `${booking.summary.title}${away ? `: ${away}` : ""}. ${
          booking.inspectionFeeLkr > 0 ? `Inspection fee ${formatLkr(booking.inspectionFeeLkr)}.` : "The inspection is free."
        }`,
        link: customerLinks.booking(bookingId),
        ...aboutBooking(bookingId, booking.requestId),
      });
    }
  });
}

/** What the other party is told after each step. Steps they can see happening aren't emailed. */
const stepNotifications: Record<
  BookingStep,
  { title: string; type?: "visit_confirmed" | "booking_status"; inAppOnly?: boolean }
> = {
  confirm_visit: { title: "The customer confirmed the visit", type: "visit_confirmed" },
  start_travel: { title: "Your technician is on the way" },
  arrive: { title: "Your technician has arrived", inAppOnly: true },
  start_work: { title: "Work has started", inAppOnly: true },
};

// ── Quotations on a booking (on-site quotes and price-change revisions) ─────

/**
 * Technician submits an itemized quotation for a booking: the first one after
 * inspecting, a revision the customer asked for, or — once a quotation was
 * accepted — a price change, which needs a reason and records the itemized
 * differences. The accepted quotation itself is never edited.
 */
export async function submitQuotation(
  technicianUid: string,
  input: SubmitQuotationInput,
): Promise<{ id: string; created: boolean }> {
  const id = keyedId(input.bookingId, input.submissionKey);
  const actor: Actor = { uid: technicianUid, role: "technician" };

  return db().runTransaction(async (tx) => {
    const [bookingSnap, existing] = await tx.getAll(refs.booking(input.bookingId), refs.quotation(id));
    const booking = bookingSnap.data() as BookingDoc | undefined;
    if (!booking || booking.technicianId !== technicianUid) throw new UserFacingError(BOOKING_NOT_FOUND);
    if (existing.exists) return { id, created: false };
    assertBookingStep(booking, "awaiting_customer_approval", "technician");
    await assertTechnicianActive(tx, technicianUid);
    if (booking.quotationCount >= MAX_QUOTATION_VERSIONS) {
      throw new UserFacingError(
        `You've sent ${MAX_QUOTATION_VERSIONS} quotations for this job. Cancel the job if you can't agree a price.`,
      );
    }
    const [previous, accepted] = await Promise.all([
      booking.currentQuotationId ? tx.get(refs.quotation(booking.currentQuotationId)) : Promise.resolve(null),
      booking.acceptedQuotationId ? tx.get(refs.quotation(booking.acceptedQuotationId)) : Promise.resolve(null),
    ]);
    const acceptedQuote = accepted?.data() as QuotationDoc | undefined;
    if (acceptedQuote && !input.revisionReason) {
      throw new UserFacingError(
        "Explain why the price or scope changed — the customer must approve the difference before extra work.",
        "revisionReason",
      );
    }

    const totals = computeQuotationTotals(input.lineItems, booking.inspectionFeeLkr);
    const version = booking.quotationCount + 1;
    const now = FieldValue.serverTimestamp();
    if (previous?.get("status") === "submitted") {
      tx.update(previous.ref, { status: "superseded", supersededAt: now, decidedAt: now });
    }
    tx.create(refs.quotation(id), {
      requestId: booking.requestId,
      bookingId: input.bookingId,
      customerId: booking.customerId,
      technicianId: technicianUid,
      mode: booking.mode,
      status: "submitted",
      version,
      previousQuotationId: booking.currentQuotationId,
      inspectionFindings: input.inspectionFindings,
      ...totals,
      estimatedDurationHours: input.estimatedDurationHours,
      exclusions: null,
      assumptions: null,
      notes: input.notes,
      revisionOfQuotationId: acceptedQuote ? booking.acceptedQuotationId : null,
      revisionReason: acceptedQuote ? input.revisionReason : null,
      differences: acceptedQuote ? quotationDifferences(acceptedQuote, totals) : null,
      decisionReason: null,
      validUntil: Timestamp.fromMillis(Date.now() + ON_SITE_QUOTE_VALID_DAYS * DAY_MS),
      conversationId: booking.conversationId,
      createdAt: now,
      decidedAt: null,
      acceptedAt: null,
      supersededAt: null,
    } satisfies Record<keyof QuotationDoc, unknown>);
    tx.update(refs.booking(input.bookingId), {
      status: "awaiting_customer_approval",
      currentQuotationId: id,
      quotationCount: version,
      updatedAt: now,
    });
    tx.update(refs.request(booking.requestId), {
      bookingStatus: "awaiting_customer_approval",
      quotationCount: FieldValue.increment(1),
      updatedAt: now,
    });
    recordBookingEvent(
      tx,
      input.bookingId,
      booking.status,
      "awaiting_customer_approval",
      actor,
      acceptedQuote
        ? `Revised quotation v${version}: ${formatLkr(totals.totalLkr)} (was ${formatLkr(acceptedQuote.totalLkr)}) — ${input.revisionReason}`
        : `Quotation v${version}: ${formatLkr(totals.totalLkr)}`,
    );
    notify(tx, booking.customerId, {
      type: version > 1 ? "quotation_revised" : "quotation_received",
      title: acceptedQuote
        ? "A price change needs your approval"
        : version > 1
          ? "Your revised quotation is ready"
          : "Your quotation is ready to approve",
      body: `${booking.summary.title}: ${acceptedQuote ? `${formatLkr(totals.totalLkr)} (was ${formatLkr(acceptedQuote.totalLkr)})` : formatLkr(totals.totalLkr)}`,
      link: customerLinks.booking(input.bookingId),
      ...aboutBooking(input.bookingId, booking.requestId),
    });
    return { id, created: true };
  });
}

/**
 * Customer decides the current quotation on a booking:
 * - approve → job confirmed at this price (a previously accepted quotation is superseded, not edited)
 * - request_revision → the technician sends a new version
 * - reject → the job is cancelled
 */
export async function decideQuotation(customerUid: string, input: DecideQuotationInput): Promise<void> {
  const actor: Actor = { uid: customerUid, role: "customer" };
  const result = await db().runTransaction(async (tx) => {
    const qSnap = await tx.get(refs.quotation(input.quotationId));
    const quotation = qSnap.data() as QuotationDoc | undefined;
    if (!quotation || quotation.customerId !== customerUid) throw new UserFacingError("This quotation could not be found.");
    if (!quotation.bookingId) throw new UserFacingError("Select this quotation from your request instead.");
    const [bSnap, reqSnap] = await tx.getAll(refs.booking(quotation.bookingId), refs.request(quotation.requestId));
    const booking = requireParticipant(bSnap.data() as BookingDoc | undefined, actor);

    const target = { approve: "accepted", request_revision: "revision_requested", reject: "rejected" }[input.decision];
    if (quotation.status === target) return { expired: false }; // retried decision
    if (quotation.status !== "submitted" || booking.currentQuotationId !== input.quotationId) {
      throw new UserFacingError("This quotation has already been decided or replaced. Refresh to see the latest.");
    }
    const now = FieldValue.serverTimestamp();

    if (input.decision === "approve" && quotation.validUntil && isPastDeadline(quotation.validUntil)) {
      assertTransition(quotationTransitions, "submitted", "expired", "system");
      tx.update(qSnap.ref, { status: "expired", decidedAt: now });
      tx.update(bSnap.ref, { status: "quote_rejected", updatedAt: now });
      tx.update(reqSnap.ref, { bookingStatus: "quote_rejected", updatedAt: now });
      recordBookingEvent(tx, quotation.bookingId, booking.status, "quote_rejected", null, "Quotation expired before approval");
      notify(tx, booking.technicianId, {
        type: "quotation_decided",
        title: "Your quotation expired before approval",
        body: `Send a revised quotation for ${booking.summary.title}.`,
        link: technicianLinks.job(quotation.bookingId),
        ...aboutBooking(quotation.bookingId, booking.requestId),
      });
      return { expired: true };
    }

    if (input.decision === "reject") {
      assertTransition(quotationTransitions, "submitted", "rejected", "customer");
      assertBookingStep(booking, "cancelled", "customer");
      const outcome = cancellationOutcome(booking.status, "customer", booking.inspectionFeeLkr);
      const [calendarEntry, payment] = await Promise.all([
        readCalendarEntry(tx, booking),
        tx.get(refs.payment(quotation.bookingId)),
      ]);
      tx.update(qSnap.ref, { status: "rejected", decisionReason: input.reason, decidedAt: now });
      // writeCancellation tells the technician the job closed.
      writeCancellation(tx, {
        bookingId: quotation.bookingId,
        booking,
        request: reqSnap.data() as ServiceRequestDoc | undefined,
        currentQuotation: null, // decided above
        restore: [],
        calendarEntry,
        payment,
        actor,
        reason: `Quotation rejected: ${input.reason}`,
        rejectedQuotation: input.reason ?? "",
        outcome,
      });
      return { expired: false };
    }

    const approve = input.decision === "approve";
    const to: BookingStatus = approve ? "confirmed" : "quote_rejected";
    assertBookingStep(booking, to, "customer");
    assertTransition(quotationTransitions, "submitted", target as "accepted" | "revision_requested", "customer");
    const previousAccepted =
      approve && booking.acceptedQuotationId ? await tx.get(refs.quotation(booking.acceptedQuotationId)) : null;
    const paymentSnap = approve ? await tx.get(refs.payment(quotation.bookingId)) : null;

    tx.update(qSnap.ref, {
      status: target,
      decidedAt: now,
      decisionReason: approve ? null : input.reason,
      ...(approve ? { acceptedAt: now } : {}),
    });
    if (previousAccepted?.exists) {
      assertTransition(quotationTransitions, "accepted", "superseded", "customer");
      tx.update(previousAccepted.ref, { status: "superseded", supersededAt: now });
    }
    tx.update(bSnap.ref, {
      status: to,
      updatedAt: now,
      ...(approve
        ? { acceptedQuotationId: input.quotationId, agreedTotalLkr: quotation.totalLkr, confirmedAt: now }
        : {}),
    });
    tx.update(reqSnap.ref, {
      bookingStatus: to,
      updatedAt: now,
      ...(approve ? { acceptedQuotationId: input.quotationId } : {}),
    });
    if (paymentSnap) paymentWrites.accepted(tx, paymentSnap, input.quotationId, quotation);
    notify(tx, booking.technicianId, {
      type: "quotation_decided",
      title: approve
        ? `Quotation approved: ${formatLkr(quotation.totalLkr)}`
        : "The customer asked for a revised quotation",
      body: approve
        ? `${booking.summary.title} is confirmed. You can start work.`
        : `${booking.summary.title}: ${input.reason ?? ""}`,
      link: technicianLinks.job(quotation.bookingId),
      ...aboutBooking(quotation.bookingId, booking.requestId),
    });
    recordBookingEvent(
      tx,
      quotation.bookingId,
      booking.status,
      to,
      actor,
      approve
        ? `Approved ${formatLkr(quotation.totalLkr)}${previousAccepted?.exists ? ` (was ${formatLkr(previousAccepted.get("totalLkr"))})` : ""}`
        : `Revision requested: ${input.reason}`,
    );
    return { expired: false };
  });
  if (result.expired) {
    throw new UserFacingError("This quotation has expired. The technician has been asked for a revised one.");
  }
}

// ── Cancellation ────────────────────────────────────────────────────────────

type CancellationWrite = {
  bookingId: string;
  booking: BookingDoc;
  request: ServiceRequestDoc | undefined;
  /** Pre-read current quotation, withdrawn if still pending. */
  currentQuotation: DocumentSnapshot | null;
  /** Pre-read not_selected offers/quotations to restore when the request reopens. */
  restore: DocumentSnapshot[];
  /** Pre-read calendar slot of a booked visit (see readCalendarEntry). */
  calendarEntry: DocumentSnapshot | null;
  /** Pre-read payment record, so money already paid is kept in the new total. */
  payment: DocumentSnapshot;
  /** Pre-read completion request and disagreement, closed with the job. */
  completion?: CompletionReads;
  actor: Actor;
  reason: string;
  /** Set when the customer closed the job by rejecting its quotation: their reason. */
  rejectedQuotation?: string;
  outcome: CancellationOutcome;
};

/** The technician's calendar slot for a booked visit, read before any write. */
function readCalendarEntry(tx: Transaction, booking: BookingDoc): Promise<DocumentSnapshot | null> {
  if (!booking.scheduledVisit) return Promise.resolve(null);
  return tx.get(refs.calendarSlot(booking.technicianId, booking.scheduledVisit));
}

/** All cancellation writes; every read must have happened before this is called. */
function writeCancellation(tx: Transaction, c: CancellationWrite) {
  const now = FieldValue.serverTimestamp();
  const { booking, request, actor, outcome } = c;
  tx.update(refs.booking(c.bookingId), {
    status: "cancelled",
    cancellation: {
      by: actor.role,
      actorId: actor.uid,
      reason: c.reason,
      fromStatus: booking.status,
      inspectionFeeDue: outcome.inspectionFeeDue,
      at: now,
    },
    updatedAt: now,
  });
  paymentWrites.cancelled(tx, c.payment, outcome.inspectionFeeDue ? booking.inspectionFeeLkr : 0);
  // Free the technician's booked visit slot, if this booking holds it.
  if (c.calendarEntry?.exists && c.calendarEntry.get("bookingId") === c.bookingId) tx.delete(c.calendarEntry.ref);
  closePendingReschedule(tx, c.bookingId, booking, "cancelled");
  if (c.completion) closeWithCancelledJob(tx, c.bookingId, c.completion, actor, c.reason);
  const about = aboutBooking(c.bookingId, booking.requestId);
  const feeNote = outcome.inspectionFeeDue ? ` The visit fee of ${formatLkr(booking.inspectionFeeLkr)} is due.` : "";
  if (actor.role !== "technician") {
    notify(tx, booking.technicianId, {
      ...(c.rejectedQuotation !== undefined
        ? {
            type: "quotation_decided" as const,
            title: "The customer rejected your quotation",
            body: `${booking.summary.title}: ${c.rejectedQuotation} The job is closed.${feeNote}`,
          }
        : {
            type: "booking_cancelled" as const,
            title: actor.role === "admin" ? "Job cancelled by the Handy Ceylon team" : "Job cancelled by the customer",
            body: `${booking.summary.title}: ${c.reason}`,
          }),
      link: technicianLinks.job(c.bookingId),
      ...about,
    });
  }
  notify(
    tx,
    booking.customerId,
    actor.role === "customer"
      ? {
          type: "booking_cancelled",
          title: c.rejectedQuotation !== undefined ? "You rejected the quotation and closed the job" : "Your job is cancelled",
          body: `${booking.summary.title}.${feeNote || " Nothing is due."}`,
          link: customerLinks.booking(c.bookingId),
          ...about,
        }
      : {
          type: "booking_cancelled",
          title: actor.role === "admin" ? "Job cancelled by the Handy Ceylon team" : "Job cancelled by the technician",
          body: `${booking.summary.title}: ${c.reason}${outcome.reopensRequest ? " Your request is open again for other technicians." : ""}`,
          link: customerLinks.request(booking.requestId),
          ...about,
        },
  );
  if (c.currentQuotation?.get("status") === "submitted") {
    assertTransition(quotationTransitions, "submitted", "withdrawn", actor.role);
    tx.update(c.currentQuotation.ref, { status: "withdrawn", decidedAt: now });
  }

  // Only touch the request if this booking is still the one it points at.
  if (request?.status === "assigned" && request.bookingId === c.bookingId) {
    if (outcome.reopensRequest) {
      const to: ServiceRequestStatus = isPastDeadline(request.expiresAt) ? "expired" : "open";
      assertTransition(serviceRequestTransitions, "assigned", to, "technician");
      tx.update(refs.request(booking.requestId), {
        status: to,
        selectedTechnicianId: null,
        bookingId: null,
        bookingStatus: null,
        acceptedQuotationId: null,
        updatedAt: now,
      });
      tx.set(refs.offer(booking.requestId, booking.technicianId), { status: "withdrawn", updatedAt: now }, { merge: true });
      if (to === "open") {
        // Give the other technicians' offers and quotations back to the customer.
        for (const snap of c.restore) {
          const isQuotation = snap.ref.parent.id === collections.quotations;
          if (isQuotation && isPastDeadline(snap.get("validUntil"))) continue;
          tx.update(snap.ref, isQuotation ? { status: "submitted", decidedAt: null } : { status: "pending", updatedAt: now });
        }
      }
      recordRequestEvent(tx, booking.requestId, "assigned", to, actor, `Technician withdrew: ${c.reason}`);
    } else {
      assertTransition(serviceRequestTransitions, "assigned", "cancelled", actor.role);
      tx.update(refs.request(booking.requestId), {
        status: "cancelled",
        bookingStatus: "cancelled",
        cancellation: { by: actor.role, actorId: actor.uid, reason: "booking_cancelled", note: c.reason, at: now },
        updatedAt: now,
      });
      recordRequestEvent(tx, booking.requestId, "assigned", "cancelled", actor, c.reason);
    }
  }
  recordBookingEvent(
    tx,
    c.bookingId,
    booking.status,
    "cancelled",
    actor,
    outcome.inspectionFeeDue ? `${c.reason} (visit fee ${formatLkr(booking.inspectionFeeLkr)} due)` : c.reason,
  );
}

/**
 * Who may cancel when is the bookingTransitions table. A technician pulling
 * out before arrival reopens the request (restoring other technicians' offers
 * or quotations), or expires it if its deadline passed; any other
 * cancellation closes the request.
 */
export async function cancelBooking(actor: Actor, input: CancelBookingInput): Promise<CancellationOutcome> {
  return db().runTransaction(async (tx) => {
    const bSnap = await tx.get(refs.booking(input.bookingId));
    const booking = requireParticipant(bSnap.data() as BookingDoc | undefined, actor);
    if (booking.status === "cancelled") {
      return { reopensRequest: false, inspectionFeeDue: booking.cancellation?.inspectionFeeDue ?? false };
    }
    if (!canTransition(bookingTransitions, booking.status, "cancelled", actor.role, booking.mode)) {
      throw new UserFacingError(
        booking.status === "completed"
          ? "This job is already completed."
          : `You can't cancel once the job is "${bookingStatusLabels[booking.status].toLowerCase()}". Contact Handy Ceylon support.`,
      );
    }
    const outcome = cancellationOutcome(booking.status, actor.role, booking.inspectionFeeLkr);
    const [reqSnap, quotationSnap, restoreOffers, restoreQuotes, calendarEntry, payment, completion] = await Promise.all([
      tx.get(refs.request(booking.requestId)),
      booking.currentQuotationId ? tx.get(refs.quotation(booking.currentQuotationId)) : Promise.resolve(null),
      outcome.reopensRequest ? tx.get(refs.offers(booking.requestId).where("status", "==", "not_selected")) : null,
      outcome.reopensRequest
        ? tx.get(refs.quotations().where("requestId", "==", booking.requestId).where("status", "==", "not_selected"))
        : null,
      readCalendarEntry(tx, booking),
      tx.get(refs.payment(input.bookingId)),
      readCompletion(tx, input.bookingId, booking),
    ]);
    writeCancellation(tx, {
      bookingId: input.bookingId,
      booking,
      completion,
      request: reqSnap.data() as ServiceRequestDoc | undefined,
      currentQuotation: quotationSnap,
      calendarEntry,
      payment,
      restore: [...(restoreOffers?.docs ?? []), ...(restoreQuotes?.docs ?? [])],
      actor,
      reason: input.reason,
      outcome,
    });
    if (actor.role === "admin") {
      recordAudit(tx, actor, {
        action: "job_cancelled",
        target: jobTarget(input.bookingId, booking.summary.title),
        reason: input.reason,
        changes: [
          { field: "Status", from: bookingStatusLabels[booking.status], to: bookingStatusLabels.cancelled },
          ...(outcome.inspectionFeeDue ? [{ field: "Visit fee due", from: null, to: formatLkr(booking.inspectionFeeLkr) }] : []),
        ],
      });
    }
    return outcome;
  });
}

// ── Reads ───────────────────────────────────────────────────────────────────

/** Serialisable quotation; a pending one past its validUntil reads as expired. */
export function toQuotationView(id: string, q: QuotationDoc): QuotationView {
  const expired = q.status === "submitted" && q.validUntil && isPastDeadline(q.validUntil);
  return {
    id,
    status: expired ? "expired" : q.status,
    version: q.version,
    mode: q.mode,
    technicianId: q.technicianId,
    inspectionFindings: q.inspectionFindings ?? null,
    lineItems: q.lineItems,
    labourLkr: q.labourLkr,
    materialsLkr: q.materialsLkr,
    additionalLkr: q.additionalLkr,
    inspectionFeeLkr: q.inspectionFeeLkr,
    totalLkr: q.totalLkr,
    estimatedDurationHours: q.estimatedDurationHours,
    exclusions: q.exclusions ?? null,
    assumptions: q.assumptions ?? null,
    notes: q.notes,
    revisionOfQuotationId: q.revisionOfQuotationId ?? null,
    revisionReason: q.revisionReason ?? null,
    differences: q.differences ?? null,
    decisionReason: q.decisionReason ?? null,
    createdAt: iso(q.createdAt)!,
    validUntil: iso(q.validUntil) ?? iso(q.createdAt)!,
    decidedAt: iso(q.decidedAt),
    acceptedAt: iso(q.acceptedAt),
  };
}

function toSummary(id: string, b: BookingDoc): BookingSummaryView {
  return {
    id,
    requestId: b.requestId,
    mode: b.mode,
    status: b.status,
    title: b.summary.title,
    serviceName: b.summary.serviceName,
    city: b.summary.city,
    district: b.summary.district,
    inspectionFeeLkr: b.inspectionFeeLkr,
    agreedTotalLkr: b.agreedTotalLkr,
    createdAt: iso(b.createdAt)!,
    updatedAt: iso(b.updatedAt)!,
  };
}

export async function listTechnicianBookings(technicianUid: string, limit = 50): Promise<BookingSummaryView[]> {
  const snap = await refs
    .bookings()
    .where("technicianId", "==", technicianUid)
    .orderBy("updatedAt", "desc")
    .limit(limit)
    .get();
  return snap.docs.map((d) => toSummary(d.id, d.data() as BookingDoc));
}

export const bookingGroups = ["all", "active", "completed", "cancelled"] as const;
export type BookingGroup = (typeof bookingGroups)[number];

const inGroup = (status: BookingStatus, group: BookingGroup) =>
  group === "all" ||
  (group === "active" ? !finishedBookingStatuses.includes(status) : status === group);

/** One page of a customer's or technician's own bookings, most recently updated first. */
export async function listBookingsPage(
  party: { role: "customer" | "technician"; uid: string },
  group: BookingGroup,
  page: PageRequest,
  pageSize = PAGE_SIZE,
): Promise<Page<BookingSummaryView>> {
  const field = party.role === "customer" ? "customerId" : "technicianId";
  const after = await resolveCursor(refs.bookings(), page.after);
  // Never page into someone else's records, whatever cursor is passed.
  const cursor = after && after.get(field) === party.uid ? after : null;
  return scanPage({
    query: refs.bookings().where(field, "==", party.uid).orderBy("updatedAt", "desc"),
    after: cursor,
    pageSize,
    batchSize: group === "all" ? undefined : 60,
    keep: (docs) =>
      docs.map((d) => {
        const b = d.data() as BookingDoc;
        return inGroup(b.status, group) ? toSummary(d.id, b) : null;
      }),
  });
}

/** The booking for one of its participants (or an admin); null for anyone else. */
export async function getBookingView(viewer: Actor, bookingId: string): Promise<BookingView | null> {
  const snap = await refs.booking(bookingId).get();
  if (!snap.exists) return null;
  const booking = snap.data() as BookingDoc;
  const allowed =
    viewer.role === "admin" ||
    (viewer.role === "customer" && booking.customerId === viewer.uid) ||
    (viewer.role === "technician" && booking.technicianId === viewer.uid);
  if (!allowed) return null;

  const [quotationSnap, historySnap, techSnap, paymentSnap, reschedules, completions] = await Promise.all([
    refs.quotations().where("bookingId", "==", bookingId).get(),
    refs.bookingHistory(bookingId).orderBy("at", "asc").get(),
    refs.technician(booking.technicianId).get(),
    refs.payment(bookingId).get(),
    listReschedules(bookingId),
    booking.currentCompletionId ? toCompletionViews(bookingId) : [],
  ]);
  const pendingReschedule = reschedules.find((r) => r.id === booking.pendingRescheduleId && r.status === "pending");
  const party = viewer.role === "admin" ? null : viewer.role;
  const quotations = quotationSnap.docs
    .map((d) => toQuotationView(d.id, d.data() as QuotationDoc))
    .sort((a, b) => b.version - a.version);

  const active = !finishedBookingStatuses.includes(booking.status);
  const role = viewer.role;
  const settlingCompletion = booking.status === "completion_requested" || booking.status === "completion_disputed";
  const current = quotations.find((q) => q.id === booking.currentQuotationId);
  const can = (to: BookingStatus) => canTransition(bookingTransitions, booking.status, to, role, booking.mode);
  const payment = paymentSnap.data() as PaymentDoc | undefined;

  return {
    ...toSummary(snap.id, booking),
    customerId: booking.customerId,
    technicianId: booking.technicianId,
    etaMinutes: booking.etaMinutes,
    scheduledVisit: booking.scheduledVisit ?? null,
    technicianMessage: booking.technicianMessage,
    visitConfirmedAt: iso(booking.visitConfirmedAt),
    enRouteAt: iso(booking.enRouteAt),
    arrivedAt: iso(booking.arrivedAt),
    confirmedAt: iso(booking.confirmedAt),
    workStartedAt: iso(booking.workStartedAt),
    completedAt: iso(booking.completedAt),
    quotationCount: booking.quotationCount,
    acceptedQuotationId: booking.acceptedQuotationId,
    conversationId: booking.conversationId ?? null,
    cancellation: booking.cancellation
      ? {
          by: booking.cancellation.by,
          reason: booking.cancellation.reason,
          fromStatus: booking.cancellation.fromStatus,
          inspectionFeeDue: booking.cancellation.inspectionFeeDue,
          at: iso(booking.cancellation.at)!,
        }
      : null,
    payment: payment
      ? {
          status: payment.status,
          visitFeeLkr: payment.visitFeeLkr,
          repairChargesLkr: payment.repairChargesLkr,
          totalDueLkr: payment.totalDueLkr,
        }
      : null,
    technician: techSnap.exists ? toTechnicianView(techSnap.id, techSnap.data() as TechnicianDoc, active) : null,
    quotations,
    history: historySnap.docs.map((d) => {
      const e = d.data() as BookingStatusEventDoc;
      return { from: e.from, to: e.to, actorRole: e.actorRole, note: e.note, at: iso(e.at)! };
    }),
    reschedules,
    completions,
    disputeCaseId: booking.disputeCaseId ?? null,
    allowed: {
      steps: bookingSteps.filter((step) => {
        const def = stepDefinitions[step];
        if (def.role !== role || !can(def.to) || !stepApplies(step, booking.status)) return false;
        return def.to !== "work_in_progress" || Boolean(booking.acceptedQuotationId);
      }),
      submitQuotation:
        role === "technician" && can("awaiting_customer_approval") && booking.quotationCount < MAX_QUOTATION_VERSIONS,
      quotationIsPriceChange: Boolean(booking.acceptedQuotationId),
      decideQuotationId:
        role === "customer" && booking.status === "awaiting_customer_approval" && current?.status === "submitted"
          ? current.id
          : null,
      // While completion is being decided, administrators cancel through that decision.
      cancel: can("cancelled") && !settlingCompletion ? cancellationOutcome(booking.status, role, booking.inspectionFeeLkr) : null,
      requestReschedule:
        party !== null &&
        canReschedule(booking.mode, booking.status) &&
        !pendingReschedule &&
        reschedules.length < MAX_RESCHEDULE_REQUESTS,
      respondRescheduleId: party && pendingReschedule && pendingReschedule.requestedBy !== party ? pendingReschedule.id : null,
      withdrawRescheduleId: party && pendingReschedule?.requestedBy === party ? pendingReschedule.id : null,
      requestCompletion: role === "technician" && can("completion_requested") && Boolean(booking.acceptedQuotationId),
      withdrawCompletionId:
        role === "technician" && booking.status === "completion_requested" ? (booking.currentCompletionId ?? null) : null,
      answerCompletionId: role === "customer" && settlingCompletion ? (booking.currentCompletionId ?? null) : null,
      decideCompletion: role === "admin" && settlingCompletion,
    },
  };
}
