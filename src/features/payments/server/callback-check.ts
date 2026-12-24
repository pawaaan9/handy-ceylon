import "server-only";

import { getPaymentConfig, type PaymentConfig } from "@/config/payments.server";

import { CALLBACK_PATH, CALLBACK_READY, connectionCheck } from "./providers/payhere";

const TIMEOUT_MS = 8_000;
const READY_FOR_MS = 5 * 60 * 1000;

export type CallbackCheck = {
  /** `unknown`: this server couldn't reach the address, which doesn't mean PayHere can't. */
  state: "ready" | "broken" | "unknown";
  site: string;
  /** What to fix, for administrators and test payments. Names no secrets. */
  problem: string | null;
};

let ready: { key: string; until: number } | null = null;

/**
 * Asks the address PayHere sends confirmations to whether it could record one.
 * That may be another copy of this app: a developer's computer can take a
 * payment, but only the public site can hear about it. Null when PayHere isn't in use.
 */
export async function checkCallback(config: PaymentConfig = getPaymentConfig()): Promise<CallbackCheck | null> {
  if (!config.enabled || !config.payhere || !config.publicUrl || config.mode === "test") return null;
  const site = new URL(config.publicUrl).host;
  const body = connectionCheck(config.payhere);
  const key = `${config.publicUrl} ${body}`;
  if (ready?.key === key && ready.until > Date.now()) return { state: "ready", site, problem: null };

  let status: number;
  let answer: string;
  try {
    const response = await fetch(`${config.publicUrl}${CALLBACK_PATH}`, {
      method: "POST",
      body,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    answer = (await response.text()).trim();
  } catch {
    return { state: "unknown", site, problem: `${site} didn't answer, so it isn't known whether PayHere's confirmations arrive.` };
  }
  if (status === 200 && answer === CALLBACK_READY) {
    ready = { key, until: Date.now() + READY_FOR_MS };
    return { state: "ready", site, problem: null };
  }
  const problem =
    status === 503
      ? `${site} isn't set up for payments. Add the PayHere settings there and deploy it again.`
      : status === 400
        ? `${site} refused a test message. Its PayHere merchant ID or secret is different from the one here, or it runs an older version of the app.`
        : `${site} answered with HTTP ${status}. PayHere needs to reach it without a login or password page.`;
  return { state: "broken", site, problem };
}
