import "server-only";

import { randomBytes } from "node:crypto";

import { FieldValue } from "firebase-admin/firestore";

import { getPaymentConfig } from "@/config/payments.server";
import { requireParticipant } from "@/features/bookings/server/shared";
import { adminDb } from "@/lib/firebase/admin";
import { collections } from "@/lib/firestore/collections";
import type { BookingDoc, CustomerDoc, PaymentAttemptDoc, PaymentDoc } from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";
import { formatLkr } from "@/lib/format";

import { payableNow } from "../account";
import type { StartCheckoutInput } from "../schemas";
import { paymentPurposeLabels } from "../types";
import { checkCallback } from "./callback-check";
import { applyProviderEvent } from "./events";
import { getProvider } from "./providers";
import { formatPayHereAmount } from "./providers/payhere";
import type { CheckoutForm } from "./providers/types";
import { PAYMENT_NOT_FOUND, refs } from "./shared";

/** Going back to an unfinished checkout reuses its order for this long. */
export const CHECKOUT_REUSE_MS = 30 * 60 * 1000;
const LOOKUP_INTERVAL_MS = 15_000;

/** Unguessable, URL-safe and unique; PayHere doesn't check order ids for us. */
const newOrderId = () => `HC${randomBytes(12).toString("hex").toUpperCase()}`;

/**
 * Starts (or returns to) an online payment. The amount always comes from the
 * job's account; the browser's figure is only compared with it. Only one
 * checkout is open per job at a time.
 */
export async function startCheckout(
  customerUid: string,
  input: StartCheckoutInput,
): Promise<{ orderId: string; checkout: CheckoutForm }> {
  const config = getPaymentConfig();
  const provider = getProvider(config);
  if (!provider) throw new UserFacingError("Online payment isn't available right now.");

  // If the last checkout was actually paid, find out before offering another.
  const openId = (await refs.payment(input.bookingId).get()).get("openAttemptId") as string | null | undefined;
  if (openId) await reconcileAttempt(openId).catch((error) => console.error("[payments] lookup before checkout failed", error));

  // Never take money that couldn't be recorded afterwards.
  const callback = await checkCallback(config);
  if (callback?.state === "broken") {
    console.error("[payments] PayHere's confirmations can't be recorded:", callback.problem);
    if (!provider.lookup) {
      throw new UserFacingError(
        config.environment === "live"
          ? "Online payment isn't available right now. You can pay your technician in cash."
          : `Test payments can't be confirmed yet, so nothing was opened. ${callback.problem}`,
      );
    }
  }

  const newId = newOrderId();
  const order = await adminDb().runTransaction(async (tx) => {
    const [bookingSnap, paymentSnap, customerSnap] = await tx.getAll(
      refs.booking(input.bookingId),
      refs.payment(input.bookingId),
      adminDb().collection(collections.customers).doc(customerUid),
    );
    const booking = requireParticipant(bookingSnap.data() as BookingDoc | undefined, { uid: customerUid, role: "customer" });
    const payment = paymentSnap.data() as PaymentDoc | undefined;
    const customer = customerSnap.data() as CustomerDoc | undefined;
    if (!payment || !customer) throw new UserFacingError(PAYMENT_NOT_FOUND);
    if (payment.pendingCash) {
      throw new UserFacingError("Your technician reported a cash payment. Confirm or correct that first.");
    }
    const payable = payableNow(payment, booking.status, provider.environment);
    if (!payable) throw new UserFacingError("There's nothing to pay on this job right now.");
    if (payable.amountLkr !== input.expectedAmountLkr) {
      throw new UserFacingError(`The amount to pay is now ${formatLkr(payable.amountLkr)}. Check the breakdown and try again.`);
    }
    if (payable.amountLkr > config.maxOnlineLkr) {
      throw new UserFacingError(
        `Online payments are limited to ${formatLkr(config.maxOnlineLkr)} at a time. Pay your technician in cash, or contact Handy Ceylon.`,
      );
    }
    if (!customer.email) throw new UserFacingError("Add an email address to your account first. PayHere sends the receipt to it.");

    const open = payment.openAttemptId ? await tx.get(refs.attempt(payment.openAttemptId)) : null;
    const attempt = open?.data() as PaymentAttemptDoc | undefined;
    if (attempt?.status === "pending" && attempt.environment === provider.environment) {
      if (attempt.providerPending) {
        throw new UserFacingError("Your last payment is still being processed. Wait for it to finish before paying again.");
      }
      const reusable =
        attempt.amountLkr === payable.amountLkr &&
        attempt.purpose === payable.purpose &&
        Date.now() - attempt.createdAt.toMillis() < CHECKOUT_REUSE_MS;
      if (reusable) return { orderId: open!.id, payable, customer, booking };
    }

    const now = FieldValue.serverTimestamp();
    if (attempt?.status === "pending") {
      tx.update(open!.ref, { status: "cancelled", statusMessage: "Replaced by a newer checkout", completedAt: now, updatedAt: now });
    }
    tx.create(refs.attempt(newId), {
      bookingId: input.bookingId,
      requestId: booking.requestId,
      customerId: customerUid,
      technicianId: booking.technicianId,
      title: booking.summary.title,
      provider: provider.id,
      environment: provider.environment,
      purpose: payable.purpose,
      amountLkr: payable.amountLkr,
      currency: "LKR",
      status: "pending",
      providerPending: false,
      providerPaymentId: null,
      method: null,
      statusMessage: null,
      refundedLkr: 0,
      refundReservedLkr: 0,
      needsReview: false,
      reviewReason: null,
      reviewNote: null,
      reviewedBy: null,
      lastLookupAt: null,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    } satisfies Record<keyof PaymentAttemptDoc, unknown>);
    tx.update(paymentSnap.ref, { openAttemptId: newId, updatedAt: now });
    return { orderId: newId, payable, customer, booking };
  });

  const [firstName, ...rest] = order.customer.displayName.trim().split(/\s+/);
  const area = `${order.booking.summary.city}, ${order.booking.summary.district}`;
  return {
    orderId: order.orderId,
    checkout: provider.createCheckout({
      orderId: order.orderId,
      amountLkr: order.payable.amountLkr,
      description: `Handy Ceylon ${paymentPurposeLabels[order.payable.purpose].toLowerCase()}`,
      customer: {
        firstName: firstName || "Customer",
        lastName: rest.join(" ") || firstName || "Customer",
        email: order.customer.email!,
        phone: order.customer.phoneNumber,
        address: area, // PayHere needs an address; the area is enough
        city: order.booking.summary.city,
      },
    }),
  };
}

