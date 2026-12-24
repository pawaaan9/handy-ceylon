import "server-only";

import type { PaymentEnvironment } from "@/features/payments/types";

/**
 * Payment configuration, read from server-only variables on every call.
 * Real-money mode is locked: it stays disabled, and says why, until every
 * item in `problems` is resolved. Problems name variables, never values.
 */
export type PaymentMode = "off" | "test" | "sandbox" | "live";

export type PayHereCredentials = {
  merchantId: string;
  merchantSecret: string;
  /** Needed for refunds and status lookups (PayHere → Settings → API Keys). */
  api: { appId: string; appSecret: string } | null;
};

export type PaymentConfig = {
  mode: PaymentMode;
  /** Which money counts. With payments off only real money does. */
  environment: PaymentEnvironment;
  /** New online payments may start. */
  enabled: boolean;
  problems: string[];
  warnings: string[];
  payhere: PayHereCredentials | null;
  /** Where PayHere sends confirmations. */
  publicUrl: string | null;
  /** Where customers return after paying: the site they use, which on a developer's computer isn't the public one. */
  customerUrl: string | null;
  /** Largest single online payment; match the merchant account's plan. */
  maxOnlineLkr: number;
  /** Platform commission in basis points; null until the business sets it. */
  commissionBps: number | null;
};

const read = (name: string) => process.env[name]?.trim() || null;

/** PayHere's free plan allows up to LKR 50,000 per payment. */
const DEFAULT_MAX_ONLINE_LKR = 50_000;

function parsePublicUrl(value: string | null): URL | null {
  if (!value) return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

const isLocal = (host: string) => host === "localhost" || host.endsWith(".local") || /^(127\.|10\.|192\.168\.|\[?::1)/.test(host);

export function getPaymentConfig(): PaymentConfig {
  const problems: string[] = [];
  const warnings: string[] = [];

  const rawMode = read("PAYMENTS_MODE") ?? "off";
  const known = (["off", "test", "sandbox", "live"] as const).find((m) => m === rawMode);
  if (!known) problems.push("PAYMENTS_MODE must be off, test, sandbox or live.");
  const mode: PaymentMode = known ?? "off";

  const merchantId = read("PAYHERE_MERCHANT_ID");
  const merchantSecret = read("PAYHERE_MERCHANT_SECRET");
  const appId = read("PAYHERE_APP_ID");
  const appSecret = read("PAYHERE_APP_SECRET");
  const payhere =
    merchantId && merchantSecret
      ? { merchantId, merchantSecret, api: appId && appSecret ? { appId, appSecret } : null }
      : null;

  const url = parsePublicUrl(read("PAYMENTS_PUBLIC_URL"));
  const site = parsePublicUrl(read("APP_PUBLIC_URL"));
  const siteFits = site && (mode !== "live" || (site.protocol === "https:" && !isLocal(site.hostname)));
  const commission = read("PLATFORM_COMMISSION_PERCENT");
  let commissionBps: number | null = null;
  if (commission !== null) {
    if (/^\d{1,2}(\.\d{1,2})?$/.test(commission)) commissionBps = Math.round(Number(commission) * 100);
    else problems.push("PLATFORM_COMMISSION_PERCENT must be a percentage from 0 to 99.99.");
  }
  const rawMax = read("PAYMENTS_MAX_ONLINE_LKR");
  let maxOnlineLkr = DEFAULT_MAX_ONLINE_LKR;
  if (rawMax !== null) {
    if (/^[1-9]\d{0,7}$/.test(rawMax)) maxOnlineLkr = Number(rawMax);
    else problems.push("PAYMENTS_MAX_ONLINE_LKR must be a whole number of rupees.");
  }

  if (mode === "test" && process.env.NODE_ENV === "production") {
    problems.push("Test mode simulates payments, so it can't run in a production build. Use sandbox instead.");
  }
  if (mode === "sandbox" || mode === "live") {
    if (!payhere) problems.push("Set PAYHERE_MERCHANT_ID and PAYHERE_MERCHANT_SECRET.");
    if (!url) problems.push("Set PAYMENTS_PUBLIC_URL to this site's public address.");
    else if (isLocal(url.hostname)) problems.push("PAYMENTS_PUBLIC_URL must be publicly reachable: PayHere can't call localhost.");
    else if (url.protocol !== "https:") problems.push("PAYMENTS_PUBLIC_URL must use https.");
    if (payhere && !payhere.api) {
      warnings.push(
        "PAYHERE_APP_ID and PAYHERE_APP_SECRET aren't set: missed confirmations can't be looked up, and refunds must be made in PayHere's dashboard.",
      );
    }
  }
  if (mode === "live") {
    if (commissionBps === null) problems.push("Set PLATFORM_COMMISSION_PERCENT (0 if there is no commission).");
    if (!merchantId || read("PAYMENTS_LIVE_VERIFIED_MERCHANT_ID") !== merchantId) {
      problems.push(
        "Real payments are locked. Finish the go-live checklist in the README, then set PAYMENTS_LIVE_VERIFIED_MERCHANT_ID to the live merchant ID.",
      );
    }
  } else if (mode !== "off" && commissionBps === null) {
    warnings.push("PLATFORM_COMMISSION_PERCENT isn't set, so technician shares can't be calculated yet.");
  }

  return {
    mode,
    environment: mode === "off" ? "live" : mode,
    enabled: mode !== "off" && problems.length === 0,
    problems,
    warnings,
    payhere,
    publicUrl: url ? url.origin : null,
    customerUrl: (siteFits ? site : url)?.origin ?? null,
    maxOnlineLkr,
    commissionBps,
  };
}

export const paymentEnvironment = (): PaymentEnvironment => getPaymentConfig().environment;
