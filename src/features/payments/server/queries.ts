import "server-only";

import type { Timestamp } from "firebase-admin/firestore";

import { getPaymentConfig } from "@/config/payments.server";
import { assertAdmin, type AdminActor } from "@/features/admin/server/actor";
import type { Actor } from "@/features/bookings/server/shared";
import type { BookingStatus } from "@/features/bookings/types";
import { adminDb } from "@/lib/firebase/admin";
import { collections } from "@/lib/firestore/collections";
import type {
  BookingDoc,
  LedgerEntryDoc,
  PaymentAttemptDoc,
  PaymentDoc,
  PaymentEventDoc,
  QuotationDoc,
  RefundDoc,
  SettlementDoc,
} from "@/lib/firestore/models";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import type { Page, PageRequest } from "@/lib/pagination";

import { amountOwed, netPaid, payableNow, statusIn, type Payable } from "../account";
import type { AccountStatus, LedgerType, PaymentEnvironment, RefundStatus } from "../types";
import { getProvider } from "./providers";
import { REFUND_STALE_MS } from "./refunds";
import { settlementPosition, type SettlementPosition } from "./settlements";
import { refs } from "./shared";

const iso = (t: unknown) => (t as Timestamp | null | undefined)?.toDate().toISOString() ?? null;
const isoOr = (t: unknown) => iso(t) ?? new Date(0).toISOString();

export type LedgerView = {
  id: string;
  type: LedgerType;
  amountLkr: number;
  effectLkr: number;
  environment: PaymentEnvironment | null;
  reference: string | null;
  note: string | null;
  at: string;
};

export type RefundView = {
  id: string;
  bookingId: string;
  attemptId: string | null;
  title: string;
  environment: PaymentEnvironment;
  amountLkr: number | null;
  status: RefundStatus;
  method: RefundDoc["method"];
  reason: string;
  decisionReason: string | null;
  reference: string | null;
  statusMessage: string | null;
  requestedByRole: "customer" | "admin";
  caseId: string | null;
  createdAt: string;
  completedAt: string | null;
  /** An administrator can record the result now. */
  resolvable: boolean;
};

export type AttemptView = Omit<PaymentAttemptDoc, "createdAt" | "updatedAt" | "completedAt" | "lastLookupAt"> & {
  id: string;
  createdAt: string;
  completedAt: string | null;
};

/** A job's account as one party may see it. */
export type PaymentView = {
  bookingId: string;
  bookingStatus: BookingStatus;
  environment: PaymentEnvironment;
  status: AccountStatus;
  lines: { label: string; amountLkr: number }[];
  totalLkr: number;
  paidOnlineLkr: number;
  paidCashLkr: number;
  refundedLkr: number;
  chargedBackLkr: number;
  /** Positive: still owed. Negative: refund owed to the customer. */
  balanceLkr: number;
  payable: Payable | null;
  online: { available: boolean; maxLkr: number };
  /** PayHere sends the receipt to an email address, and phone sign-ups may not have one. */
  needsEmail: boolean;
  /** Cash the technician reported and the customer hasn't answered. */
  pendingCash: { id: string; amountLkr: number } | null;
  openCheckout: { orderId: string; startedAt: string; processing: boolean } | null;
  canRequestRefund: boolean;
  refunds: RefundView[];
  ledger: LedgerView[];
  /** null for customers: this is between Handy Ceylon and the technician. */
  settlement: (SettlementPosition & { reference: string | null; changedSince: boolean }) | null;
};

function toRefundView(id: string, r: RefundDoc): RefundView {
  const waiting = r.status === "processing" && (r.method === "manual" || Date.now() - r.updatedAt.toMillis() >= REFUND_STALE_MS);
  return {
    id,
    bookingId: r.bookingId,
    attemptId: r.attemptId,
    title: r.title,
    environment: r.environment,
    amountLkr: r.amountLkr,
    status: r.status,
    method: r.method,
    reason: r.reason,
    decisionReason: r.decisionReason,
    reference: r.reference,
    statusMessage: r.statusMessage,
    requestedByRole: r.requestedByRole,
    caseId: r.caseId ?? null,
    createdAt: isoOr(r.createdAt),
    completedAt: iso(r.completedAt),
    resolvable: r.status === "needs_review" || waiting,
  };
}

function toAttemptView(id: string, a: PaymentAttemptDoc): AttemptView {
  const { createdAt, completedAt, updatedAt, lastLookupAt, ...rest } = a;
  void updatedAt; // timestamps the pages don't show
  void lastLookupAt;
  return { ...rest, id, createdAt: isoOr(createdAt), completedAt: iso(completedAt) };
}

