import "server-only";

import { AggregateField, type QueryDocumentSnapshot, type Timestamp } from "firebase-admin/firestore";

import { paymentEnvironment } from "@/config/payments.server";
import { amountOwed, netPaid, statusIn } from "@/features/payments/account";
import { accountStatuses } from "@/features/payments/types";
import { adminDb } from "@/lib/firebase/admin";
import { collections } from "@/lib/firestore/collections";
import type { PaymentDoc } from "@/lib/firestore/models";
import { displayNames } from "@/lib/firestore/names";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import { PAGE_SIZE, type Page, type PageRequest } from "@/lib/pagination";

import { assertAdmin, type AdminActor } from "./actor";

/** What each job owes, for the admin payment pages. */
const db = () => adminDb();
const iso = (t: unknown) => (t as Timestamp | null | undefined)?.toDate().toISOString() ?? null;
const count = async (query: FirebaseFirestore.Query) => (await query.count().get()).data().count;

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
        displayNames(collections.customers, payments.map((p) => p.customerId)),
        displayNames(collections.technicians, payments.map((p) => p.technicianId)),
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
