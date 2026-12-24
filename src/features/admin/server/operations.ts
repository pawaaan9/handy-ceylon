import "server-only";

import type { QueryDocumentSnapshot, Timestamp } from "firebase-admin/firestore";

import {
  bookingStatuses,
  finishedBookingStatuses,
  serviceRequestStatuses,
  type BookingMode,
  type BookingStatus,
  type OfferStatus,
  type QuotationStatus,
  type ServiceRequestStatus,
} from "@/features/bookings/types";
import type { VisitSlot } from "@/features/bookings/schemas";
import type { Urgency } from "@/features/requests/types";
import { getRequestForViewer } from "@/features/requests/server/repository";
import type { RequestDetailView } from "@/features/requests/views";
import { adminDb } from "@/lib/firebase/admin";
import { collections, subcollections } from "@/lib/firestore/collections";
import type { BookingDoc, OfferDoc, QuotationDoc, ServiceRequestDoc } from "@/lib/firestore/models";
import { displayNames } from "@/lib/firestore/names";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import { maskEmail, maskMobile } from "@/lib/format";
import { PAGE_SIZE, type Page, type PageRequest } from "@/lib/pagination";

import { assertAdmin, type AdminActor } from "./actor";
import type { MaskedContact } from "./people";

import {
  looksLikeId,
  matchesAdminFilters,
  matchesSearch,
  type AdminJobFilters,
  type AdminJobGroup,
  type AdminRequestFilters,
} from "../filters";

/**
 * Admin oversight of requests and jobs: paginated, filtered and searchable.
 * Every function checks the caller is an administrator itself — pages also
 * use requireRole(["admin"]), but these never rely on that alone.
 */

const db = () => adminDb();
const requests = () => db().collection(collections.serviceRequests);
const bookings = () => db().collection(collections.bookings);
const iso = (t: unknown) => (t as Timestamp | null | undefined)?.toDate().toISOString() ?? null;
/** Text search reads more records per page than a plain list, so it is capped separately. */
const SEARCH_SCAN_LIMIT = 1_000;

// ── Requests ────────────────────────────────────────────────────────────────

export type AdminRequestRow = {
  id: string;
  mode: BookingMode;
  status: ServiceRequestStatus;
  bookingStatus: BookingStatus | null;
  bookingId: string | null;
  title: string;
  categoryName: string;
  serviceName: string;
  city: string;
  district: string;
  urgency: Urgency;
  customerName: string;
  offerCount: number;
  quotationCount: number;
  createdAt: string | null;
};

function toRequestRow(id: string, r: ServiceRequestDoc, customerName: string): AdminRequestRow {
  return {
    id,
    mode: r.mode,
    status: r.status,
    bookingStatus: r.bookingStatus ?? null,
    bookingId: r.bookingId ?? null,
    title: r.title,
    categoryName: r.catalogue.categoryName,
    serviceName: r.catalogue.serviceName,
    city: r.city,
    district: r.district,
    urgency: r.urgency,
    customerName,
    offerCount: r.offerCount ?? 0,
    quotationCount: r.quotationCount ?? 0,
    createdAt: iso(r.createdAt),
  };
}

/**
 * Requests newest first. The status filter runs in Firestore; type, district,
 * category and search are applied while scanning. A search that is a request
 * id jumps straight to it; otherwise every word must appear in the title,
 * service, area, customer name or id.
 */
export async function listAdminRequests(
  actor: AdminActor,
  filters: AdminRequestFilters,
  page: PageRequest,
  pageSize = PAGE_SIZE,
): Promise<Page<AdminRequestRow>> {
  assertAdmin(actor);
  if (!page.after && looksLikeId(filters.q, filters.rawQ)) {
    const snap = await requests().doc(filters.rawQ!).get();
    if (snap.exists) {
      const r = snap.data() as ServiceRequestDoc;
      const names = await displayNames(collections.customers, [r.customerId]);
      return { items: [toRequestRow(snap.id, r, names.get(r.customerId) ?? "Unknown customer")], nextAfter: null, partial: false };
    }
  }
  let query = filters.status ? requests().where("status", "==", filters.status) : requests();
  query = query.orderBy("createdAt", "desc");
  return scanPage({
    query,
    after: await resolveCursor(requests(), page.after),
    pageSize,
    batchSize: filters.q ? 100 : pageSize + 1,
    maxScan: filters.q ? SEARCH_SCAN_LIMIT : 600,
    keep: async (docs: QueryDocumentSnapshot[]) => {
      const candidates = docs.map((d) => ({ id: d.id, r: d.data() as ServiceRequestDoc }));
      const names = await displayNames(
        collections.customers,
        candidates.filter(({ r }) => matchesAdminFilters(r, filters)).map(({ r }) => r.customerId),
      );
      return candidates.map(({ id, r }) => {
        if (!matchesAdminFilters(r, filters)) return null;
        const customerName = names.get(r.customerId) ?? "Unknown customer";
        const text = [id, r.title, r.catalogue.categoryName, r.catalogue.serviceName, r.city, r.district, customerName, r.customerId];
        return matchesSearch(text, filters.q) ? toRequestRow(id, r, customerName) : null;
      });
    },
  });
}

