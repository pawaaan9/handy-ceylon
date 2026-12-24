import "server-only";

import { randomUUID } from "node:crypto";

import { getPaymentConfig, type PaymentConfig } from "@/config/payments.server";

import { createPayHereProvider } from "./payhere";
import type { PaymentProvider } from "./types";

/**
 * Built-in simulator for development: opens a clearly labelled page inside
 * the app. It can't run in a production build (see config/payments.server.ts)
 * and everything it records is marked "test".
 */
const testProvider: PaymentProvider = {
  id: "test",
  environment: "test",
  createCheckout: (order) => ({ url: `/customer/payments/${order.orderId}/test`, method: "GET", fields: {} }),
  lookup: null,
  refund: async () => ({ outcome: "completed", reference: `TEST-${randomUUID().slice(0, 8)}` }),
};

/** The configured provider, or null while online payments can't be taken. */
export function getProvider(config: PaymentConfig = getPaymentConfig()): PaymentProvider | null {
  if (!config.enabled) return null;
  if (config.mode === "test") return testProvider;
  if ((config.mode === "sandbox" || config.mode === "live") && config.payhere && config.publicUrl) {
    return createPayHereProvider(config.mode, config.payhere, config.publicUrl, config.customerUrl ?? undefined);
  }
  return null;
}
