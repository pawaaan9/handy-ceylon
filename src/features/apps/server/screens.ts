import "server-only";

import { listAddresses } from "@/features/addresses/server/repository";
import { getApplicationStatus } from "@/features/auth/server/dal";
import { MAX_QUOTATION_VERSIONS, bookingIdSchema } from "@/features/bookings/schemas";
import { bookingStage, bookingStages, nextStepText, type Audience } from "@/features/bookings/stages";
import { parseQueueFilters } from "@/features/bookings/queue";
import { getTechnicianRequestView, listRemoteQuotations, listVisitOffers } from "@/features/bookings/server/quotes";
import {
  bookingGroups,
  browseAvailableRequests,
  countAvailableTechnicians,
  getBookingView,
  listBookingsPage,
} from "@/features/bookings/server/repository";
import type { BookingSummaryView, BookingView } from "@/features/bookings/views";
import { getCatalogue } from "@/features/catalogue/server/queries";
import { conversationIdSchema } from "@/features/messages/schemas";
import { conversationRef } from "@/features/messages/server/access";
import { getConversation } from "@/features/messages/server/repository";
import {
  countUnreadNotifications,
  listNotificationsPage,
  listRequestNotifications,
  type NotificationView,
} from "@/features/notifications/server/notify";
import { orderIdSchema } from "@/features/payments/schemas";
import {
  getOwnAttempt,
  getPaymentView,
  getSettledEarnings,
  listEarnings,
  listOwnAttempts,
  type AttemptView,
  type PaymentView,
} from "@/features/payments/server/queries";
import { getPaymentConfig } from "@/config/payments.server";
import { requestIdSchema } from "@/features/requests/schemas";
import { getCustomerRequest, getRequestForViewer, listCustomerRequests, listCustomerRequestsPage } from "@/features/requests/server/repository";
import { reportedBy } from "@/features/reviews/server/moderation";
import { getBookingReview, getRating, listTechnicianReviews } from "@/features/reviews/server/repository";
import { caseIdSchema, type CaseView } from "@/features/support/schemas";
import { getCase, listCasesForBooking, listOwnCases } from "@/features/support/server/repository";
import { parseCompareIds, parseDirectoryFilters } from "@/features/technicians/directory";
import { getApplication } from "@/features/technicians/server/applications";
import { getDirectoryTechnician, getDirectoryTechnicians, listDirectory } from "@/features/technicians/server/directory";
import { getWorkspaceOverview, type WorkspaceOverview } from "@/features/technicians/server/overview";
import { getTechnicianProfileView, listUpcomingVisits, signDocumentLinks } from "@/features/technicians/server/workspace";
import type { ConversationDoc } from "@/lib/firestore/models";
import type { Translator } from "@/i18n/translate";
import { requestTranslator } from "@/i18n/request";
import { parsePageRequest, type Page } from "@/lib/pagination";

import { describeConversation, listConversations } from "./conversations";
import { NotFound, caller, type Access } from "./respond";

/**
 * What each screen of the phone apps shows: the same reads as the matching
 * page of the website, for the person asking. Views made for pages can hold
 * more than the page prints, so anything meant for administrators is left out
 * here by naming what is sent. Sentences the server wrote are translated.
 */
export type Params = Record<string, string | string[] | undefined>;
export type Screen = { access: Access; /** Anyone may keep a copy for this many seconds. */ keepSeconds?: number; read: (params: Params) => Promise<unknown> };

const customer = (read: Screen["read"]): Screen => ({ access: ["customer"], read });
const technician = (read: Screen["read"]): Screen => ({ access: ["technician"], read });
const both = (read: Screen["read"]): Screen => ({ access: ["customer", "technician"], read });

/** Part of a screen that may fail without taking the rest with it: null then. */
const orNull = <T>(what: string, part: Promise<T>): Promise<T | null> =>
  part.catch((error) => {
    console.error(`[apps] ${what} failed`, error);
    return null;
  });

function idFrom(schema: { safeParse: (v: unknown) => { success: boolean; data?: string } }, value: unknown): string {
  const id = schema.safeParse(value);
  if (!id.success || !id.data) throw new NotFound();
  return id.data;
}
const found = <T>(value: T | null | undefined): T => {
  if (value === null || value === undefined) throw new NotFound();
  return value;
};
const ownerOf = async () => (await caller()).uid;

// ── Words ───────────────────────────────────────────────────────────────────

const news = (t: Translator, items: NotificationView[]) => items.map((n) => ({ ...n, title: t.message(n.title), body: t.message(n.body) }));

