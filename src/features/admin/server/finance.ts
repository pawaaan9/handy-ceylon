import "server-only";

import type { DocumentReference, DocumentSnapshot, Query, QueryDocumentSnapshot, Timestamp } from "firebase-admin/firestore";

import { paymentEnvironment } from "@/config/payments.server";
import { ledgerTypeLabels, refundStatusLabels, type LedgerType, type PaymentEnvironment } from "@/features/payments/types";
import { adminDb } from "@/lib/firebase/admin";
import { collections, subcollections } from "@/lib/firestore/collections";
import type { BookingDoc, LedgerEntryDoc, RefundDoc, SettlementDoc } from "@/lib/firestore/models";
import { displayNames } from "@/lib/firestore/names";
import { scanPage } from "@/lib/firestore/paging";
import { toCsv, type CsvValue } from "@/lib/csv";
import { rangeText, type DateRange } from "@/lib/date-range";
import { UserFacingError } from "@/lib/errors";
import { formatStamp } from "@/lib/format";
import { PAGE_SIZE, type Page, type PageRequest } from "@/lib/pagination";

import { countsIn, summarizeFinance, type FinanceSummary } from "../finance";
import { MAX_REPORT_ROWS, reportLabels, type ReportKind } from "../reports";
import { assertAdmin, type AdminActor } from "./actor";
import { recordAuditNow } from "./audit";

/**
 * Money across every job, read from the append-only transaction history.
 * Nothing here can change a record.
 */
const db = () => adminDb();
const millis = (t: unknown) => (t as Timestamp).toMillis();
const day = (t: unknown) => (t as Timestamp | null | undefined)?.toDate() ?? null;
const allLedgers = () => db().collectionGroup(subcollections.ledger);
const between = (query: Query, field: string, { start, end }: DateRange) => query.where(field, ">=", start).where(field, "<", end);
/** A ledger entry's job is the payment record it sits under. */
const jobIdOf = (ref: DocumentReference) => ref.parent.parent!.id;

/** Reads every match, or refuses: a total from part of the records would be wrong. */
async function readAll(query: Query): Promise<QueryDocumentSnapshot[]> {
  const snap = await query.limit(MAX_REPORT_ROWS + 1).get();
  if (snap.size > MAX_REPORT_ROWS) {
    throw new UserFacingError(`There are more than ${MAX_REPORT_ROWS.toLocaleString("en-LK")} records between these dates. Choose a shorter period.`);
  }
  return snap.docs;
}

async function getMany(refs: DocumentReference[], fieldMask: string[]): Promise<DocumentSnapshot[]> {
  const chunks: DocumentReference[][] = [];
  for (let i = 0; i < refs.length; i += 300) chunks.push(refs.slice(i, i + 300));
  return (await Promise.all(chunks.map((c) => db().getAll(...c, { fieldMask })))).flat();
}

const settledBetween = async (range: DateRange, env: PaymentEnvironment) =>
  (await readAll(between(db().collection(collections.settlements), "settledAt", range).orderBy("settledAt", "desc")))
    .map((d) => d.data() as SettlementDoc)
    .filter((s) => s.environment === env);

export async function getFinanceSummary(actor: AdminActor, range: DateRange): Promise<FinanceSummary> {
  assertAdmin(actor);
  const env = paymentEnvironment();
  const [ledger, settlements] = await Promise.all([
    readAll(between(allLedgers(), "at", range).orderBy("at", "desc").select("type", "amountLkr", "effectLkr", "environment", "at")),
    settledBetween(range, env),
  ]);
  const entries = ledger.map((d) => {
    const e = d.data() as Pick<LedgerEntryDoc, "type" | "amountLkr" | "effectLkr" | "environment" | "at">;
    return { ...e, bookingId: jobIdOf(d.ref), at: millis(e.at) };
  });
  const jobs = [...new Set(entries.filter((e) => e.effectLkr !== 0 && countsIn(env, e)).map((e) => e.bookingId))];
  const settled = await getMany(jobs.map((id) => db().collection(collections.settlements).doc(id)), ["environment", "settledAt"]);
  return summarizeFinance(
    env,
    entries,
    settlements.map((s) => ({ ...s, settledAt: millis(s.settledAt) })),
    new Map(settled.filter((s) => s.get("environment") === env).map((s) => [s.id, millis(s.get("settledAt"))])),
  );
}