/** The job's account for its customer, its technician or an administrator; null for anyone else. */
export async function getPaymentView(viewer: Actor, bookingId: string): Promise<PaymentView | null> {
  const config = getPaymentConfig();
  const env = config.environment;
  const [bookingSnap, paymentSnap] = await adminDb().getAll(refs.booking(bookingId), refs.payment(bookingId));
  const booking = bookingSnap.data() as BookingDoc | undefined;
  const payment = paymentSnap.data() as PaymentDoc | undefined;
  const isParty =
    booking &&
    (viewer.role === "admin" ||
      (viewer.role === "customer" && booking.customerId === viewer.uid) ||
      (viewer.role === "technician" && booking.technicianId === viewer.uid));
  if (!isParty || !payment) return null;

  const [quotationSnap, ledgerSnap, refundSnap, settlementSnap, openSnap, customerSnap] = await Promise.all([
    payment.basisQuotationId ? adminDb().collection(collections.quotations).doc(payment.basisQuotationId).get() : null,
    refs.ledger(bookingId).orderBy("at", "desc").limit(100).get(),
    refs.refunds().where("bookingId", "==", bookingId).orderBy("createdAt", "desc").limit(50).get(),
    viewer.role === "customer" ? null : refs.settlement(bookingId).get(),
    payment.openAttemptId ? refs.attempt(payment.openAttemptId).get() : null,
    viewer.role === "customer" ? adminDb().collection(collections.customers).doc(viewer.uid).get() : null,
  ]);
  const quotation = quotationSnap?.data() as QuotationDoc | undefined;
  const settled = settlementSnap?.data() as SettlementDoc | undefined;
  const open = openSnap?.data() as PaymentAttemptDoc | undefined;

  const lines = [{ label: booking.mode === "urgent" ? "Inspection fee" : "Visit fee", amountLkr: payment.visitFeeLkr }];
  if (payment.repairChargesLkr > 0) {
    if (quotation && quotation.labourLkr + quotation.materialsLkr + quotation.additionalLkr === payment.repairChargesLkr) {
      lines.push(
        { label: "Labour", amountLkr: quotation.labourLkr },
        { label: "Materials", amountLkr: quotation.materialsLkr },
        { label: "Additional charges", amountLkr: quotation.additionalLkr },
      );
    } else {
      lines.push({ label: "Repair charges", amountLkr: payment.repairChargesLkr });
    }
  }
  const waived = payment.totalDueLkr - amountOwed(payment);
  if (waived > 0) lines.push({ label: "Reduced by Handy Ceylon", amountLkr: -waived });

  const online = payment.online?.environment === env ? payment.online : null;
  const position = settlementPosition(payment, settled, env, config.commissionBps);
  const collected = netPaid(payment, env);
  return {
    bookingId,
    bookingStatus: booking.status,
    environment: env,
    status: statusIn(payment, env),
    lines: lines.filter((l) => l.amountLkr !== 0),
    totalLkr: amountOwed(payment),
    paidOnlineLkr: online?.paidLkr ?? 0,
    paidCashLkr: payment.cashPaidLkr ?? 0,
    refundedLkr: online?.refundedLkr ?? 0,
    chargedBackLkr: online?.chargedBackLkr ?? 0,
    balanceLkr: amountOwed(payment) - collected,
    payable: payableNow(payment, booking.status, env),
    online: { available: getProvider(config) !== null, maxLkr: config.maxOnlineLkr },
    needsEmail: customerSnap !== null && !customerSnap.get("email"),
    pendingCash: payment.pendingCash ? { id: payment.pendingCash.id, amountLkr: payment.pendingCash.amountLkr } : null,
    openCheckout:
      open?.status === "pending" && open.environment === env
        ? { orderId: openSnap!.id, startedAt: isoOr(open.createdAt), processing: open.providerPending }
        : null,
    canRequestRefund:
      viewer.role === "customer" && !payment.openRefundId && collected - (payment.cashPaidLkr ?? 0) > 0,
    // Why a refund was decided is between the customer and Handy Ceylon.
    refunds: viewer.role === "technician" ? [] : refundSnap.docs.map((d) => toRefundView(d.id, d.data() as RefundDoc)),
    ledger: ledgerSnap.docs
      .map((d) => {
        const e = d.data() as LedgerEntryDoc;
        return {
          id: d.id,
          type: e.type,
          amountLkr: e.amountLkr,
          effectLkr: e.effectLkr,
          environment: e.environment,
          reference: e.reference,
          note: viewer.role === "technician" && (e.type === "refund" || e.type === "adjustment") ? null : e.note,
          at: isoOr(e.at),
        };
      })
      .filter((e) => viewer.role !== "customer" || e.type !== "settlement"),
    settlement:
      viewer.role === "customer"
        ? null
        : {
            ...position,
            reference: position.state === "settled" ? (settled?.reference ?? null) : null,
            changedSince: position.state === "settled" && settled!.collectedLkr !== collected,
          },
  };
}

/** One of the customer's own checkouts; null for anyone else's. */
export async function getOwnAttempt(customerUid: string, orderId: string): Promise<AttemptView | null> {
  const snap = await refs.attempt(orderId).get();
  if (!snap.exists || snap.get("customerId") !== customerUid) return null;
  return toAttemptView(snap.id, snap.data() as PaymentAttemptDoc);
}

