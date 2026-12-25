import "server-only";

import type { Query, Timestamp } from "firebase-admin/firestore";

import { paymentEnvironment } from "@/config/payments.server";
import { bookingModes, bookingStatuses, finishedBookingStatuses, type BookingMode, type BookingStatus, type ServiceRequestStatus } from "@/features/bookings/types";
import { attemptStatuses, ledgerTypeLabels, type AttemptStatus } from "@/features/payments/types";
import { requestLifetimeHours } from "@/features/requests/types";
import { countOpenReports } from "@/features/messages/server/moderation";
import { countReportedReviews } from "@/features/reviews/server/moderation";
import { countOpenCases } from "@/features/support/server/admin";
import { openCaseStatuses, supportCategoryLabels, type CaseStatus } from "@/features/support/types";
import { countApplicationsByStatus } from "@/features/technicians/server/applications";
import { adminDb } from "@/lib/firebase/admin";
import { collections, subcollections } from "@/lib/firestore/collections";
import type { BookingDoc, CustomerDoc, LedgerEntryDoc, ServiceRequestDoc, SupportCaseDoc, TechnicianApplicationDoc } from "@/lib/firestore/models";
import { defaultLocale, type Locale } from "@/i18n/config";
import { trendSteps, type DateRange } from "@/lib/date-range";
import { formatLkr } from "@/lib/format";

import { countsIn } from "../finance";
import { adminLinks } from "../links";
import { assertAdmin, type AdminActor } from "./actor";

/**
 * The dashboard's figures, counted in Firestore when the page is opened.
 * Each function answers for one section, so one failing never hides another.
 * The page says how every figure is counted; keep the two in step.
 */
const col = (name: string) => adminDb().collection(name);
const count = async (query: Query) => (await query.count().get()).data().count;
const between = (query: Query, field: string, { start, end }: Pick<DateRange, "start" | "end">) => query.where(field, ">=", start).where(field, "<", end);
const byKey = async <K extends string>(keys: readonly K[], value: (key: K) => Promise<number>) =>
  Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await value(k)] as const))) as Record<K, number>;

export async function getPeopleMetrics(actor: AdminActor, range: DateRange) {
  assertAdmin(actor);
  const technicians = col(collections.technicians);
  const [customers, newCustomers, approvedTechnicians, newTechnicians, applications] = await Promise.all([
    count(col(collections.customers)),
    count(between(col(collections.customers), "createdAt", range)),
    count(technicians.where("verificationStatus", "==", "approved").where("accountStatus", "==", "active")),
    count(between(technicians, "approvedAt", range)),
    countApplicationsByStatus(actor),
  ]);
  return { customers, newCustomers, approvedTechnicians, newTechnicians, waitingApplications: applications.pending + applications.under_review, applications };
}

export type RequestCounts = Record<ServiceRequestStatus, Record<BookingMode, number>>;

/**
 * Requests made between the dates, by where they stand now. A request nobody
 * took is only marked expired when someone next opens it, so an open one past
 * its deadline is counted as expired here.
 */
export async function getRequestMetrics(actor: AdminActor, range: DateRange, now = Date.now()): Promise<RequestCounts> {
  assertAdmin(actor);
  const counted = (status: ServiceRequestStatus, mode: BookingMode, dates: Pick<DateRange, "start" | "end"> = range) =>
    dates.start >= dates.end ? Promise.resolve(0) : count(between(col(collections.serviceRequests).where("status", "==", status).where("mode", "==", mode), "createdAt", dates));
  const columns = await Promise.all(
    bookingModes.map(async (mode) => {
      const deadline = new Date(now - requestLifetimeHours[mode] * 3_600_000);
      const [open, live, assigned, cancelled, expired] = await Promise.all([
        counted("open", mode),
        counted("open", mode, { start: deadline > range.start ? deadline : range.start, end: range.end }),
        counted("assigned", mode),
        counted("cancelled", mode),
        counted("expired", mode),
      ]);
      return [mode, { open: live, assigned, cancelled, expired: expired + open - live }] as const;
    }),
  );
  const row = (status: ServiceRequestStatus) => Object.fromEntries(columns.map(([mode, c]) => [mode, c[status]])) as Record<BookingMode, number>;
  return { open: row("open"), assigned: row("assigned"), cancelled: row("cancelled"), expired: row("expired") };
}

const activeStatuses = bookingStatuses.filter((s) => !finishedBookingStatuses.includes(s));

export async function getJobMetrics(actor: AdminActor, range: DateRange) {
  assertAdmin(actor);
  const bookings = col(collections.bookings);
  const [byStatus, started, completed, cancelled] = await Promise.all([
    byKey(activeStatuses, (s) => count(bookings.where("status", "==", s))),
    count(between(bookings, "createdAt", range)),
    count(between(bookings, "completedAt", range)),
    count(between(bookings, "cancellation.at", range)),
  ]);
  return {
    active: activeStatuses.reduce((n, s) => n + byStatus[s], 0),
    byStatus: activeStatuses.map((status): { status: BookingStatus; count: number } => ({ status, count: byStatus[status] })),
    started,
    completed,
    cancelled,
  };
}

export async function getQuotationMetrics(actor: AdminActor, range: DateRange) {
  assertAdmin(actor);
  const quotations = col(collections.quotations);
  const [sent, accepted, rejected, waitingForCustomer, waitingForRevision] = await Promise.all([
    count(between(quotations, "createdAt", range)),
    count(between(quotations, "acceptedAt", range)),
    count(between(quotations.where("status", "==", "rejected"), "decidedAt", range)),
    count(quotations.where("status", "==", "submitted").where("validUntil", ">", new Date())),
    // Now, not between the dates: once the new version arrives, the old one no longer says it was asked for.
    count(quotations.where("status", "==", "revision_requested")),
  ]);
  return { sent, accepted, rejected, waitingForCustomer, waitingForRevision };
}

