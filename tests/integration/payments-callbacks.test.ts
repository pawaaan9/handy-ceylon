import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { decideQuotation } from "@/features/bookings/server/repository";
import { reconcileAttempt, refreshOwnAttempt, simulatePayment, startCheckout } from "@/features/payments/server/checkout";
import { duplicateAttemptId } from "@/features/payments/server/events";
import { getOwnAttempt, getPaymentView } from "@/features/payments/server/queries";
import { adminDb } from "@/lib/firebase/admin";

import { createCustomer, resetEmulators, seedCatalogue } from "./helpers";
import {
  REPAIRS,
  VISIT_FEE,
  account,
  completedJob,
  deliver,
  inspectedJob,
  ledger,
  payOnline,
  read,
  signed,
  stubPayHere,
  sandbox,
} from "./payment-helpers";

beforeEach(async () => {
  sandbox();
  await resetEmulators();
  await seedCatalogue();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const attemptOf = (orderId: string) => read(`paymentAttempts/${orderId}`);
const events = async () => (await adminDb().collection("paymentEvents").get()).docs.map((d) => d.data());
const openVisitFee = async () => {
  const job = await inspectedJob();
  const { orderId, checkout } = await startCheckout(job.alice, { bookingId: job.bookingId, expectedAmountLkr: VISIT_FEE });
  return { ...job, orderId, checkout };
};

describe("starting a checkout", () => {
  it("shows the breakdown first, then charges the server's own amount", async () => {
    const { customer, bookingId, checkout, orderId } = await openVisitFee();
    const view = (await getPaymentView(customer, bookingId))!;
    expect(view).toMatchObject({
      payable: { purpose: "visit_fee", amountLkr: VISIT_FEE },
      lines: [{ label: "Visit fee", amountLkr: VISIT_FEE }],
      settlement: null,
      needsEmail: false,
    });
    expect(checkout.fields).toMatchObject({ amount: "1500.00", currency: "LKR", order_id: orderId });
    expect(await attemptOf(orderId)).toMatchObject({ status: "pending", amountLkr: VISIT_FEE, currency: "LKR", environment: "sandbox" });
    expect((await account(bookingId)).creditedLkr).toBe(0);
  });

  it("refuses an amount the customer changed", async () => {
    const { alice, bookingId } = await inspectedJob();
    await expect(startCheckout(alice, { bookingId, expectedAmountLkr: 1 })).rejects.toThrow(/amount to pay is now/);
    expect((await adminDb().collection("paymentAttempts").get()).size).toBe(0);
  });

  it("is only for the booking's own customer", async () => {
    const { bookingId, orderId } = await openVisitFee();
    const bob = await createCustomer("bob@example.com", "0779999999");
    await expect(startCheckout(bob, { bookingId, expectedAmountLkr: VISIT_FEE })).rejects.toThrow(/could not be found/);
    await expect(startCheckout("tom", { bookingId, expectedAmountLkr: VISIT_FEE })).rejects.toThrow(/could not be found/);
    expect(await getPaymentView({ uid: bob, role: "customer" }, bookingId)).toBeNull();
    expect(await getPaymentView({ uid: "tina", role: "technician" }, bookingId)).toBeNull();
    expect(await getOwnAttempt(bob, orderId)).toBeNull();
    await expect(refreshOwnAttempt(bob, orderId)).rejects.toThrow(/could not be found/);
  });

  it("gives simultaneous clicks one order", async () => {
    const { alice, bookingId } = await inspectedJob();
    const input = { bookingId, expectedAmountLkr: VISIT_FEE };
    const orders = await Promise.all([startCheckout(alice, input), startCheckout(alice, input), startCheckout(alice, input)]);
    expect(new Set(orders.map((o) => o.orderId)).size).toBe(1);
    expect((await adminDb().collection("paymentAttempts").get()).size).toBe(1);
  });

  it("offers nothing once paid, over the limit, or while payments are off", async () => {
    const job = await completedJob();
    const input = { bookingId: job.bookingId, expectedAmountLkr: VISIT_FEE + REPAIRS };
    sandbox({ PAYMENTS_MAX_ONLINE_LKR: "20000" });
    await expect(startCheckout(job.alice, input)).rejects.toThrow(/limited to/);
    sandbox({ PAYMENTS_MODE: "off" });
    await expect(startCheckout(job.alice, input)).rejects.toThrow(/isn't available/);
    sandbox();
    await payOnline(job, VISIT_FEE + REPAIRS);
    await expect(startCheckout(job.alice, input)).rejects.toThrow(/nothing to pay/);
  });

  it("waits while the last payment is still processing", async () => {
    const { alice, bookingId, orderId } = await openVisitFee();
    expect(await deliver(signed({ orderId, statusCode: "0" }))).toBe(200);
    await expect(startCheckout(alice, { bookingId, expectedAmountLkr: VISIT_FEE })).rejects.toThrow(/still being processed/);
  });
});

describe("PayHere callbacks", () => {
  it("credits a payment only when the signed confirmation arrives", async () => {
    const { customer, alice, bookingId, orderId } = await openVisitFee();
    // Coming back to the site proves nothing.
    expect((await getOwnAttempt(alice, orderId))!.status).toBe("pending");
    expect(await deliver(signed({ orderId }))).toBe(200);

    expect(await attemptOf(orderId)).toMatchObject({ status: "successful", providerPaymentId: "320000000001", method: "VISA" });
    expect(await account(bookingId)).toMatchObject({
      status: "awaiting_completion",
      creditedLkr: VISIT_FEE,
      openAttemptId: null,
      online: { environment: "sandbox", paidLkr: VISIT_FEE },
    });
    expect(await ledger(bookingId)).toMatchObject([{ type: "online_payment", amountLkr: VISIT_FEE, reference: "320000000001" }]);
    expect((await getPaymentView(customer, bookingId))!.payable).toBeNull();
  });

  it("stores no card details", async () => {
    const { orderId, bookingId } = await openVisitFee();
    await deliver(signed({ orderId }));
    const stored = JSON.stringify([await attemptOf(orderId), await events(), await ledger(bookingId), await account(bookingId)]);
    expect(stored).not.toMatch(/1292|NIMAL PERERA|12\/29/);
  });

  it("takes the visit fee, then the balance, and marks the job paid", async () => {
    const job = await inspectedJob();
    await payOnline(job, VISIT_FEE);
    await decideQuotation(job.alice, { quotationId: job.quotationId, decision: "approve", reason: null });
    const { runBookingStep } = await import("@/features/bookings/server/repository");
    await runBookingStep(job.tom, job.bookingId, "start_work");
    await runBookingStep(job.tom, job.bookingId, "complete_work");
    expect(await account(job.bookingId)).toMatchObject({ status: "due", totalDueLkr: 27_500, creditedLkr: 1500 });
    await payOnline(job, REPAIRS);
    expect(await account(job.bookingId)).toMatchObject({ status: "paid", creditedLkr: 27_500 });
    expect(await ledger(job.bookingId)).toHaveLength(2);
  });

  it("records repeated and simultaneous deliveries once", async () => {
    const { orderId, bookingId } = await openVisitFee();
    const body = signed({ orderId });
    expect(await Promise.all([deliver(body), deliver(body), deliver(body)])).toEqual([200, 200, 200]);
    expect(await deliver(body)).toBe(200);
    expect((await account(bookingId)).creditedLkr).toBe(VISIT_FEE);
    expect(await ledger(bookingId)).toHaveLength(1);
    expect(await events()).toMatchObject([{ outcome: "applied", deliveries: 4 }]);
  });

  it("rejects forged and altered callbacks without recording anything", async () => {
    const { orderId, bookingId } = await openVisitFee();
    expect(await deliver(signed({ orderId }, "guessed-secret"))).toBe(400);
    const altered = signed({ orderId, statusCode: "-2" });
    altered.set("status_code", "2");
    expect(await deliver(altered)).toBe(400);
    expect(await deliver("")).toBe(400);
    expect(await deliver("x".repeat(20_000))).toBe(413);
    expect(await events()).toHaveLength(0);
    expect((await attemptOf(orderId)).status).toBe("pending");
    expect((await account(bookingId)).creditedLkr).toBe(0);
  });

  it.each([
    ["amount", { amount: "15.00" }],
    ["currency", { currency: "USD" }],
  ])("credits nothing when the signed %s doesn't match the order", async (_, change) => {
    const { orderId, bookingId } = await openVisitFee();
    expect(await deliver(signed({ orderId, ...change }))).toBe(200);
    expect(await attemptOf(orderId)).toMatchObject({ status: "pending", needsReview: true });
    expect((await account(bookingId)).creditedLkr).toBe(0);
    expect(await events()).toMatchObject([{ outcome: "mismatch" }]);
  });

  it("keeps a genuine message about an unknown order for review", async () => {
    expect(await deliver(signed({ orderId: "HCNOTOURS" }))).toBe(200);
    expect(await events()).toMatchObject([{ outcome: "unknown_order", orderId: "HCNOTOURS", bookingId: null }]);
  });

  it("answers 503 until credentials are set", async () => {
    const { orderId } = await openVisitFee();
    sandbox({ PAYMENTS_MODE: "off", PAYHERE_MERCHANT_SECRET: "" });
    expect(await deliver(signed({ orderId }))).toBe(503);
  });

  it("keeps a declined card unpaid, and still records a later success on the same order", async () => {
    const { alice, orderId, bookingId } = await openVisitFee();
    await deliver(signed({ orderId, statusCode: "-2", paymentId: "320000000001" }));
    expect((await attemptOf(orderId)).status).toBe("failed");
    expect((await account(bookingId)).creditedLkr).toBe(0);
    const retry = await startCheckout(alice, { bookingId, expectedAmountLkr: VISIT_FEE });
    expect(retry.orderId).not.toBe(orderId);

    await deliver(signed({ orderId, paymentId: "320000000002" }));
    expect((await attemptOf(orderId)).status).toBe("successful");
    expect((await account(bookingId)).creditedLkr).toBe(VISIT_FEE);
  });

  it("ignores a late 'cancelled' after a success", async () => {
    const { orderId } = await openVisitFee();
    await deliver(signed({ orderId }));
    await deliver(signed({ orderId, statusCode: "-1" }));
    expect((await attemptOf(orderId)).status).toBe("successful");
    expect((await events()).map((e) => e.outcome).sort()).toEqual(["applied", "ignored"]);
  });

  it("keeps a second charge on one order apart, for refunding", async () => {
    const { orderId, bookingId } = await openVisitFee();
    await deliver(signed({ orderId }));
    await deliver(signed({ orderId, paymentId: "320000000002" }));
    expect(await attemptOf(duplicateAttemptId(orderId, "320000000002"))).toMatchObject({
      status: "successful",
      needsReview: true,
      reviewReason: expect.stringMatching(/charged twice/),
    });
    expect((await attemptOf(orderId)).needsReview).toBe(false);
    expect((await account(bookingId)).online.paidLkr).toBe(2 * VISIT_FEE);
    expect(await ledger(bookingId)).toHaveLength(2);
  });

  it("flags a payment that arrives after the amount fell", async () => {
    const job = await completedJob();
    const total = VISIT_FEE + REPAIRS;
    const { orderId } = await startCheckout(job.alice, { bookingId: job.bookingId, expectedAmountLkr: total });
    await payOnlineWithoutCheckout(job.bookingId, total); // paid another way meanwhile
    await deliver(signed({ orderId, amount: `${total}.00` }));
    expect(await attemptOf(orderId)).toMatchObject({ status: "successful", needsReview: true });
    expect((await account(job.bookingId)).status).toBe("refund_due");
  });

  it("takes a reversed payment back off the account", async () => {
    const job = await completedJob();
    const total = VISIT_FEE + REPAIRS;
    const { orderId, paymentId } = await payOnline(job, total);
    expect((await account(job.bookingId)).status).toBe("paid");
    const chargeback = signed({ orderId, paymentId, amount: `${total}.00`, statusCode: "-3" });
    await deliver(chargeback);
    await deliver(chargeback);
    expect(await attemptOf(orderId)).toMatchObject({ status: "charged_back", needsReview: true });
    expect(await account(job.bookingId)).toMatchObject({ status: "due", creditedLkr: 0, online: { chargedBackLkr: total } });
    expect((await ledger(job.bookingId)).map((e) => e.effectLkr).sort((a, b) => a - b)).toEqual([-total, total]);
  });
});

/** Stands in for cash confirmed while a checkout is open. */
async function payOnlineWithoutCheckout(bookingId: string, amountLkr: number) {
  const { reportCash, respondToCash } = await import("@/features/payments/server/cash");
  const customerId = (await account(bookingId)).customerId as string;
  await reportCash("tom", { bookingId, amountLkr });
  await respondToCash({ uid: customerId, role: "customer" }, { bookingId, decision: "confirm", note: null });
}

describe("missed callbacks", () => {
  const withApi = { PAYHERE_APP_ID: "app", PAYHERE_APP_SECRET: "secret" };
  const found = (orderId: string, overrides = {}) =>
    Response.json({ status: 1, data: [{ payment_id: 320000000001, order_id: orderId, status: "RECEIVED", currency: "LKR", amount: 1500, ...overrides }] });

  it("finds the payment by asking PayHere, and counts it once if the callback follows", async () => {
    sandbox(withApi);
    const { alice, orderId, bookingId } = await openVisitFee();
    stubPayHere(() => found(orderId));
    await refreshOwnAttempt(alice, orderId);
    expect((await attemptOf(orderId)).status).toBe("successful");
    await deliver(signed({ orderId }));
    expect((await account(bookingId)).creditedLkr).toBe(VISIT_FEE);
    expect(await ledger(bookingId)).toHaveLength(1);
  });

  it("applies the same amount check to a lookup", async () => {
    sandbox(withApi);
    const { orderId, bookingId } = await openVisitFee();
    stubPayHere(() => found(orderId, { amount: 15 }));
    await reconcileAttempt(orderId);
    expect(await attemptOf(orderId)).toMatchObject({ status: "pending", needsReview: true });
    expect((await account(bookingId)).creditedLkr).toBe(0);
  });

  it("doesn't call PayHere on every refresh", async () => {
    sandbox(withApi);
    const { alice, orderId } = await openVisitFee();
    const calls = stubPayHere(() => Response.json({ status: -1, msg: "No payments found", data: null }));
    await refreshOwnAttempt(alice, orderId);
    await refreshOwnAttempt(alice, orderId);
    expect(calls).toHaveLength(1);
    expect((await attemptOf(orderId)).status).toBe("pending");
  });
});

describe("test mode", () => {
  it("simulates each result, marked as test money", async () => {
    sandbox({ PAYMENTS_MODE: "test" });
    const { alice, bookingId, orderId, checkout } = await openVisitFee();
    expect(checkout).toEqual({ url: `/customer/payments/${orderId}/test`, method: "GET", fields: {} });
    await simulatePayment(alice, orderId, "pending");
    expect(await attemptOf(orderId)).toMatchObject({ status: "pending", providerPending: true });
    await simulatePayment(alice, orderId, "successful");
    expect(await attemptOf(orderId)).toMatchObject({ status: "successful", environment: "test" });

    // With real payments on, that test money is worth nothing.
    sandbox({ PAYMENTS_MODE: "off" });
    const view = (await getPaymentView({ uid: alice, role: "customer" }, bookingId))!;
    expect(view).toMatchObject({ environment: "live", paidOnlineLkr: 0, payable: { amountLkr: VISIT_FEE } });
  });

  it("can't simulate a PayHere payment, or someone else's", async () => {
    const { alice, orderId } = await openVisitFee();
    await expect(simulatePayment(alice, orderId, "successful")).rejects.toThrow(/test mode/);
    sandbox({ PAYMENTS_MODE: "test" });
    await expect(simulatePayment(alice, orderId, "successful")).rejects.toThrow(/test mode/);
    await expect(simulatePayment("mallory", orderId, "successful")).rejects.toThrow(/could not be found/);
    expect((await attemptOf(orderId)).status).toBe("pending");
  });
});
