import "server-only";

import type { Timestamp } from "firebase-admin/firestore";

import { listAvailableRequests, listTechnicianBookings, type AvailableRequests } from "@/features/bookings/server/repository";
import type { VisitSlot } from "@/features/bookings/schemas";
import type { BookingStatus, QuotationStatus } from "@/features/bookings/types";
import type { BookingSummaryView } from "@/features/bookings/views";
import { countUnreadNotifications, listNotifications, type NotificationView } from "@/features/notifications/server/notify";
import { adminDb } from "@/lib/firebase/admin";
import { collections, subcollections } from "@/lib/firestore/collections";
import type { OfferDoc, QuotationDoc, ServiceRequestDoc } from "@/lib/firestore/models";
import { isPastDeadline } from "@/features/bookings/eligibility";

import { listUpcomingVisits, type UpcomingVisitView } from "./workspace";

/**
 * Everything on the technician dashboard, built only from this technician's
 * own records. Each section loads independently so one failure shows an
 * error in that section instead of breaking the page.
 */
export type Section<T> = { ok: true; data: T } | { ok: false };

export type PendingOfferView = {
  requestId: string;
  title: string;
  inspectionFeeLkr: number;
  proposedVisits: VisitSlot[];
  sentAt: string;
};

export type QuotationActivityView = {
  id: string;
  requestId: string;
  bookingId: string | null;
  title: string;
  status: QuotationStatus;
  totalLkr: number;
  at: string;
};

export type JobBuckets = {
  /** Assigned, travelling or inspecting — including booked visits. */
  assigned: BookingSummaryView[];
  /** A quotation is with the customer, or they asked for a revision. */
  awaitingDecision: BookingSummaryView[];
  /** Approved and in progress. */
  activeWork: BookingSummaryView[];
  completed: BookingSummaryView[];
};

export type WorkspaceOverview = {
  requests: Section<AvailableRequests>;
  jobs: Section<JobBuckets>;
  upcomingVisits: Section<UpcomingVisitView[]>;
  pendingOffers: Section<PendingOfferView[]>;
  quotations: Section<{ awaiting: QuotationActivityView[]; recentDecisions: QuotationActivityView[] }>;
  notifications: Section<{ unread: number; latest: NotificationView[] }>;
};

const bucketOf: Record<BookingStatus, keyof JobBuckets | null> = {
  technician_assigned: "assigned",
  visit_scheduled: "assigned",
  en_route: "assigned",
  inspecting: "assigned",
  awaiting_customer_approval: "awaitingDecision",
  quote_rejected: "awaitingDecision",
  confirmed: "activeWork",
  work_in_progress: "activeWork",
  completion_requested: "activeWork",
  completion_disputed: "activeWork",
  completed: "completed",
  cancelled: null,
};

const DECISION_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const iso = (t: unknown) => (t as Timestamp | null | undefined)?.toDate().toISOString() ?? null;

async function settle<T>(label: string, load: () => Promise<T>): Promise<Section<T>> {
  try {
    return { ok: true, data: await load() };
  } catch (error) {
    console.error(`[technician] dashboard section "${label}" failed`, error);
    return { ok: false };
  }
}

/** Title, and whether the request is still open for responses. */
async function requestInfo(ids: string[]): Promise<Map<string, { title: string; open: boolean }>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const db = adminDb();
  const snaps = await db.getAll(...unique.map((id) => db.collection(collections.serviceRequests).doc(id)));
  return new Map(
    snaps
      .filter((s) => s.exists)
      .map((s) => {
        const r = s.data() as Pick<ServiceRequestDoc, "title" | "status" | "expiresAt">;
        return [s.id, { title: r.title, open: r.status === "open" && !isPastDeadline(r.expiresAt) }];
      }),
  );
}

