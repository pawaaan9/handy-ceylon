import { Timestamp } from "firebase-admin/firestore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as exportRoute } from "@/app/api/admin/reports/[report]/route";
import { reportKinds } from "@/features/admin/reports";
import { listAuditFor } from "@/features/admin/server/audit";
import { exportReport, findTransactions, getFinanceSummary, listTransactionsPage } from "@/features/admin/server/finance";
import {
  getActivityTrend,
  getAttention,
  getCaseMetrics,
  getCheckoutMetrics,
  getJobMetrics,
  getPeopleMetrics,
  getQuotationMetrics,
  getRecentActivity,
  getRequestMetrics,
} from "@/features/admin/server/overview";
import { listPaymentsPage, summarizePayments } from "@/features/admin/server/payments";
import { getCurrentUser, type CurrentUser } from "@/features/auth/server/dal";
import { cancelBooking } from "@/features/bookings/server/repository";
import { reportCash } from "@/features/payments/server/cash";
import { issueRefund, resolveRefund } from "@/features/payments/server/refunds";
import { recordSettlement } from "@/features/payments/server/settlements";
import { openCaseSchema } from "@/features/support/schemas";
import { openCase } from "@/features/support/server/repository";
import { parseDateRange } from "@/lib/date-range";
import { addDays, colomboToday } from "@/lib/dates";
import { adminDb } from "@/lib/firebase/admin";

import { resetEmulators, seedCatalogue } from "./helpers";
import { answerCash, completedJob, inspectedJob, ledger, payOnline, REPAIRS, root, sandbox, VISIT_FEE } from "./payment-helpers";

vi.mock("@/features/auth/server/dal", async (original) => ({ ...(await original<object>()), getCurrentUser: vi.fn() }));

const TOTAL = VISIT_FEE + REPAIRS;
const REFUND = 2_000;
const COMMISSION = (TOTAL - REFUND) / 10;
const first = { after: null, trail: [] };
const today = () => parseDateRange({ range: "today" });
const lastYear = () => parseDateRange({ from: addDays(colomboToday(), -400), to: addDays(colomboToday(), -380) });
let n = 0;

beforeEach(async () => {
  sandbox();
  await resetEmulators();
  await seedCatalogue();
});
afterEach(() => vi.unstubAllEnvs());

/** Paid online, partly refunded, then settled: 27,500 in, 2,000 back, 2,550 commission. */
async function settledJob() {
  const job = await completedJob();
  const paid = await payOnline(job, TOTAL);
  const { id: refundId } = await issueRefund(root, {
    attemptId: paid.orderId,
    amountLkr: REFUND,
    reason: "Part of the work was left out",
    submissionKey: `finance-key-${Date.now()}-${++n}`,
    requestId: undefined,
    caseId: undefined,
  });
  await resolveRefund(root, { refundId, outcome: "completed", reference: "RF-77", note: null });
  await recordSettlement(root, { bookingId: job.bookingId, expectedPayoutLkr: TOTAL - REFUND - COMMISSION, reference: "=BANK-1", note: null });
  return { ...job, ...paid };
}

describe("finance", () => {
  it("separates what customers paid, refunds, platform revenue and technician earnings", async () => {
    await settledJob();
    const summary = await getFinanceSummary(root, today());
    expect(summary).toEqual({
      online: { count: 1, lkr: TOTAL },
      cash: { count: 0, lkr: 0 },
      gross: { count: 1, lkr: TOTAL },
      refunds: { count: 1, lkr: REFUND },
      reversals: { count: 0, lkr: 0 },
      netLkr: TOTAL - REFUND,
      unsettledLkr: 0,
      lateReturnsLkr: 0,
      settled: { jobs: 1, collectedLkr: TOTAL - REFUND, commissionLkr: COMMISSION, technicianLkr: TOTAL - REFUND - COMMISSION, paidOutLkr: TOTAL - REFUND - COMMISSION, receivedLkr: 0 },
    });
    expect((await getFinanceSummary(root, lastYear())).gross.count).toBe(0);
  });

  it("shows no revenue for money that isn't settled, and never mixes sandbox with live", async () => {
    const job = await inspectedJob();
    await payOnline(job, VISIT_FEE);
    expect(await getFinanceSummary(root, today())).toMatchObject({ gross: { lkr: VISIT_FEE }, unsettledLkr: VISIT_FEE, settled: { jobs: 0, commissionLkr: 0, technicianLkr: 0 } });
    sandbox({ PAYMENTS_MODE: "off" }); // only real money counts now
    expect(await getFinanceSummary(root, today())).toMatchObject({ gross: { count: 0, lkr: 0 }, netLkr: 0 });
    expect((await listTransactionsPage(root, { range: today(), type: null }, first)).items).toEqual([]);
    expect(await findTransactions(root, "320000000001")).toEqual([]);
  });

  it("lists transactions a page at a time, by type and by reference", async () => {
    const job = await settledJob();
    const page = (type: "refund" | null, after: string | null = null, size = 2) => listTransactionsPage(root, { range: today(), type }, { after, trail: [] }, size);
    const one = await page(null);
    const two = await page(null, one.nextAfter);
    expect([...one.items, ...two.items].map((t) => t.type)).toEqual(["settlement", "refund", "online_payment"]);
    expect(two.nextAfter).toBeNull();
    expect((await page("refund")).items).toMatchObject([{ bookingId: job.bookingId, effectLkr: -REFUND, reference: "RF-77", jobTitle: "Dripping bathroom tap", technicianName: "Tech tom" }]);
    expect((await findTransactions(root, job.paymentId)).map((t) => t.type)).toEqual(["online_payment"]);
    expect(await findTransactions(root, "RF")).toEqual([]);
  });

  it("counts cash separately and what technicians owe on it", async () => {
    const job = await completedJob();
    await reportCash("tom", { bookingId: job.bookingId, amountLkr: TOTAL });
    await answerCash({ uid: job.alice, role: "customer" }, { bookingId: job.bookingId, decision: "confirm", note: null });
    await recordSettlement(root, { bookingId: job.bookingId, expectedPayoutLkr: -TOTAL / 10, reference: "CASH-1", note: null });
    expect(await getFinanceSummary(root, today())).toMatchObject({
      online: { lkr: 0 },
      cash: { count: 1, lkr: TOTAL },
      settled: { commissionLkr: TOTAL / 10, paidOutLkr: 0, receivedLkr: TOTAL / 10 },
    });
  });
});

