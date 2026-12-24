import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

import type { PayHereCredentials } from "@/config/payments.server";

import type { CheckoutOrder, LookupPayment, PaymentProvider, ProviderEvent, RefundResult } from "./types";

/**
 * PayHere hosted checkout. Cards are entered on PayHere's page, never here.
 * Docs: https://support.payhere.lk/api-&-mobile-sdk/checkout-api,
 * …/refund-api and …/retrieval-api (read December 2026).
 *
 * PayHere signs with MD5 and the merchant secret; that is their protocol, so
 * the amount, currency and order are also checked against our own record.
 */
const BASE_URL = { sandbox: "https://sandbox.payhere.lk", live: "https://www.payhere.lk" } as const;
const TIMEOUT_MS = 10_000;

/** Where PayHere sends its confirmations, on the public site. */
export const CALLBACK_PATH = "/api/payments/payhere/notify";
/** What that address answers when it could record a payment. */
export const CALLBACK_READY = "Ready";
const CHECK = "check";

const md5 = (value: string) => createHash("md5").update(value, "utf8").digest("hex").toUpperCase();

/** 1500 → "1500.00", the exact form PayHere hashes. */
export const formatPayHereAmount = (lkr: number) => `${lkr}.00`;

export function checkoutHash(c: Pick<PayHereCredentials, "merchantId" | "merchantSecret">, orderId: string, amount: string, currency: string) {
  return md5(c.merchantId + orderId + amount + currency + md5(c.merchantSecret));
}

export function notificationSignature(
  c: Pick<PayHereCredentials, "merchantId" | "merchantSecret">,
  n: { orderId: string; amount: string; currency: string; statusCode: string },
) {
  return md5(c.merchantId + n.orderId + n.amount + n.currency + n.statusCode + md5(c.merchantSecret));
}

/** A signed message that is about no payment: it only proves the other side has the same credentials. */
export function connectionCheck(c: Pick<PayHereCredentials, "merchantId" | "merchantSecret">): URLSearchParams {
  const check = { orderId: CHECK, amount: "0.00", currency: "LKR", statusCode: CHECK };
  return new URLSearchParams({
    merchant_id: c.merchantId,
    order_id: check.orderId,
    payhere_amount: check.amount,
    payhere_currency: check.currency,
    status_code: check.statusCode,
    md5sig: notificationSignature(c, check),
  });
}