export type TransactionRow = {
  key: string;
  bookingId: string;
  jobTitle: string;
  customerId: string | null;
  customerName: string;
  technicianId: string | null;
  technicianName: string;
  type: LedgerType;
  amountLkr: number;
  effectLkr: number;
  environment: PaymentEnvironment | null;
  reference: string | null;
  at: string;
};

async function toRows(docs: QueryDocumentSnapshot[]): Promise<TransactionRow[]> {
  const ids = [...new Set(docs.map((d) => jobIdOf(d.ref)))];
  const bookings = new Map(
    (await getMany(ids.map((id) => db().collection(collections.bookings).doc(id)), ["summary.title", "customerId", "technicianId"])).map((s) => [
      s.id,
      s.data() as Pick<BookingDoc, "summary" | "customerId" | "technicianId"> | undefined,
    ]),
  );
  const people = [...bookings.values()];
  const [customers, technicians] = await Promise.all([
    displayNames(collections.customers, people.map((b) => b?.customerId)),
    displayNames(collections.technicians, people.map((b) => b?.technicianId)),
  ]);
  return docs.map((d) => {
    const e = d.data() as LedgerEntryDoc;
    const bookingId = jobIdOf(d.ref);
    const job = bookings.get(bookingId);
    return {
      key: `${bookingId}~${d.id}`,
      bookingId,
      jobTitle: job?.summary.title ?? "Unknown job",
      customerId: job?.customerId ?? null,
      customerName: customers.get(job?.customerId ?? "") ?? "Unknown customer",
      technicianId: job?.technicianId ?? null,
      technicianName: technicians.get(job?.technicianId ?? "") ?? "Unknown technician",
      type: e.type,
      amountLkr: e.amountLkr,
      effectLkr: e.effectLkr,
      environment: e.environment,
      reference: e.reference,
      at: day(e.at)!.toISOString(),
    };
  });
}

/** Transactions between the dates, newest first. */
export async function listTransactionsPage(
  actor: AdminActor,
  { range, type }: { range: DateRange; type: LedgerType | null },
  page: PageRequest,
  pageSize = PAGE_SIZE,
): Promise<Page<TransactionRow>> {
  assertAdmin(actor);
  const env = paymentEnvironment();
  const [bookingId, entryId] = page.after?.split("~") ?? [];
  const after = bookingId && entryId ? await db().collection(collections.payments).doc(bookingId).collection(subcollections.ledger).doc(entryId).get() : null;
  return scanPage({
    query: between(allLedgers(), "at", range).orderBy("at", "desc"),
    after: after?.exists ? after : null,
    pageSize,
    batchSize: type ? 60 : undefined,
    cursorOf: (d) => `${jobIdOf(d.ref)}~${d.id}`,
    keep: async (docs) => {
      const fits = (d: QueryDocumentSnapshot) => {
        const e = d.data() as LedgerEntryDoc;
        return countsIn(env, e) && (!type || e.type === type);
      };
      const rows = new Map((await toRows(docs.filter(fits))).map((r) => [r.key, r]));
      return docs.map((d) => rows.get(`${jobIdOf(d.ref)}~${d.id}`) ?? null);
    },
  });
}

/** Transactions with exactly this provider or bank reference, whatever their date. */
export async function findTransactions(actor: AdminActor, reference: string): Promise<TransactionRow[]> {
  assertAdmin(actor);
  const env = paymentEnvironment();
  const snap = await allLedgers().where("reference", "==", reference).limit(50).get();
  const rows = await toRows(snap.docs.filter((d) => countsIn(env, d.data() as LedgerEntryDoc)));
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}

type Table = { header: string[]; rows: CsvValue[][] };
const TIME = "Date and time (Sri Lanka)";
const environmentLabel = (e: PaymentEnvironment | null) => (e === null ? "Cash" : e === "live" ? "Live" : e === "sandbox" ? "PayHere sandbox (not real money)" : "Test (not real money)");
const stamp = (t: unknown) => (day(t) ? formatStamp(day(t)!) : null);