/** Totals per request status, for the filter tabs. */
export async function countAdminRequests(actor: AdminActor): Promise<Record<ServiceRequestStatus | "all", number>> {
  assertAdmin(actor);
  const count = async (q: FirebaseFirestore.Query) => (await q.count().get()).data().count;
  const [all, ...byStatus] = await Promise.all([
    count(requests()),
    ...serviceRequestStatuses.map((s) => count(requests().where("status", "==", s))),
  ]);
  return Object.fromEntries([["all", all], ...serviceRequestStatuses.map((s, i) => [s, byStatus[i]])]) as Record<
    ServiceRequestStatus | "all",
    number
  >;
}

export type AdminOfferView = {
  technicianId: string;
  technicianName: string;
  status: OfferStatus;
  inspectionFeeLkr: number | null;
  etaMinutes: number | null;
  proposedVisits: VisitSlot[];
  chosenVisit: VisitSlot | null;
  message: string | null;
  bookingId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export type AdminQuotationView = {
  id: string;
  technicianId: string;
  technicianName: string;
  bookingId: string | null;
  status: QuotationStatus;
  version: number;
  totalLkr: number;
  inspectionFeeLkr: number;
  revisionReason: string | null;
  isRevision: boolean;
  decisionReason: string | null;
  createdAt: string | null;
  decidedAt: string | null;
};

export type AdminRequestDetail = {
  /** Without the exact address and access instructions: those are shown on request (see people.ts). */
  request: Omit<RequestDetailView, "address" | "accessInstructions">;
  customer: { uid: string; name: string; contact: MaskedContact };
  assignedTechnician: { uid: string; name: string } | null;
  offers: AdminOfferView[];
  quotations: AdminQuotationView[];
};

/**
 * One request for an administrator: the request with its history, the
 * customer with masked contact details, and every technician response (offers
 * and quotations in all states, including revisions).
 */
export async function getAdminRequestDetail(actor: AdminActor, requestId: string): Promise<AdminRequestDetail | null> {
  assertAdmin(actor);
  const found = await getRequestForViewer({ uid: actor.uid, role: "admin" }, requestId);
  if (!found) return null;
  const { address, accessInstructions, ...request } = found;
  void address; // private: only revealContact sends these
  void accessInstructions;
  const [requestSnap, offerSnap, quotationSnap] = await Promise.all([
    requests().doc(requestId).get(),
    requests().doc(requestId).collection(subcollections.offers).get(),
    db().collection(collections.quotations).where("requestId", "==", requestId).orderBy("createdAt", "desc").get(),
  ]);
  const customerId = requestSnap.get("customerId") as string;
  const offers = offerSnap.docs.map((d) => d.data() as OfferDoc);
  const quotations = quotationSnap.docs.map((d) => ({ id: d.id, q: d.data() as QuotationDoc }));
  const [customerSnap, technicianNames] = await Promise.all([
    db().collection(collections.customers).doc(customerId).get(),
    displayNames(collections.technicians, [
      request.selectedTechnicianId,
      ...offers.map((o) => o.technicianId),
      ...quotations.map(({ q }) => q.technicianId),
    ]),
  ]);
  const techName = (uid: string) => technicianNames.get(uid) ?? "Unknown technician";

  return {
    request,
    customer: {
      uid: customerId,
      name: String(customerSnap.get("displayName") ?? "Unknown customer"),
      contact: {
        email: maskEmail(customerSnap.get("email") as string | undefined),
        phoneNumber: maskMobile(customerSnap.get("phoneNumber") as string | undefined),
      },
    },
    assignedTechnician: request.selectedTechnicianId
      ? { uid: request.selectedTechnicianId, name: techName(request.selectedTechnicianId) }
      : null,
    offers: offers
      .map((o) => ({
        technicianId: o.technicianId,
        technicianName: techName(o.technicianId),
        status: o.status,
        inspectionFeeLkr: o.inspectionFeeLkr ?? null,
        etaMinutes: o.etaMinutes ?? null,
        proposedVisits: o.proposedVisits ?? [],
        chosenVisit: o.chosenVisit ?? null,
        message: o.message ?? null,
        bookingId: o.bookingId ?? null,
        createdAt: iso(o.createdAt),
        updatedAt: iso(o.updatedAt),
      }))
      .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "")),
    quotations: quotations.map(({ id, q }) => ({
      id,
      technicianId: q.technicianId,
      technicianName: techName(q.technicianId),
      bookingId: q.bookingId ?? null,
      status: q.status,
      version: q.version,
      totalLkr: q.totalLkr,
      inspectionFeeLkr: q.inspectionFeeLkr,
      revisionReason: q.revisionReason ?? null,
      isRevision: Boolean(q.revisionOfQuotationId),
      decisionReason: q.decisionReason ?? null,
      createdAt: iso(q.createdAt),
      decidedAt: iso(q.decidedAt),
    })),
  };
}

