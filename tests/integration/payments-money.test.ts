import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cancelBooking, decideQuotation } from "@/features/bookings/server/repository";
import { listPaymentsPage, summarizePayments } from "@/features/admin/server/payments";
import { reportCash, respondToCash } from "@/features/payments/server/cash";
import { getAdminPaymentRecords, getPaymentView, getSettledEarnings, listEarnings, listOwnAttempts, listPaymentWork } from "@/features/payments/server/queries";
import { issueRefund, rejectRefundRequest, requestRefund, resolveRefund, resolveReview } from "@/features/payments/server/refunds";
import { recordSettlement } from "@/features/payments/server/settlements";
import { adminDb } from "@/lib/firebase/admin";

import { resetEmulators, seedCatalogue } from "./helpers";
import {
  account,
  answerCash,
  completedJob,
  inspectedJob,
  ledger,
  payOnline,
  read,
  REPAIRS,
  root,
  sandbox,
  stubPayHere,
  VISIT_FEE,
} from "./payment-helpers";

const TOTAL = VISIT_FEE + REPAIRS;
const withApi = { PAYHERE_APP_ID: "app", PAYHERE_APP_SECRET: "secret" };
const first = { after: null, trail: [] };
let k = 0;
const submissionKey = () => `refund-key-${Date.now()}-${++k}`;