/** How many requests were made and jobs finished in each step of the dates, for the activity chart. */
export async function getActivityTrend(actor: AdminActor, range: DateRange, locale: Locale = defaultLocale) {
  assertAdmin(actor);
  return Promise.all(
    trendSteps(range, undefined, locale).map(async (step) => {
      const [requests, completed] = await Promise.all([
        count(between(col(collections.serviceRequests), "createdAt", step)),
        count(between(col(collections.bookings), "completedAt", step)),
      ]);
      return { label: step.label, requests, completed };
    }),
  );
}

const refundsToHandle = () =>
  count(col(collections.refunds).where("environment", "==", paymentEnvironment()).where("status", "in", ["requested", "processing", "needs_review"]));

/** What is waiting for an administrator right now, whatever the dates. */
export async function getAttention(actor: AdminActor) {
  assertAdmin(actor);
  const [applications, cases, refunds, reports, reviews] = await Promise.all([
    countApplicationsByStatus(actor),
    countOpenCases(actor),
    refundsToHandle(),
    countOpenReports(actor),
    countReportedReviews(actor),
  ]);
  return { applications: applications.pending + applications.under_review, cases, refunds, reports, reviews };
}

/** Online checkouts started between the dates, by where each stands now, plus refunds that still need someone. */
export async function getCheckoutMetrics(actor: AdminActor, range: DateRange) {
  assertAdmin(actor);
  const env = paymentEnvironment();
  const [byStatus, openRefunds] = await Promise.all([
    byKey(attemptStatuses, (s) =>
      count(between(col(collections.paymentAttempts).where("environment", "==", env).where("status", "==", s), "createdAt", range)),
    ),
    refundsToHandle(),
  ]);
  return { byStatus: attemptStatuses.map((status): { status: AttemptStatus; count: number } => ({ status, count: byStatus[status] })), openRefunds };
}

export type WaitingCase = { id: string; topic: string; title: string; status: CaseStatus; createdAt: string };

export async function getCaseMetrics(actor: AdminActor, limit = 5): Promise<{ byStatus: Record<CaseStatus, number>; unresolved: number; oldest: WaitingCase[] }> {
  assertAdmin(actor);
  const cases = col(collections.supportCases);
  const [byStatus, oldest] = await Promise.all([
    byKey(openCaseStatuses, (s) => count(cases.where("status", "==", s))),
    cases.where("status", "in", [...openCaseStatuses]).orderBy("createdAt").limit(limit).get(),
  ]);
  return {
    byStatus,
    unresolved: openCaseStatuses.reduce((n, s) => n + byStatus[s], 0),
    oldest: oldest.docs.map((d) => {
      const c = d.data() as SupportCaseDoc;
      return {
        id: d.id,
        topic: c.kind === "completion_dispute" ? "Problem with finished work" : supportCategoryLabels[c.category],
        title: c.title,
        status: c.status,
        createdAt: (c.createdAt as unknown as Timestamp).toDate().toISOString(),
      };
    }),
  };
}

export type ActivityItem = { key: string; at: string; what: string; detail: string; href: string };

/** The latest things that happened, whatever the dates: the newest few of each kind, merged. */
export async function getRecentActivity(actor: AdminActor, limit = 10): Promise<ActivityItem[]> {
  assertAdmin(actor);
  const env = paymentEnvironment();
  type Entry = Omit<ActivityItem, "key" | "at">;
  const latest = async (query: Query, field: string, toEntry: (d: FirebaseFirestore.QueryDocumentSnapshot) => Entry | null): Promise<ActivityItem[]> => {
    const snap = await query.orderBy(field, "desc").limit(limit).get();
    return snap.docs.flatMap((d) => {
      const at = d.get(field) as Timestamp | null; // null sorts last, e.g. a job that isn't completed
      const entry = at && toEntry(d);
      return entry ? [{ ...entry, key: `${d.ref.path}#${field}`, at: at.toDate().toISOString() }] : [];
    });
  };
  const lists = await Promise.all([
    latest(col(collections.customers), "createdAt", (d) => ({ what: "New customer", detail: (d.data() as CustomerDoc).displayName, href: adminLinks.customer(d.id) })),
    latest(col(collections.technicianApplications), "submittedAt", (d) => ({
      what: "Technician application",
      detail: (d.data() as TechnicianApplicationDoc).displayName,
      href: adminLinks.application(d.id),
    })),
    latest(col(collections.serviceRequests), "createdAt", (d) => ({ what: "New request", detail: (d.data() as ServiceRequestDoc).title, href: adminLinks.request(d.id) })),
    latest(col(collections.bookings), "createdAt", (d) => ({ what: "Technician assigned", detail: (d.data() as BookingDoc).summary.title, href: adminLinks.job(d.id) })),
    latest(col(collections.bookings), "completedAt", (d) => ({ what: "Job completed", detail: (d.data() as BookingDoc).summary.title, href: adminLinks.job(d.id) })),
    latest(adminDb().collectionGroup(subcollections.ledger), "at", (d) => {
      const e = d.data() as LedgerEntryDoc;
      if (!countsIn(env, e)) return null;
      return { what: ledgerTypeLabels[e.type], detail: formatLkr(Math.abs(e.amountLkr)), href: adminLinks.payment(d.ref.parent.parent!.id) };
    }),
    latest(col(collections.supportCases), "createdAt", (d) => ({ what: "Support case opened", detail: (d.data() as SupportCaseDoc).title, href: adminLinks.supportCase(d.id) })),
  ]);
  return lists
    .flat()
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
}