export async function jobBuckets(technicianUid: string): Promise<JobBuckets> {
  const jobs = await listTechnicianBookings(technicianUid, 50);
  const buckets: JobBuckets = { assigned: [], awaitingDecision: [], activeWork: [], completed: [] };
  for (const job of jobs) {
    const bucket = bucketOf[job.status];
    if (bucket) buckets[bucket].push(job);
  }
  return buckets;
}

/** Technician Visit offers waiting for the customer's choice. */
export async function listPendingOffers(technicianUid: string): Promise<PendingOfferView[]> {
  const snap = await adminDb()
    .collectionGroup(subcollections.offers)
    .where("technicianId", "==", technicianUid)
    .where("status", "==", "pending")
    .limit(50)
    .get();
  const info = await requestInfo(snap.docs.map((d) => d.ref.parent.parent!.id));
  return snap.docs
    .filter((d) => info.get(d.ref.parent.parent!.id)?.open)
    .map((d) => {
      const o = d.data() as OfferDoc;
      const requestId = d.ref.parent.parent!.id;
      return {
        requestId,
        title: info.get(requestId)?.title ?? "Request",
        inspectionFeeLkr: o.inspectionFeeLkr ?? 0,
        proposedVisits: o.proposedVisits ?? [],
        sentAt: iso(o.updatedAt) ?? iso(o.createdAt) ?? new Date(0).toISOString(),
      };
    })
    .sort((a, b) => b.sentAt.localeCompare(a.sentAt));
}

/** Quote Online quotations with the customer, and recent customer decisions on any quotation. */
export async function quotationActivity(
  technicianUid: string,
): Promise<{ awaiting: QuotationActivityView[]; recentDecisions: QuotationActivityView[] }> {
  const snap = await adminDb()
    .collection(collections.quotations)
    .where("technicianId", "==", technicianUid)
    .orderBy("createdAt", "desc")
    .limit(40)
    .get();
  const quotes = snap.docs.map((d) => ({ id: d.id, q: d.data() as QuotationDoc }));
  const info = await requestInfo(quotes.map(({ q }) => q.requestId));
  const now = Date.now();
  const view = (id: string, q: QuotationDoc, status: QuotationStatus, at: unknown): QuotationActivityView => ({
    id,
    requestId: q.requestId,
    bookingId: q.bookingId,
    title: info.get(q.requestId)?.title ?? "Request",
    status,
    totalLkr: q.totalLkr,
    at: iso(at) ?? iso(q.createdAt) ?? new Date(0).toISOString(),
  });

  const awaiting = quotes
    .filter(
      ({ q }) =>
        q.status === "submitted" &&
        q.bookingId === null &&
        (!q.validUntil || q.validUntil.toMillis() > now) &&
        info.get(q.requestId)?.open,
    )
    .map(({ id, q }) => view(id, q, "submitted", q.createdAt));
  const decided: QuotationStatus[] = ["accepted", "revision_requested", "rejected", "not_selected", "expired"];
  const recentDecisions = quotes
    .filter(({ q }) => decided.includes(q.status) && q.decidedAt && now - q.decidedAt.toMillis() < DECISION_WINDOW_MS)
    .map(({ id, q }) => view(id, q, q.status, q.decidedAt))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 8);
  return { awaiting, recentDecisions };
}

export async function getWorkspaceOverview(technicianUid: string): Promise<WorkspaceOverview> {
  const [requests, jobs, upcomingVisits, pendingOffers, quotations, notifications] = await Promise.all([
    settle("requests", () => listAvailableRequests(technicianUid)),
    settle("jobs", () => jobBuckets(technicianUid)),
    settle("visits", () => listUpcomingVisits(technicianUid, 10)),
    settle("offers", () => listPendingOffers(technicianUid)),
    settle("quotations", () => quotationActivity(technicianUid)),
    settle("notifications", async () => {
      const [unread, latest] = await Promise.all([
        countUnreadNotifications(technicianUid),
        listNotifications(technicianUid, 5),
      ]);
      return { unread, latest };
    }),
  ]);
  return { requests, jobs, upcomingVisits, pendingOffers, quotations, notifications };
}
