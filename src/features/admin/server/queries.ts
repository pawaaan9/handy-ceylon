import "server-only";

import { AggregateField, type QueryDocumentSnapshot, type Timestamp } from "firebase-admin/firestore";

import { paymentEnvironment } from "@/config/payments.server";
import { finishedBookingStatuses, bookingStatuses } from "@/features/bookings/types";
import { amountOwed, netPaid, statusIn } from "@/features/payments/account";
import { accountStatuses } from "@/features/payments/types";
import { adminDb } from "@/lib/firebase/admin";
import { collections } from "@/lib/firestore/collections";
import type { CustomerDoc, PaymentDoc, ServiceCategoryDoc, ServiceDoc, TechnicianDoc } from "@/lib/firestore/models";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import { PAGE_SIZE, type Page, type PageRequest } from "@/lib/pagination";

import { assertAdmin, type AdminActor } from "./actor";

/**
 * Read-only views for the admin panel. Pages use requireRole(["admin"]); the
 * paginated lists also check the actor themselves. Lists are paginated, the
 * panel is for oversight, not bulk export.
 */
const db = () => adminDb();
const iso = (t: unknown) => (t as Timestamp | null | undefined)?.toDate().toISOString() ?? null;
const count = async (query: FirebaseFirestore.Query) => (await query.count().get()).data().count;