function sameSignature(a: string, b: string) {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

const statusByCode: Record<string, ProviderEvent["status"]> = {
  "2": "successful",
  "0": "pending",
  "-1": "cancelled",
  "-2": "failed",
  "-3": "charged_back",
};

export type ParsedNotification = { ok: true; event: ProviderEvent } | { ok: false; reason: string; isCheck?: true };

/**
 * Verifies a notify_url callback. Card fields (card_no, card_holder_name,
 * card_expiry) are dropped here, so they are never logged or stored.
 */
export function parseNotification(
  form: URLSearchParams,
  credentials: Pick<PayHereCredentials, "merchantId" | "merchantSecret">,
): ParsedNotification {
  // A repeated field is ambiguous about which value was signed.
  const value = (name: string) => (form.getAll(name).length === 1 ? form.get(name)! : "");
  const orderId = value("order_id");
  const amount = value("payhere_amount");
  const currency = value("payhere_currency");
  const statusCode = value("status_code");
  const signature = value("md5sig");
  if (!orderId || !amount || !currency || !statusCode || !signature) return { ok: false, reason: "missing fields" };
  if (value("merchant_id") !== credentials.merchantId) return { ok: false, reason: "wrong merchant" };
  const expected = notificationSignature(credentials, { orderId, amount, currency, statusCode });
  if (!sameSignature(expected, signature.toUpperCase())) return { ok: false, reason: "bad signature" };
  if (statusCode === CHECK) return { ok: false, reason: "connection check", isCheck: true };
  const status = statusByCode[statusCode];
  if (!status) return { ok: false, reason: "unknown status" };
  return {
    ok: true,
    event: {
      orderId,
      paymentId: value("payment_id") || null,
      amount,
      currency,
      statusCode,
      status,
      method: value("method").slice(0, 40) || null,
      message: value("status_message").slice(0, 200) || null,
    },
  };
}

/** PayHere rejects emoji and markup in these fields. */
const clean = (value: string, max = 100) =>
  value
    .normalize("NFKC")
    .replace(/[<>"'`\\]/g, "")
    .replace(/[\p{Extended_Pictographic}\p{C}]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

type LookupReply = {
  status?: number;
  data?: { payment_id?: number | string; order_id?: string; status?: string; currency?: string; amount?: number | string; payment_method?: { method?: string } }[] | null;
};

let cachedToken: { key: string; value: string; expiresAt: number } | null = null;

export function createPayHereProvider(
  environment: "sandbox" | "live",
  credentials: PayHereCredentials,
  publicUrl: string,
  /** The site the customer is using, when that isn't the public one. */
  customerUrl: string = publicUrl,
): PaymentProvider {
  const base = BASE_URL[environment];
  const api = credentials.api;

  async function accessToken(): Promise<string> {
    const key = `${environment}:${api!.appId}`;
    if (cachedToken && cachedToken.key === key && cachedToken.expiresAt > Date.now()) return cachedToken.value;
    const res = await fetch(`${base}/merchant/v1/oauth/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${api!.appId}:${api!.appSecret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null;
    if (!res.ok || !body?.access_token) throw new Error(`PayHere refused the API credentials (HTTP ${res.status}).`);
    cachedToken = { key, value: body.access_token, expiresAt: Date.now() + Math.max(0, (body.expires_in ?? 0) - 60) * 1000 };
    return body.access_token;
  }

  async function lookup(orderId: string): Promise<LookupPayment[]> {
    const res = await fetch(`${base}/merchant/v1/payment/search?order_id=${encodeURIComponent(orderId)}`, {
      headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => null)) as LookupReply | null;
    // -1 means PayHere has no payment for this order.
    if (body?.status === -1 && res.ok) return [];
    if (!res.ok || !body || typeof body.status !== "number" || body.status === -2) {
      throw new Error(`PayHere status lookup failed (HTTP ${res.status}).`);
    }
    return (body.data ?? []).flatMap((p) => {
      if (p.order_id !== orderId || p.payment_id === undefined) return [];
      const refundSeen = /^REFUND/.test(p.status ?? "");
      const charged = p.status === "CHARGEBACKED";
      if (p.status !== "RECEIVED" && !refundSeen && !charged) {
        // Not in PayHere's documentation, so it can't be counted as paid.
        console.warn("[payments] PayHere's lookup gave a status this app doesn't know:", p.status);
        return [];
      }
      const amount = Number(p.amount);
      return [
        {
          orderId,
          paymentId: String(p.payment_id),
          amount: Number.isFinite(amount) ? amount.toFixed(2) : "",
          currency: p.currency ?? "",
          // The same codes the callback uses, so both report one event.
          statusCode: charged ? "-3" : "2",
          status: charged ? ("charged_back" as const) : ("successful" as const),
          method: p.payment_method?.method ?? null,
          message: "Found by status lookup",
          refundSeen,
        },
      ];
    });
  }

  async function refund(input: { paymentId: string; amountLkr: number; reason: string }): Promise<RefundResult> {
    let token: string;
    try {
      token = await accessToken();
    } catch (error) {
      // Nothing was sent yet, so nothing can have been refunded.
      return { outcome: "failed", message: error instanceof Error ? error.message : "PayHere couldn't be reached." };
    }
    try {
      const res = await fetch(`${base}/merchant/v1/payment/refund`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          payment_id: input.paymentId,
          description: clean(input.reason, 200),
          amount: formatPayHereAmount(input.amountLkr),
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS * 2),
      });
      const body = (await res.json().catch(() => null)) as { status?: number; msg?: string; data?: unknown; error?: string } | null;
      if (res.ok && body?.status === 1) return { outcome: "completed", reference: String(body.data ?? "accepted") };
      if (body?.error === "invalid_token") {
        cachedToken = null;
        return { outcome: "failed", message: "PayHere's access token expired. Try again." };
      }
      if (body && (body.status === -1 || body.status === -2)) {
        return { outcome: "failed", message: String(body.msg ?? "PayHere refused the refund.").slice(0, 200) };
      }
      return { outcome: "unknown", message: `PayHere gave an unclear answer (HTTP ${res.status}).` };
    } catch {
      return { outcome: "unknown", message: "PayHere didn't answer in time." };
    }
  }

  return {
    id: "payhere",
    environment,
    createCheckout(order: CheckoutOrder) {
      const amount = formatPayHereAmount(order.amountLkr);
      const returnUrl = `${customerUrl}/customer/payments/${order.orderId}`;
      return {
        url: `${base}/pay/checkout`,
        method: "POST",
        fields: {
          merchant_id: credentials.merchantId,
          return_url: returnUrl,
          cancel_url: `${returnUrl}?left=1`,
          notify_url: `${publicUrl}${CALLBACK_PATH}`,
          order_id: order.orderId,
          items: clean(order.description),
          currency: "LKR",
          amount,
          first_name: clean(order.customer.firstName, 50),
          last_name: clean(order.customer.lastName, 50),
          email: order.customer.email,
          phone: order.customer.phone,
          address: clean(order.customer.address),
          city: clean(order.customer.city, 50),
          country: "Sri Lanka",
          hash: checkoutHash(credentials, order.orderId, amount, "LKR"),
        },
      };
    },
    lookup: api ? lookup : null,
    refund: api ? refund : null,
  };
}