beforeEach(async () => {
  sandbox();
  await resetEmulators();
  await seedCatalogue();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const paidJob = async () => {
  const job = await completedJob();
  return { ...job, ...(await payOnline(job, TOTAL)) };
};
const refundOf = (attemptId: string, amountLkr: number, extra = {}) => ({
  attemptId,
  amountLkr,
  reason: "Tap still drips",
  submissionKey: submissionKey(),
  requestId: undefined,
  ...extra,
});

describe("refunds", () => {
  it("handles a customer's request through to PayHere, with a record of who and why", async () => {
    sandbox(withApi);
    const job = await paidJob();
    const { id } = await requestRefund(job.alice, { bookingId: job.bookingId, reason: "Tap still drips" });
    await expect(requestRefund(job.alice, { bookingId: job.bookingId, reason: "Asking again" })).rejects.toThrow(/already asked/);
    expect((await listPaymentWork(root)).refunds).toMatchObject([{ id, status: "requested", amountLkr: null }]);

    const calls = stubPayHere(() => Response.json({ status: 1, msg: "Refunded", data: 555 }));
    expect(await issueRefund(root, refundOf(job.orderId, 5000, { requestId: id }))).toEqual({ id, status: "completed" });
    expect(calls).toHaveLength(1);
    expect(await read(`refunds/${id}`)).toMatchObject({ status: "completed", decidedBy: "root", decisionReason: "Tap still drips", reference: "555" });
    expect(await read(`paymentAttempts/${job.orderId}`)).toMatchObject({ status: "partially_refunded", refundedLkr: 5000, refundReservedLkr: 0 });
    expect(await account(job.bookingId)).toMatchObject({ status: "paid", waivedLkr: 5000, openRefundId: null });
    expect((await ledger(job.bookingId)).find((e) => e.type === "refund")).toMatchObject({ effectLkr: -5000, actorId: "root", reference: "555" });

    await issueRefund(root, refundOf(job.orderId, TOTAL - 5000));
    expect((await read(`paymentAttempts/${job.orderId}`)).status).toBe("refunded");
    expect((await account(job.bookingId)).status).toBe("void");
  });

  it("refuses everyone but an administrator", async () => {
    const job = await paidJob();
    for (const actor of [job.customer, job.tom]) {
      await expect(issueRefund(actor, refundOf(job.orderId, 100))).rejects.toThrow(/Only administrators/);
      await expect(recordSettlement(actor, { bookingId: job.bookingId, expectedPayoutLkr: 0, reference: "x", note: null })).rejects.toThrow(/Only administrators/);
      await expect(resolveReview(actor, { attemptId: job.orderId, reason: "Looks fine" })).rejects.toThrow(/Only administrators/);
      await expect(listPaymentWork(actor)).rejects.toThrow(/Only administrators/);
      await expect(getAdminPaymentRecords(actor, job.bookingId)).rejects.toThrow(/Only administrators/);
    }
    await expect(requestRefund("tom", { bookingId: job.bookingId, reason: "Not mine" })).rejects.toThrow(/could not be found/);
  });

  it("never refunds more than was paid, even in simultaneous tries", async () => {
    sandbox(withApi);
    const job = await paidJob();
    const calls = stubPayHere(() => Response.json({ status: 1, data: 1 }));
    await expect(issueRefund(root, refundOf(job.orderId, TOTAL + 1))).rejects.toThrow(/At most/);
    const results = await Promise.allSettled([issueRefund(root, refundOf(job.orderId, 20_000)), issueRefund(root, refundOf(job.orderId, 20_000))]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect((await read(`paymentAttempts/${job.orderId}`)).refundedLkr).toBe(20_000);
  });

  it("sends a double-clicked refund once", async () => {
    sandbox(withApi);
    const job = await paidJob();
    const calls = stubPayHere(() => Response.json({ status: 1, data: 1 }));
    const input = refundOf(job.orderId, 1000);
    await Promise.all([issueRefund(root, input), issueRefund(root, input)]);
    await issueRefund(root, input);
    expect(calls).toHaveLength(1);
    expect((await read(`paymentAttempts/${job.orderId}`)).refundedLkr).toBe(1000);
  });

  it("holds an unclear answer for checking instead of retrying", async () => {
    sandbox(withApi);
    const job = await paidJob();
    stubPayHere(() => new Response("Bad gateway", { status: 502 }));
    const { id, status } = await issueRefund(root, refundOf(job.orderId, 1000));
    expect(status).toBe("needs_review");
    expect(await read(`paymentAttempts/${job.orderId}`)).toMatchObject({ status: "successful", refundedLkr: 0, refundReservedLkr: 1000 });
    await expect(issueRefund(root, refundOf(job.orderId, TOTAL))).rejects.toThrow(/At most/);

    await resolveRefund(root, { refundId: id, outcome: "completed", reference: "PH-1", note: null });
    expect(await read(`paymentAttempts/${job.orderId}`)).toMatchObject({ refundedLkr: 1000, refundReservedLkr: 0 });
    await expect(resolveRefund(root, { refundId: id, outcome: "failed", reference: undefined, note: null })).rejects.toThrow(/already been finished/);
  });

  it("releases the money when PayHere refuses", async () => {
    sandbox(withApi);
    const job = await paidJob();
    stubPayHere(() => Response.json({ status: -1, msg: "Insufficient balance" }));
    const { id, status } = await issueRefund(root, refundOf(job.orderId, 1000));
    expect(status).toBe("failed");
    expect(await read(`refunds/${id}`)).toMatchObject({ statusMessage: "Insufficient balance" });
    expect(await read(`paymentAttempts/${job.orderId}`)).toMatchObject({ refundedLkr: 0, refundReservedLkr: 0 });
    expect((await ledger(job.bookingId)).some((e) => e.type === "refund")).toBe(false);
  });

  it("without API keys, waits for the dashboard refund to be recorded", async () => {
    const job = await paidJob();
    const { id, status } = await issueRefund(root, refundOf(job.orderId, 1000));
    expect(status).toBe("processing");
    expect((await account(job.bookingId)).online.refundedLkr).toBe(0);
    await resolveRefund(root, { refundId: id, outcome: "completed", reference: "PH-2", note: null });
    expect((await account(job.bookingId)).online.refundedLkr).toBe(1000);
  });

  it("declines a request with a reason the customer sees", async () => {
    const job = await paidJob();
    const { id } = await requestRefund(job.alice, { bookingId: job.bookingId, reason: "Changed my mind" });
    await rejectRefundRequest(root, { refundId: id, reason: "The work was completed as agreed" });
    const view = (await getPaymentView(job.customer, job.bookingId))!;
    expect(view.refunds).toMatchObject([{ status: "rejected", decisionReason: "The work was completed as agreed" }]);
    expect(view.canRequestRefund).toBe(true);
    await expect(issueRefund(root, refundOf(job.orderId, 100, { requestId: id }))).resolves.toMatchObject({ status: "rejected" });
  });
});

describe("cancelling after paying", () => {
  it("keeps the visit fee when the customer rejects the quotation", async () => {
    const job = await inspectedJob();
    await payOnline(job, VISIT_FEE);
    await decideQuotation(job.alice, { quotationId: job.quotationId, decision: "reject", reason: "Too expensive" });
    expect(await account(job.bookingId)).toMatchObject({ status: "paid", totalDueLkr: VISIT_FEE, creditedLkr: VISIT_FEE });
  });

  it("owes the fee back when an administrator cancels, and refunding it closes the account", async () => {
    sandbox(withApi);
    const job = await inspectedJob();
    const { orderId } = await payOnline(job, VISIT_FEE);
    await cancelBooking(root, { bookingId: job.bookingId, reason: "Technician complaint" });
    expect(await account(job.bookingId)).toMatchObject({ status: "refund_due", totalDueLkr: 0 });
    expect((await summarizePayments(root)).refund_due).toEqual({ count: 1, outstandingLkr: -VISIT_FEE });
    stubPayHere(() => Response.json({ status: 1, data: 9 }));
    await issueRefund(root, refundOf(orderId, VISIT_FEE));
    expect(await account(job.bookingId)).toMatchObject({ status: "void", waivedLkr: 0, creditedLkr: 0 });
  });
});

describe("cash", () => {
  it("counts only once the customer confirms it", async () => {
    const job = await completedJob();
    await expect(reportCash("tom", { bookingId: job.bookingId, amountLkr: TOTAL + 1 })).rejects.toThrow(/Only/);
    await reportCash("tom", { bookingId: job.bookingId, amountLkr: 10_000 });
    expect((await account(job.bookingId)).creditedLkr).toBe(0);
    await expect(answerCash(job.tom, { bookingId: job.bookingId, decision: "confirm", note: null })).rejects.toThrow(/other party/);

    const confirm = () => answerCash(job.customer, { bookingId: job.bookingId, decision: "confirm", note: null });
    const results = await Promise.allSettled([confirm(), confirm()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await account(job.bookingId)).toMatchObject({ status: "due", cashPaidLkr: 10_000, online: null });
    expect((await getPaymentView(job.customer, job.bookingId))!.payable?.amountLkr).toBe(TOTAL - 10_000);
  });

  it("records a dispute without crediting it", async () => {
    const job = await completedJob();
    await reportCash("tom", { bookingId: job.bookingId, amountLkr: 5000 });
    await answerCash(job.customer, { bookingId: job.bookingId, decision: "dispute", note: "I paid nothing yet" });
    expect(await account(job.bookingId)).toMatchObject({ status: "due", cashPaidLkr: 0, pendingCash: null });
    expect(await ledger(job.bookingId)).toMatchObject([{ type: "cash_disputed", effectLkr: 0, note: "I paid nothing yet" }]);
  });

  it("takes an answer only about the report the customer was shown", async () => {
    const job = await completedJob();
    await reportCash("tom", { bookingId: job.bookingId, amountLkr: 5000 });
    const shown = (await getPaymentView(job.customer, job.bookingId))!.pendingCash!;
    expect(shown.amountLkr).toBe(5000);

    // The technician swaps in a larger amount while the customer's page still says 5,000.
    await answerCash(job.tom, { bookingId: job.bookingId, decision: "withdraw", note: null });
    await reportCash("tom", { bookingId: job.bookingId, amountLkr: 20_000 });
    for (const decision of ["confirm", "dispute"] as const) {
      await expect(respondToCash(job.customer, { bookingId: job.bookingId, reportId: shown.id, decision, note: "I paid 5,000" })).rejects.toThrow(/now says .*20,000/);
    }
    expect(await account(job.bookingId)).toMatchObject({ cashPaidLkr: 0, pendingCash: { amountLkr: 20_000 } });
    expect(await ledger(job.bookingId)).toEqual([]);
  });
});

describe("settlement", () => {
  it("shows collected money as pending until an administrator settles it, once", async () => {
    const job = await paidJob();
    const pending = (await listEarnings("tom", first)).items[0];
    expect(pending.position).toMatchObject({ state: "pending", amounts: { commissionLkr: 2750, technicianShareLkr: 24_750, payoutLkr: 24_750 } });
    expect(await getSettledEarnings("tom")).toEqual({ jobs: 0, collectedLkr: 0, commissionLkr: 0, technicianShareLkr: 0 });

    const input = { bookingId: job.bookingId, expectedPayoutLkr: 24_750, reference: "BANK-1", note: null };
    await expect(recordSettlement(root, { ...input, expectedPayoutLkr: 27_500 })).rejects.toThrow(/amount has changed/);
    const results = await Promise.allSettled([recordSettlement(root, input), recordSettlement(root, input)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await listEarnings("tom", first)).items[0]).toMatchObject({ position: { state: "settled" }, reference: "BANK-1" });
    expect(await getSettledEarnings("tom")).toEqual({ jobs: 1, collectedLkr: 27_500, commissionLkr: 2750, technicianShareLkr: 24_750 });
    expect((await getSettledEarnings("someone-else")).jobs).toBe(0);

    const customerView = (await getPaymentView(job.customer, job.bookingId))!;
    expect(customerView.settlement).toBeNull();
    expect(customerView.ledger.some((e) => e.type === "settlement")).toBe(false);
  });

  it("waits for full payment, open refunds and a commission", async () => {
    const job = await completedJob();
    const input = { bookingId: job.bookingId, expectedPayoutLkr: 24_750, reference: "BANK-1", note: null };
    await expect(recordSettlement(root, input)).rejects.toThrow(/isn't fully paid/);
    await payOnline(job, TOTAL);
    await requestRefund(job.alice, { bookingId: job.bookingId, reason: "Tap still drips" });
    await expect(recordSettlement(root, input)).rejects.toThrow(/refund or cash report is open/);
    await adminDb().doc(`payments/${job.bookingId}`).update({ openRefundId: null });
    sandbox({ PLATFORM_COMMISSION_PERCENT: "" });
    await expect(recordSettlement(root, input)).rejects.toThrow(/PLATFORM_COMMISSION_PERCENT/);
  });
});

describe("lists", () => {
  it("gives customers their own payments and administrators the totals", async () => {
    const job = await paidJob();
    expect((await listOwnAttempts(job.alice, first)).items).toMatchObject([{ id: job.orderId, status: "successful" }]);
    expect((await listOwnAttempts("tom", first)).items).toEqual([]);
    expect((await listPaymentsPage(root, "paid", first)).items).toMatchObject([{ bookingId: job.bookingId, paidLkr: TOTAL, balanceLkr: 0 }]);
    const records = await getAdminPaymentRecords(root, job.bookingId);
    expect(records.attempts).toHaveLength(1);
    expect(records.events).toMatchObject([{ outcome: "applied", source: "webhook", deliveries: 1 }]);
  });
});