async function namesFor(collection: string, uids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(uids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const snaps = await db().getAll(...unique.map((uid) => db().collection(collection).doc(uid)));
  return new Map(snaps.filter((s) => s.exists).map((s) => [s.id, (s.get("displayName") as string) ?? s.id]));
}

// ── Overview ────────────────────────────────────────────────────────────────

const activeBookingStatuses = bookingStatuses.filter((s) => !finishedBookingStatuses.includes(s));

/**
 * Still owed across every record with this status. Two separate sums, because
 * one aggregation skips records missing any of its fields — and records from
 * before online payments have no creditedLkr.
 */
async function outstandingLkr(status: PaymentDoc["status"]): Promise<number> {
  const query = db().collection(collections.payments).where("status", "==", status);
  const sum = async (field: string) =>
    (await query.aggregate({ total: AggregateField.sum(field) }).get()).data().total ?? 0;
  const [totalDue, credited] = await Promise.all([sum("totalDueLkr"), sum("creditedLkr")]);
  return totalDue - credited;
}

export async function getAdminOverview() {
  const [customers, technicians, techniciansOnline, openRequests, activeJobs, completedJobs, paymentsDue, paymentsDueLkr] = await Promise.all([
    count(db().collection(collections.customers)),
    count(db().collection(collections.technicians)),
    count(db().collection(collections.technicians).where("availability", "==", "online")),
    count(db().collection(collections.serviceRequests).where("status", "==", "open")),
    count(db().collection(collections.bookings).where("status", "in", activeBookingStatuses)),
    count(db().collection(collections.bookings).where("status", "==", "completed")),
    count(db().collection(collections.payments).where("status", "==", "due")),
    outstandingLkr("due"),
  ]);
  return {
    customers,
    technicians,
    techniciansOnline,
    openRequests,
    activeJobs,
    completedJobs,
    paymentsDue,
    paymentsDueLkr,
  };
}

// ── People ──────────────────────────────────────────────────────────────────

export type AdminTechnicianRow = {
  uid: string;
  displayName: string;
  email: string | null;
  phoneNumber: string | null;
  city: string;
  district: string;
  categoryIds: string[];
  serviceDistricts: string[];
  availability: "online" | "offline";
  verificationStatus: TechnicianDoc["verificationStatus"];
  accountStatus: string;
  ratingAverage: number;
  ratingCount: number;
  completedJobs: number;
  approvedAt: string | null;
};

export const technicianFilters = ["all", "online", "offline", "suspended"] as const;
export type TechnicianFilter = (typeof technicianFilters)[number];

const isActiveTechnician = (t: TechnicianDoc) => t.verificationStatus === "approved" && t.accountStatus === "active";

function matchesTechnicianFilter(t: TechnicianDoc, filter: TechnicianFilter): boolean {
  if (filter === "all") return true;
  if (filter === "suspended") return !isActiveTechnician(t);
  return (t.availability ?? "offline") === filter;
}

/** Technicians alphabetically, a page at a time. */
export async function listTechniciansPage(
  actor: AdminActor,
  filter: TechnicianFilter,
  page: PageRequest,
  pageSize = PAGE_SIZE,
): Promise<Page<AdminTechnicianRow>> {
  assertAdmin(actor);
  const ref = db().collection(collections.technicians);
  return scanPage({
    query: ref.orderBy("displayName"),
    after: await resolveCursor(ref, page.after),
    pageSize,
    keep: (docs: QueryDocumentSnapshot[]) =>
      docs.map((d) => {
        const t = d.data() as TechnicianDoc;
        if (!matchesTechnicianFilter(t, filter)) return null;
        return {
          uid: d.id,
          displayName: t.displayName,
          email: t.email ?? null,
          phoneNumber: t.phoneNumber ?? null,
          city: t.city,
          district: t.district,
          categoryIds: t.categoryIds ?? [],
          serviceDistricts: t.serviceDistricts ?? [],
          availability: t.availability ?? "offline",
          verificationStatus: t.verificationStatus,
          accountStatus: t.accountStatus,
          ratingAverage: t.ratingAverage ?? 0,
          ratingCount: t.ratingCount ?? 0,
          completedJobs: t.completedJobs ?? 0,
          approvedAt: iso(t.approvedAt),
        };
      }),
  });
}

/** Totals for the technician tabs (suspension is not counted: it spans two fields). */
export async function countTechnicians(actor: AdminActor): Promise<Partial<Record<TechnicianFilter, number>>> {
  assertAdmin(actor);
  const ref = db().collection(collections.technicians);
  const [all, online] = await Promise.all([count(ref), count(ref.where("availability", "==", "online"))]);
  return { all, online, offline: all - online };
}

export type AdminCustomerRow = {
  uid: string;
  displayName: string;
  email: string | null;
  phoneNumber: string | null;
  accountStatus: string;
  hasDefaultAddress: boolean;
  createdAt: string | null;
};

export const customerFilters = ["all", "active", "inactive"] as const;
export type CustomerFilter = (typeof customerFilters)[number];

/** Customers, newest sign-ups first, a page at a time. */
export async function listCustomersPage(
  actor: AdminActor,
  filter: CustomerFilter,
  page: PageRequest,
  pageSize = PAGE_SIZE,
): Promise<Page<AdminCustomerRow>> {
  assertAdmin(actor);
  const ref = db().collection(collections.customers);
  return scanPage({
    query: ref.orderBy("createdAt", "desc"),
    after: await resolveCursor(ref, page.after),
    pageSize,
    keep: (docs: QueryDocumentSnapshot[]) =>
      docs.map((d) => {
        const c = d.data() as CustomerDoc;
        const active = c.accountStatus === "active";
        if (filter !== "all" && active !== (filter === "active")) return null;
        return {
          uid: d.id,
          displayName: c.displayName,
          email: c.email ?? null,
          phoneNumber: c.phoneNumber ?? null,
          accountStatus: c.accountStatus,
          hasDefaultAddress: Boolean(c.defaultAddressId),
          createdAt: iso(c.createdAt),
        };
      }),
  });
}

export async function countCustomers(actor: AdminActor): Promise<Record<CustomerFilter, number>> {
  assertAdmin(actor);
  const ref = db().collection(collections.customers);
  const [all, active] = await Promise.all([count(ref), count(ref.where("accountStatus", "==", "active"))]);
  return { all, active, inactive: all - active };
}

// ── Payments ────────────────────────────────────────────────────────────────

export type AdminPaymentRow = Pick<PaymentDoc, "status" | "totalDueLkr"> & {
  paidLkr: number;
  balanceLkr: number;
  bookingId: string;
  customerName: string;
  technicianName: string;
  updatedAt: string | null;
};

export const paymentStatuses = accountStatuses;

/** Payment records, most recently updated first; the status filter runs in Firestore. */
export async function listPaymentsPage(
  actor: AdminActor,
  status: PaymentDoc["status"] | null,
  page: PageRequest,
  pageSize = PAGE_SIZE,
): Promise<Page<AdminPaymentRow>> {
  assertAdmin(actor);
  const env = paymentEnvironment();
  const ref = db().collection(collections.payments);
  const query = (status ? ref.where("status", "==", status) : ref).orderBy("updatedAt", "desc");
  return scanPage({
    query,
    after: await resolveCursor(ref, page.after),
    pageSize,
    keep: async (docs: QueryDocumentSnapshot[]) => {
      const payments = docs.map((d) => d.data() as PaymentDoc);
      const [customers, technicians] = await Promise.all([
        namesFor(collections.customers, payments.map((p) => p.customerId)),
        namesFor(collections.technicians, payments.map((p) => p.technicianId)),
      ]);
      return payments.map((p) => ({
        bookingId: p.bookingId,
        status: statusIn(p, env),
        totalDueLkr: amountOwed(p),
        paidLkr: netPaid(p, env),
        balanceLkr: amountOwed(p) - netPaid(p, env),
        customerName: customers.get(p.customerId) ?? "Unknown customer",
        technicianName: technicians.get(p.technicianId) ?? "Unknown technician",
        updatedAt: iso(p.updatedAt),
      }));
    },
  });
}

/** Count and amount still owed per payment status, across every record (not just one page). */
export async function summarizePayments(
  actor: AdminActor,
): Promise<Record<PaymentDoc["status"], { count: number; outstandingLkr: number }>> {
  assertAdmin(actor);
  const ref = db().collection(collections.payments);
  const results = await Promise.all(
    paymentStatuses.map(async (s) => {
      const [n, owed] = await Promise.all([count(ref.where("status", "==", s)), outstandingLkr(s)]);
      return [s, { count: n, outstandingLkr: owed }] as const;
    }),
  );
  return Object.fromEntries(results) as Record<PaymentDoc["status"], { count: number; outstandingLkr: number }>;
}

// ── Catalogue (including inactive entries, which the public site hides) ─────

export type AdminCategory = {
  id: string;
  name: string;
  description: string;
  active: boolean;
  sortOrder: number;
  subcategories: { id: string; name: string; active: boolean }[];
  services: { id: string; name: string; description: string; active: boolean; subcategoryId: string | null }[];
};

export async function loadFullCatalogue(): Promise<AdminCategory[]> {
  const [categories, services] = await Promise.all([
    db().collection(collections.serviceCategories).get(),
    db().collection(collections.services).get(),
  ]);
  const byCategory = new Map<string, AdminCategory["services"]>();
  for (const d of services.docs) {
    const s = d.data() as ServiceDoc;
    const list = byCategory.get(s.categoryId) ?? [];
    list.push({ id: d.id, name: s.name, description: s.description, active: s.active, subcategoryId: s.subcategoryId ?? null });
    byCategory.set(s.categoryId, list);
  }
  return categories.docs
    .map((d) => {
      const c = d.data() as ServiceCategoryDoc;
      return {
        id: d.id,
        name: c.name,
        description: c.description,
        active: c.active,
        sortOrder: c.sortOrder ?? 0,
        subcategories: (c.subcategories ?? []).map((s) => ({ id: s.id, name: s.name, active: s.active })),
        services: (byCategory.get(d.id) ?? []).sort((a, b) => a.name.localeCompare(b.name)),
      };
    })
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}