/** Ids instead of customers' names, and no notes or reasons: those can hold private details. */
const builders: Record<ReportKind, (range: DateRange, env: PaymentEnvironment) => Promise<Table>> = {
  transactions: async (range, env) => {
    const docs = await readAll(between(allLedgers(), "at", range).orderBy("at", "desc"));
    const rows = await toRows(docs.filter((d) => countsIn(env, d.data() as LedgerEntryDoc)));
    return {
      header: [TIME, "Type", "Amount (LKR)", "Change in what the customer has paid (LKR)", "Environment", "Reference", "Job ID", "Job", "Customer ID", "Technician ID", "Technician"],
      rows: rows.map((r) => [formatStamp(new Date(r.at)), ledgerTypeLabels[r.type], r.amountLkr, r.effectLkr, environmentLabel(r.environment), r.reference, r.bookingId, r.jobTitle, r.customerId, r.technicianId, r.technicianName]),
    };
  },
  refunds: async (range, env) => {
    const docs = await readAll(between(db().collection(collections.refunds), "createdAt", range).orderBy("createdAt", "desc"));
    return {
      header: ["Requested (Sri Lanka)", "Status", "Amount (LKR)", "Refunded (Sri Lanka)", "Made through", "Environment", "Refund reference", "Payment ID", "Requested by", "Refund ID", "Job ID", "Job", "Customer ID", "Technician ID"],
      rows: docs
        .map((d) => ({ id: d.id, r: d.data() as RefundDoc }))
        .filter(({ r }) => r.environment === env)
        .map(({ id, r }) => [
          stamp(r.createdAt),
          refundStatusLabels[r.status],
          r.amountLkr,
          stamp(r.completedAt),
          r.method === "api" ? "PayHere, from this site" : r.method === "manual" ? "PayHere's dashboard" : null,
          environmentLabel(r.environment),
          r.reference,
          r.attemptId,
          r.requestedByRole === "admin" ? "Handy Ceylon" : "Customer",
          id,
          r.bookingId,
          r.title,
          r.customerId,
          r.technicianId,
        ]),
    };
  },
  settlements: async (range, env) => {
    const settlements = await settledBetween(range, env);
    const names = await displayNames(collections.technicians, settlements.map((s) => s.technicianId));
    return {
      header: ["Settled (Sri Lanka)", "Job ID", "Technician ID", "Technician", "Collected from the customer (LKR)", "Of which cash held by the technician (LKR)", "Commission %", "Platform commission (LKR)", "Technician earnings (LKR)", "Paid to the technician (LKR)", "Received from the technician (LKR)", "Environment", "Reference"],
      rows: settlements.map((s) => [
        stamp(s.settledAt),
        s.bookingId,
        s.technicianId,
        names.get(s.technicianId) ?? null,
        s.collectedLkr,
        s.cashLkr,
        s.commissionBps / 100,
        s.commissionLkr,
        s.technicianShareLkr,
        Math.max(0, s.payoutLkr),
        Math.max(0, -s.payoutLkr),
        environmentLabel(s.environment),
        s.reference,
      ]),
    };
  },
};

export type ExportedReport = { filename: string; csv: string; rows: number };

/** Builds a CSV file and records who took it and why. Nothing is returned unless that was recorded. */
export async function exportReport(actor: AdminActor, kind: ReportKind, { range, reason }: { range: DateRange; reason: string }): Promise<ExportedReport> {
  assertAdmin(actor);
  const env = paymentEnvironment();
  const { header, rows } = await builders[kind](range, env);
  await recordAuditNow(actor, {
    action: "report_exported",
    target: { type: "report", id: kind, label: reportLabels[kind], link: null },
    reason,
    changes: [
      { field: "Dates", from: null, to: rangeText(range) },
      { field: "Rows", from: null, to: String(rows.length) },
    ],
  });
  const test = env === "live" ? "" : `-${env}`;
  return { filename: `handy-ceylon-${kind}${test}-${range.from}-to-${range.to}.csv`, csv: toCsv(header, rows), rows: rows.length };
}
