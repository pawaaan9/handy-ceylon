import type { AttemptStatus, PaymentEnvironment } from "../../types";

/** What the browser submits to open the provider's hosted page. Built and signed on the server. */
export type CheckoutForm = { url: string; method: "GET" | "POST"; fields: Record<string, string> };

export type CheckoutOrder = {
  orderId: string;
  amountLkr: number;
  description: string;
  customer: { firstName: string; lastName: string; email: string; phone: string; address: string; city: string };
};

/** A verified statement from the provider about one payment. Never contains card details. */
export type ProviderEvent = {
  orderId: string;
  paymentId: string | null;
  /** Exactly as the provider sent it, e.g. "1500.00"; compared with our own amount. */
  amount: string;
  currency: string;
  statusCode: string;
  status: Extract<AttemptStatus, "pending" | "successful" | "failed" | "cancelled" | "charged_back">;
  method: string | null;
  message: string | null;
};

export type LookupPayment = ProviderEvent & {
  /** The provider shows a refund on this payment. */
  refundSeen: boolean;
};

export type RefundResult =
  | { outcome: "completed"; reference: string }
  /** Definitely not refunded. */
  | { outcome: "failed"; message: string }
  /** No clear answer (timeout, unreadable reply): the refund may have happened. */
  | { outcome: "unknown"; message: string };

/** Everything the app needs from a payment provider. */
export interface PaymentProvider {
  id: "payhere" | "test";
  environment: PaymentEnvironment;
  createCheckout(order: CheckoutOrder): CheckoutForm;
  /** null when the provider's API credentials aren't configured. */
  lookup: ((orderId: string) => Promise<LookupPayment[]>) | null;
  refund: ((input: { paymentId: string; amountLkr: number; reason: string }) => Promise<RefundResult>) | null;
}