const stageOf = (t: Translator, b: Pick<BookingSummaryView, "mode" | "status">, audience: Audience) => {
  const { index, count, label } = bookingStage(b);
  return { index, count, label: t(label), next: t(nextStepText(b.status, audience, b.mode)) };
};
const summary = (t: Translator, b: BookingSummaryView, audience: Audience) => ({ ...b, stage: stageOf(t, b, audience) });
const summaries = (t: Translator, page: Page<BookingSummaryView>, audience: Audience) => ({ ...page, items: page.items.map((b) => summary(t, b, audience)) });

function job(t: Translator, b: BookingView, audience: Audience) {
  const from = b.cancellation?.fromStatus;
  return {
    ...b,
    stage: { ...stageOf(t, b.status === "cancelled" && from ? { mode: b.mode, status: from } : b, audience), next: t(nextStepText(b.status, audience, b.mode)) },
    stages: bookingStages[b.mode].map((s) => t(s.label)),
    history: b.history.map((h) => ({ ...h, note: h.note && t.message(h.note) })),
  };
}

function account(t: Translator, p: PaymentView | null) {
  if (!p) return null;
  return {
    ...p,
    lines: p.lines.map((l) => ({ ...l, label: t.message(l.label) })),
    refunds: p.refunds.map(({ id, amountLkr, status, reason, decisionReason, createdAt }) => ({ id, amountLkr, status, reason, decisionReason, createdAt })),
    ledger: p.ledger.map((e) => ({ ...e, note: e.note && t.message(e.note) })),
  };
}

/** One of the customer's own checkouts, without what administrators wrote about it. */
const attempt = ({ id, bookingId, title, environment, purpose, amountLkr, refundedLkr, status, providerPending, providerPaymentId, createdAt, completedAt }: AttemptView) => ({
  id, bookingId, title, environment, purpose, amountLkr, refundedLkr, status, providerPending, providerPaymentId, createdAt, completedAt,
});

const supportCase = (t: Translator, c: CaseView) => ({ ...c, events: c.events.map((e) => ({ ...e, body: e.body && e.type !== "message" ? t.message(e.body) : e.body })) });

function workspace(t: Translator, o: WorkspaceOverview) {
  const list = (items: BookingSummaryView[]) => items.map((b) => summary(t, b, "technician"));
  const part = <T, R>(section: { ok: true; data: T } | { ok: false }, map: (data: T) => R) => (section.ok ? map(section.data) : null);
  return {
    requests: part(o.requests, (r) => ({ ...r, technician: r.technician && readiness(t, r.technician) })),
    jobs: part(o.jobs, (j) => ({ assigned: list(j.assigned), awaitingDecision: list(j.awaitingDecision), activeWork: list(j.activeWork), completed: list(j.completed) })),
    upcomingVisits: part(o.upcomingVisits, (v) => v),
    pendingOffers: part(o.pendingOffers, (p) => p),
    quotations: part(o.quotations, (q) => q),
    unread: part(o.notifications, (n) => n.unread),
  };
}
const readiness = <T extends { blockedReason: string | null }>(t: Translator, r: T): T => ({ ...r, blockedReason: r.blockedReason && t.message(r.blockedReason) });

async function reviewsOf(viewerUid: string, technicianId: string, params: Params) {
  const [rating, page] = await Promise.all([getRating(technicianId), listTechnicianReviews(technicianId, parsePageRequest(params))]);
  const reported = await reportedBy(viewerUid, page.items.map((r) => r.id));
  return { rating, page: { ...page, items: page.items.map((r) => ({ ...r, reported: reported.has(r.id) })) } };
}

const groupOf = (value: unknown, otherwise: (typeof bookingGroups)[number]) => bookingGroups.find((g) => g === value) ?? otherwise;
const RECENT_REQUESTS = 50;
const technicianIdSchema = { safeParse: (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? { success: true, data: v } : { success: false }) };

// ── Screens ─────────────────────────────────────────────────────────────────