/**
 * Asks the provider what happened to a payment, for callbacks that never
 * arrived. Results go through the same checks as a callback. Returns false
 * when no lookup was possible.
 */
export async function reconcileAttempt(orderId: string): Promise<boolean> {
  const provider = getProvider();
  const attemptRef = refs.attempt(orderId);
  const attempt = (await attemptRef.get()).data() as PaymentAttemptDoc | undefined;
  if (!attempt) throw new UserFacingError(PAYMENT_NOT_FOUND);
  if (!provider?.lookup || provider.id !== attempt.provider || provider.environment !== attempt.environment) return false;
  if (attempt.lastLookupAt && Date.now() - attempt.lastLookupAt.toMillis() < LOOKUP_INTERVAL_MS) return true;
  await attemptRef.update({ lastLookupAt: FieldValue.serverTimestamp() });

  const found = await provider.lookup(orderId);
  for (const payment of found) {
    await applyProviderEvent(payment, { provider: attempt.provider, source: "lookup", environment: provider.environment });
  }
  if (found.some((p) => p.refundSeen)) {
    await adminDb().runTransaction(async (tx) => {
      const current = (await tx.get(attemptRef)).data() as PaymentAttemptDoc;
      if (current.refundedLkr > 0 || current.refundReservedLkr > 0 || current.needsReview) return;
      tx.update(attemptRef, {
        needsReview: true,
        reviewReason: "PayHere shows a refund that isn't recorded here. Check it in PayHere's dashboard.",
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
  }
  return true;
}

/** The customer asking "has my payment arrived?" from the return page. */
export async function refreshOwnAttempt(customerUid: string, orderId: string): Promise<void> {
  const snap = await refs.attempt(orderId).get();
  if (!snap.exists || snap.get("customerId") !== customerUid) throw new UserFacingError(PAYMENT_NOT_FOUND);
  if (snap.get("status") === "pending") await reconcileAttempt(orderId);
}

const simulatedCodes = { successful: "2", pending: "0", cancelled: "-1", failed: "-2" } as const;

/** Test mode only: plays the provider's part. Refused in every other mode. */
export async function simulatePayment(customerUid: string, orderId: string, outcome: keyof typeof simulatedCodes): Promise<void> {
  const provider = getProvider();
  const attempt = (await refs.attempt(orderId).get()).data() as PaymentAttemptDoc | undefined;
  if (!attempt || attempt.customerId !== customerUid) throw new UserFacingError(PAYMENT_NOT_FOUND);
  if (provider?.id !== "test" || attempt.provider !== "test" || attempt.environment !== "test") {
    throw new UserFacingError("Payments can only be simulated in test mode.");
  }
  await applyProviderEvent(
    {
      orderId,
      paymentId: `TEST${orderId.slice(2)}`,
      amount: formatPayHereAmount(attempt.amountLkr),
      currency: "LKR",
      statusCode: simulatedCodes[outcome],
      status: outcome,
      method: "TEST",
      message: "Simulated",
    },
    { provider: "test", source: "simulator", environment: "test" },
  );
}