describe("CSV reports", () => {
  const call = (report: string, body: unknown = { from: colomboToday(), to: colomboToday(), reason: "Monthly accounts" }, headers: Record<string, string> = {}) =>
    exportRoute(
      new Request(`https://shop.example/api/admin/reports/${report}`, {
        method: "POST",
        headers: { host: "shop.example", origin: "https://shop.example", "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ report }) },
    );

  it("are for administrators only", async () => {
    await settledJob();
    const before = (await adminDb().collection("adminAuditLog").get()).size;
    vi.mocked(getCurrentUser).mockResolvedValue(null);
    expect((await call("transactions")).status).toBe(401);
    for (const role of ["customer", "technician", null] as const) {
      vi.mocked(getCurrentUser).mockResolvedValue({ uid: "tom", role } as CurrentUser);
      const response = await call("transactions");
      expect(response.status).toBe(403);
      expect(await response.text()).not.toContain("Dripping");
    }
    vi.mocked(getCurrentUser).mockResolvedValue({ uid: "root", role: "admin" } as CurrentUser);
    expect((await call("transactions", undefined, { origin: "https://evil.example" })).status).toBe(403);
    expect((await call("transactions", undefined, { "content-type": "text/plain" })).status).toBe(403);
    expect((await call("customers")).status).toBe(404);
    expect((await call("transactions", { from: colomboToday(), to: colomboToday(), reason: "" })).status).toBe(400);
    expect((await adminDb().collection("adminAuditLog").get()).size).toBe(before);
  });

  it("match the records, name nobody's contact details, and are recorded with a reason", async () => {
    const job = await settledJob();
    vi.mocked(getCurrentUser).mockResolvedValue({ uid: "root", role: "admin" } as CurrentUser);
    const files: Record<string, string> = {};
    for (const kind of reportKinds) {
      const response = await call(kind);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect(response.headers.get("content-disposition")).toBe(`attachment; filename="handy-ceylon-${kind}-sandbox-${colomboToday()}-to-${colomboToday()}.csv"`);
      files[kind] = await response.text();
    }
    const rows = (kind: string) => files[kind].trim().split("\r\n");
    expect(rows("transactions")).toHaveLength(4);
    expect(rows("transactions")[3]).toContain(`Online payment,${TOTAL},${TOTAL},PayHere sandbox (not real money),${job.paymentId},${job.bookingId}`);
    expect(rows("transactions")[2]).toContain(`Refund,${REFUND},-${REFUND}`);
    expect(rows("refunds")[1]).toContain(`Refunded,${REFUND}`);
    expect(rows("settlements")[1]).toContain(`${TOTAL - REFUND},0,10,${COMMISSION},${TOTAL - REFUND - COMMISSION}`);
    expect(rows("settlements")[1]).toContain("'=BANK-1"); // can't run as a formula
    expect(Object.values(files).join()).not.toMatch(/alice@example|Nimal|1234567|Temple Road|left out/);
    expect(await listAuditFor(root, "transactions")).toMatchObject([
      { action: "report_exported", reason: "Monthly accounts", changes: expect.arrayContaining([{ field: "Rows", from: null, to: "3" }]) },
    ]);
  });
});

describe("dashboard", () => {
  it("counts people, requests, jobs, quotations and checkouts from the records", async () => {
    const job = await settledJob();
    const range = today();
    const pending = { applicationStatus: "pending", displayName: "Pat", submittedAt: Timestamp.now() };
    await adminDb().doc("technicianApplications/pat").set(pending);
    expect(await getPeopleMetrics(root, range)).toMatchObject({ customers: 1, newCustomers: 1, approvedTechnicians: 1, newTechnicians: 1, waitingApplications: 1 });
    expect((await getRequestMetrics(root, range)).assigned).toEqual({ urgent: 0, quote_visit: 1, quote_online: 0 });
    expect(await getJobMetrics(root, range)).toMatchObject({ active: 0, started: 1, completed: 1, cancelled: 0 });
    expect(await getQuotationMetrics(root, range)).toEqual({ sent: 1, accepted: 1, rejected: 0, waitingForCustomer: 0, waitingForRevision: 0 });
    const checkouts = await getCheckoutMetrics(root, range);
    expect(checkouts.byStatus.filter((s) => s.count > 0)).toEqual([{ status: "partially_refunded", count: 1 }]);
    expect(checkouts.openRefunds).toBe(0);
    const activity = await getRecentActivity(root, 20);
    expect(activity.map((a) => a.what)).toEqual(expect.arrayContaining(["New customer", "Technician application", "New request", "Technician assigned", "Job completed", "Online payment", "Refund", "Settled with the technician"]));
    expect(activity.map((a) => a.at)).toEqual(activity.map((a) => a.at).toSorted().reverse());
    expect(activity.find((a) => a.what === "Job completed")?.href).toBe(`/admin/jobs/${job.bookingId}`);

    const trend = await getActivityTrend(root, range);
    expect(trend.reduce((n, s) => n + s.requests, 0)).toBe(1);
    expect(trend.reduce((n, s) => n + s.completed, 0)).toBe(1);
    expect(await getAttention(root)).toEqual({ applications: 1, cases: 0, refunds: 0, reports: 0, reviews: 0 });

    const old = lastYear();
    expect(await getPeopleMetrics(root, old)).toMatchObject({ customers: 1, newCustomers: 0, newTechnicians: 0 });
    expect(await getJobMetrics(root, old)).toMatchObject({ started: 0, completed: 0 });
  });

  it("counts a request nobody took in time as expired, even before anyone opens it", async () => {
    const add = (id: string, hoursAgo: number, mode: string, status = "open") =>
      adminDb().doc(`serviceRequests/${id}`).set({ status, mode, createdAt: Timestamp.fromMillis(Date.now() - hoursAgo * 3_600_000) });
    await Promise.all([add("a", 1, "urgent"), add("b", 30, "urgent"), add("c", 30, "quote_online"), add("d", 24 * 8, "quote_online"), add("e", 2, "quote_visit", "cancelled"), add("f", 48, "quote_visit", "expired")]);
    expect(await getRequestMetrics(root, parseDateRange({ range: "30d" }))).toEqual({
      open: { urgent: 1, quote_visit: 0, quote_online: 1 },
      assigned: { urgent: 0, quote_visit: 0, quote_online: 0 },
      cancelled: { urgent: 0, quote_visit: 1, quote_online: 0 },
      expired: { urgent: 1, quote_visit: 1, quote_online: 1 },
    });
  });

  it("shows active and cancelled jobs, and the cases waiting longest", async () => {
    const job = await inspectedJob();
    expect((await getJobMetrics(root, today())).byStatus.find((s) => s.status === "awaiting_customer_approval")?.count).toBe(1);
    expect(await getQuotationMetrics(root, today())).toMatchObject({ sent: 1, waitingForCustomer: 1 });
    const { id } = await openCase(job.alice, openCaseSchema.parse({ bookingId: job.bookingId, category: "work", description: "Nobody answers when I call about this.", attachments: [], submissionKey: `finance-case-${Date.now()}` }));
    expect(await getCaseMetrics(root)).toMatchObject({ unresolved: 1, byStatus: { open: 1 }, oldest: [{ id, title: "Dripping bathroom tap" }] });
    await cancelBooking(root, { bookingId: job.bookingId, reason: "The customer sold the house." });
    expect(await getJobMetrics(root, today())).toMatchObject({ active: 0, cancelled: 1 });
  });

  it("is for administrators only", async () => {
    const range = today();
    const actor = { uid: "tom", role: "technician" as const };
    const reads = [
      () => getPeopleMetrics(actor, range),
      () => getRequestMetrics(actor, range),
      () => getJobMetrics(actor, range),
      () => getQuotationMetrics(actor, range),
      () => getCheckoutMetrics(actor, range),
      () => getCaseMetrics(actor),
      () => getActivityTrend(actor, range),
      () => getAttention(actor),
      () => getRecentActivity(actor),
      () => getFinanceSummary(actor, range),
      () => listTransactionsPage(actor, { range, type: null }, first),
      () => findTransactions(actor, "x"),
      () => exportReport(actor, "transactions", { range, reason: "Curious" }),
      () => listPaymentsPage(actor, null, first),
      () => summarizePayments(actor),
    ];
    for (const read of reads) await expect(read()).rejects.toThrow(/Only administrators/);
  });

  it("can't change the transaction history it reads", async () => {
    const job = await settledJob();
    const before = await ledger(job.bookingId);
    await getFinanceSummary(root, today());
    await exportReport(root, "transactions", { range: today(), reason: "Checking" });
    expect(await ledger(job.bookingId)).toEqual(before);
  });
});