export const appScreens: Readonly<Record<string, Screen>> = {
  /** The services on offer, for people without an account too. */
  catalogue: {
    access: "anyone",
    keepSeconds: 300,
    read: async () => {
      const result = await getCatalogue();
      if (result.status !== "ok") throw new Error("the catalogue couldn't be loaded");
      return result.catalogue;
    },
  },

  notifications: both(async (params) => {
    const [t, uid] = await Promise.all([requestTranslator(), ownerOf()]);
    const [page, unread] = await Promise.all([listNotificationsPage(uid, parsePageRequest(params)), countUnreadNotifications(uid)]);
    return { page: { ...page, items: news(t, page.items) }, unread };
  }),

  conversations: both(async () => listConversations(await ownerOf())),

  conversation: both(async ({ id: raw }) => {
    const id = idFrom(conversationIdSchema, raw);
    const [t, uid] = await Promise.all([requestTranslator(), ownerOf()]);
    const conversation = found(await getConversation(uid, id));
    const about = await describeConversation(uid, id, (await conversationRef(id).get()).data() as ConversationDoc);
    const { posting } = conversation;
    return { ...conversation, ...about, posting: posting.canPost ? posting : { ...posting, reason: t.message(posting.reason) } };
  }),

  // ── Customers ─────────────────────────────────────────────────────────────

  "customer/home": customer(async () => {
    const [t, uid] = await Promise.all([requestTranslator(), ownerOf()]);
    const [requests, active, unread, addresses, applicationStatus] = await Promise.all([
      orNull("requests", listCustomerRequests(uid, RECENT_REQUESTS)),
      orNull("jobs", listBookingsPage({ role: "customer", uid }, "active", { after: null, trail: [] }, 5)),
      orNull("unread", countUnreadNotifications(uid)),
      listAddresses(uid),
      getApplicationStatus(uid),
    ]);
    return { requests, jobs: active && active.items.map((b) => summary(t, b, "customer")), unread, defaultAddress: addresses.find((a) => a.isDefault) ?? null, applicationStatus };
  }),

  "customer/addresses": customer(async () => listAddresses(await ownerOf())),
  "customer/requests": customer(async (params) => listCustomerRequestsPage(await ownerOf(), parsePageRequest(params))),

  "customer/request": customer(async ({ id: raw }) => {
    const id = idFrom(requestIdSchema, raw);
    const [t, uid] = await Promise.all([requestTranslator(), ownerOf()]);
    const request = found(await getCustomerRequest(uid, id));
    const waiting = request.status === "open";
    const [available, offers, quotations, updates] = await Promise.all([
      waiting
        ? orNull("availability", countAvailableTechnicians(request.categoryId, request.district, { requireOnline: request.mode === "urgent", serviceId: request.serviceId }))
        : null,
      waiting && request.mode === "quote_visit" ? listVisitOffers(uid, id) : null,
      waiting && request.mode === "quote_online" ? listRemoteQuotations(uid, id) : null,
      orNull("updates", listRequestNotifications(uid, id)),
    ]);
    return { request, available, offers, quotations, updates: updates && news(t, updates) };
  }),

  "customer/bookings": customer(async (params) => {
    const [t, uid] = await Promise.all([requestTranslator(), ownerOf()]);
    return summaries(t, await listBookingsPage({ role: "customer", uid }, groupOf(params.status, "all"), parsePageRequest(params)), "customer");
  }),

  "customer/booking": customer(async ({ id: raw }) => {
    const id = idFrom(bookingIdSchema, raw);
    const [t, uid] = await Promise.all([requestTranslator(), ownerOf()]);
    const viewer = { uid, role: "customer" as const };
    const booking = found(await getBookingView(viewer, id));
    const [request, updates, payment, review, cases] = await Promise.all([
      getCustomerRequest(uid, booking.requestId),
      orNull("updates", listRequestNotifications(uid, booking.requestId)),
      orNull("payment", getPaymentView(viewer, id)),
      booking.status === "completed" ? orNull("review", getBookingReview(uid, id)) : null,
      orNull("cases", listCasesForBooking(uid, id)),
    ]);
    return { booking: job(t, booking, "customer"), request, updates: updates && news(t, updates), payment: account(t, payment), review, cases };
  }),

  "customer/technicians": customer(async (params) => listDirectory(parseDirectoryFilters(params), parsePageRequest(params))),
  "customer/technician": customer(async (params) => {
    const technicianId = idFrom(technicianIdSchema, params.id);
    // Unknown, pending, rejected or suspended technicians all look the same: not listed.
    const profile = found(await getDirectoryTechnician(technicianId));
    return { technician: profile, reviews: await orNull("reviews", reviewsOf(await ownerOf(), technicianId, params)) };
  }),
  "customer/compare": customer(async (params) => getDirectoryTechnicians(parseCompareIds(params), parseDirectoryFilters(params).date)),

  "customer/payments": customer(async (params) => {
    const page = await listOwnAttempts(await ownerOf(), parsePageRequest(params));
    return { ...page, items: page.items.map(attempt) };
  }),
  "customer/payment": customer(async ({ id }) => attempt(found(await getOwnAttempt(await ownerOf(), idFrom(orderIdSchema, id))))),

  "customer/cases": customer(async (params) => listOwnCases(await ownerOf(), parsePageRequest(params))),
  "customer/case": customer(async ({ id }) => {
    const [t, uid] = await Promise.all([requestTranslator(), ownerOf()]);
    return supportCase(t, found(await getCase({ uid, role: "customer" }, idFrom(caseIdSchema, id))));
  }),

  // ── Technicians ───────────────────────────────────────────────────────────

  /** For someone applying, who is still a customer, and for an approved technician. */
  "technician/application": both(async () => {
    const application = await getApplication(await ownerOf());
    if (!application) return null;
    const { reviewedBy, ...own } = application;
    void reviewedBy; // which administrator decided is not the applicant's business
    return own;
  }),

  "technician/home": technician(async () => {
    const [t, uid] = await Promise.all([requestTranslator(), ownerOf()]);
    const [profile, overview] = await Promise.all([getTechnicianProfileView(uid), getWorkspaceOverview(uid)]);
    return { profile: found(profile), ...workspace(t, overview) };
  }),

  "technician/profile": technician(async () => {
    const profile = found(await getTechnicianProfileView(await ownerOf()));
    const [documents, applicationDocuments] = await Promise.all([
      signDocumentLinks(profile.documents.map((d) => d.path)),
      signDocumentLinks(profile.applicationDocuments.map((d) => d.path)),
    ]);
    return { ...profile, documents, applicationDocuments };
  }),

  "technician/calendar": technician(async () => {
    const uid = await ownerOf();
    const [profile, visits] = await Promise.all([getTechnicianProfileView(uid), orNull("visits", listUpcomingVisits(uid))]);
    const { workingDays, workingHours, unavailableDates, availability, verificationStatus } = found(profile);
    return { workingDays, workingHours, unavailableDates, availability, verificationStatus, visits };
  }),

  "technician/requests": technician(async (params) => {
    const [t, uid] = await Promise.all([requestTranslator(), ownerOf()]);
    const [profile, catalogue] = await Promise.all([getTechnicianProfileView(uid), getCatalogue()]);
    const categoryIds = profile?.categoryIds ?? [];
    const offered = (catalogue.status === "ok" ? catalogue.catalogue.services : []).filter((s) => {
      const chosen = profile?.servicesByCategory[s.categoryId] ?? [];
      return categoryIds.includes(s.categoryId) && (chosen.length === 0 || chosen.includes(s.id));
    });
    const districts = profile?.serviceDistricts ?? [];
    const filters = parseQueueFilters(params, { categoryIds, serviceIds: offered.map((s) => s.id), districts });
    const { technician: ready, page } = await browseAvailableRequests(uid, filters, parsePageRequest(params));
    return { technician: ready && readiness(t, ready), page, covered: { categoryIds, serviceIds: offered.map((s) => s.id), districts } };
  }),

  "technician/request": technician(async ({ id }) => {
    const [t, uid] = await Promise.all([requestTranslator(), ownerOf()]);
    // Not eligible and never responded: indistinguishable from missing.
    const request = found(await getTechnicianRequestView(uid, idFrom(requestIdSchema, id)));
    const { exists } = await conversationRef(request.conversationId).get();
    return { ...readiness(t, request), conversationId: exists ? request.conversationId : null, canQuoteAgain: request.myQuotations.length < MAX_QUOTATION_VERSIONS };
  }),

  "technician/jobs": technician(async (params) => {
    const [t, uid] = await Promise.all([requestTranslator(), ownerOf()]);
    return summaries(t, await listBookingsPage({ role: "technician", uid }, groupOf(params.status, "active"), parsePageRequest(params)), "technician");
  }),

  "technician/job": technician(async ({ id: raw }) => {
    const id = idFrom(bookingIdSchema, raw);
    const [t, uid] = await Promise.all([requestTranslator(), ownerOf()]);
    const viewer = { uid, role: "technician" as const };
    const booking = found(await getBookingView(viewer, id));
    const [request, payment, dispute] = await Promise.all([
      // Address and contact are only readable while this technician is the one assigned.
      getRequestForViewer(viewer, booking.requestId),
      orNull("payment", getPaymentView(viewer, id)),
      booking.disputeCaseId ? orNull("case", getCase(viewer, booking.disputeCaseId)) : null,
    ]);
    const mayContact = booking.status !== "cancelled";
    return {
      booking: job(t, booking, "technician"),
      request: request && { ...request, address: mayContact ? request.address : null, accessInstructions: mayContact ? request.accessInstructions : null },
      payment: account(t, payment),
      dispute: dispute && supportCase(t, dispute),
    };
  }),

  "technician/earnings": technician(async (params) => {
    const uid = await ownerOf();
    const [page, settled] = await Promise.all([listEarnings(uid, parsePageRequest(params)), orNull("settled", getSettledEarnings(uid))]);
    return { page, settled, environment: getPaymentConfig().environment };
  }),

  "technician/reviews": technician(async (params) => {
    const uid = await ownerOf();
    return reviewsOf(uid, uid, params);
  }),
};