export async function listOwnAttempts(customerUid: string, page: PageRequest): Promise<Page<AttemptView>> {
  const after = await resolveCursor(refs.attempts(), page.after);
  return scanPage({
    query: refs.attempts().where("customerId", "==", customerUid).orderBy("createdAt", "desc"),
    after: after?.get("customerId") === customerUid ? after : null,
    keep: (docs) => docs.map((d) => toAttemptView(d.id, d.data() as PaymentAttemptDoc)),
  });
}

export type EarningsRow = {
  bookingId: string;
  title: string;
  status: AccountStatus;
  totalLkr: number;
  collectedLkr: number;
  position: SettlementPosition;
  reference: string | null;
  updatedAt: string;
};

/** A technician's jobs with money attached, and where each stands with Handy Ceylon. */
export async function listEarnings(technicianUid: string, page: PageRequest): Promise<Page<EarningsRow>> {
  const { environment: env, commissionBps } = getPaymentConfig();
  const payments = adminDb().collection(collections.payments);
  const after = await resolveCursor(payments, page.after);
  return scanPage({
    query: payments.where("technicianId", "==", technicianUid).orderBy("updatedAt", "desc"),
    after: after?.get("technicianId") === technicianUid ? after : null,
    keep: async (docs) => {
      if (docs.length === 0) return [];
      const [bookings, settlements] = await Promise.all([
        adminDb().getAll(...docs.map((d) => refs.booking(d.id))),
        adminDb().getAll(...docs.map((d) => refs.settlement(d.id))),
      ]);
      return docs.map((d, i) => {
        const p = d.data() as PaymentDoc;
        const status = statusIn(p, env);
        if (status === "void") return null;
        const settled = settlements[i].data() as SettlementDoc | undefined;
        const position = settlementPosition(p, settled, env, commissionBps);
        return {
          bookingId: d.id,
          title: (bookings[i].data() as BookingDoc | undefined)?.summary.title ?? "Job",
          status,
          totalLkr: amountOwed(p),
          collectedLkr: netPaid(p, env),
          position,
          reference: position.state === "settled" ? settled!.reference : null,
          updatedAt: isoOr(p.updatedAt),
        };
      });
    },
  });
}

/** Everything this technician has earned from jobs an administrator has settled. */
export async function getSettledEarnings(technicianUid: string) {
  const { environment: env } = getPaymentConfig();
  const snap = await adminDb()
    .collection(collections.settlements)
    .where("technicianId", "==", technicianUid)
    .select("environment", "collectedLkr", "commissionLkr", "technicianShareLkr")
    .get();
  const total = { jobs: 0, collectedLkr: 0, commissionLkr: 0, technicianShareLkr: 0 };
  for (const d of snap.docs) {
    const s = d.data() as Pick<SettlementDoc, "environment" | "collectedLkr" | "commissionLkr" | "technicianShareLkr">;
    if (s.environment !== env) continue;
    total.jobs += 1;
    total.collectedLkr += s.collectedLkr;
    total.commissionLkr += s.commissionLkr;
    total.technicianShareLkr += s.technicianShareLkr;
  }
  return total;
}

/** What needs an administrator: refund requests, unfinished refunds and flagged payments. */
export async function listPaymentWork(actor: AdminActor): Promise<{ refunds: RefundView[]; flagged: AttemptView[] }> {
  assertAdmin(actor);
  const [refunds, flagged] = await Promise.all([
    refs.refunds().where("status", "in", ["requested", "processing", "needs_review"]).limit(50).get(),
    refs.attempts().where("needsReview", "==", true).limit(50).get(),
  ]);
  const oldest = (a: { createdAt: string }, b: { createdAt: string }) => a.createdAt.localeCompare(b.createdAt);
  return {
    refunds: refunds.docs.map((d) => toRefundView(d.id, d.data() as RefundDoc)).sort(oldest),
    flagged: flagged.docs.map((d) => toAttemptView(d.id, d.data() as PaymentAttemptDoc)).sort(oldest),
  };
}

export type PaymentEventView = Pick<
  PaymentEventDoc,
  "source" | "orderId" | "providerPaymentId" | "amount" | "currency" | "statusCode" | "message" | "outcome" | "deliveries"
> & { id: string; receivedAt: string };

export async function getAdminPaymentRecords(
  actor: AdminActor,
  bookingId: string,
): Promise<{ attempts: AttemptView[]; events: PaymentEventView[] }> {
  assertAdmin(actor);
  const [attempts, events] = await Promise.all([
    refs.attempts().where("bookingId", "==", bookingId).orderBy("createdAt", "desc").limit(100).get(),
    refs.events().where("bookingId", "==", bookingId).orderBy("receivedAt", "desc").limit(100).get(),
  ]);
  return {
    attempts: attempts.docs.map((d) => toAttemptView(d.id, d.data() as PaymentAttemptDoc)),
    events: events.docs.map((d) => {
      const e = d.data() as PaymentEventDoc;
      return {
        id: d.id,
        source: e.source,
        orderId: e.orderId,
        providerPaymentId: e.providerPaymentId,
        amount: e.amount,
        currency: e.currency,
        statusCode: e.statusCode,
        message: e.message,
        outcome: e.outcome,
        deliveries: e.deliveries,
        receivedAt: isoOr(e.receivedAt),
      };
    }),
  };
}