// ── Jobs (bookings) ─────────────────────────────────────────────────────────

export type AdminJobRow = {
  id: string;
  requestId: string;
  mode: BookingMode;
  status: BookingStatus;
  title: string;
  serviceName: string;
  city: string;
  district: string;
  customerName: string;
  technicianName: string;
  agreedTotalLkr: number | null;
  inspectionFeeLkr: number;
  scheduledVisit: VisitSlot | null;
  pendingReschedule: boolean;
  updatedAt: string | null;
};

const activeBookingStatuses = bookingStatuses.filter((s) => !finishedBookingStatuses.includes(s));
const groupStatuses: Record<AdminJobGroup, readonly BookingStatus[]> = {
  active: activeBookingStatuses,
  completed: ["completed"],
  cancelled: ["cancelled"],
};

function toJobRow(id: string, b: BookingDoc, names: { customer: string; technician: string }): AdminJobRow {
  return {
    id,
    requestId: b.requestId,
    mode: b.mode,
    status: b.status,
    title: b.summary.title,
    serviceName: b.summary.serviceName,
    city: b.summary.city,
    district: b.summary.district,
    customerName: names.customer,
    technicianName: names.technician,
    agreedTotalLkr: b.agreedTotalLkr,
    inspectionFeeLkr: b.inspectionFeeLkr,
    scheduledVisit: b.scheduledVisit ?? null,
    pendingReschedule: Boolean(b.pendingRescheduleId),
    updatedAt: iso(b.updatedAt),
  };
}

/** Jobs, most recently updated first; same filtering and search rules as requests. */
export async function listAdminJobs(
  actor: AdminActor,
  filters: AdminJobFilters,
  page: PageRequest,
  pageSize = PAGE_SIZE,
): Promise<Page<AdminJobRow>> {
  assertAdmin(actor);
  const named = async (entries: { id: string; b: BookingDoc }[]) => {
    const [customers, technicians] = await Promise.all([
      displayNames(collections.customers, entries.map(({ b }) => b.customerId)),
      displayNames(collections.technicians, entries.map(({ b }) => b.technicianId)),
    ]);
    return (b: BookingDoc) => ({
      customer: customers.get(b.customerId) ?? "Unknown customer",
      technician: technicians.get(b.technicianId) ?? "Unknown technician",
    });
  };

  if (!page.after && looksLikeId(filters.q, filters.rawQ)) {
    const snap = await bookings().doc(filters.rawQ!).get();
    if (snap.exists) {
      const b = snap.data() as BookingDoc;
      const nameOf = await named([{ id: snap.id, b }]);
      return { items: [toJobRow(snap.id, b, nameOf(b))], nextAfter: null, partial: false };
    }
  }
  const statuses = filters.group ? groupStatuses[filters.group] : null;
  let query = statuses
    ? statuses.length === 1
      ? bookings().where("status", "==", statuses[0])
      : bookings().where("status", "in", [...statuses])
    : bookings();
  query = query.orderBy("updatedAt", "desc");
  return scanPage({
    query,
    after: await resolveCursor(bookings(), page.after),
    pageSize,
    batchSize: filters.q ? 100 : pageSize + 1,
    maxScan: filters.q ? SEARCH_SCAN_LIMIT : 600,
    keep: async (docs: QueryDocumentSnapshot[]) => {
      const candidates = docs
        .map((d) => ({ id: d.id, b: d.data() as BookingDoc }))
        .map((c) => ({ ...c, fits: matchesAdminFilters({ ...c.b, district: c.b.summary.district }, filters) }));
      const nameOf = await named(candidates.filter((c) => c.fits));
      return candidates.map(({ id, b, fits }) => {
        if (!fits) return null;
        const names = nameOf(b);
        const text = [id, b.requestId, b.summary.title, b.summary.serviceName, b.summary.city, b.summary.district, names.customer, names.technician];
        return matchesSearch(text, filters.q) ? toJobRow(id, b, names) : null;
      });
    },
  });
}

/** Totals per job group, for the filter tabs. */
export async function countAdminJobs(actor: AdminActor): Promise<Record<AdminJobGroup | "all", number>> {
  assertAdmin(actor);
  const count = async (q: FirebaseFirestore.Query) => (await q.count().get()).data().count;
  const [all, active, completed, cancelled] = await Promise.all([
    count(bookings()),
    count(bookings().where("status", "in", [...activeBookingStatuses])),
    count(bookings().where("status", "==", "completed")),
    count(bookings().where("status", "==", "cancelled")),
  ]);
  return { all, active, completed, cancelled };
}
