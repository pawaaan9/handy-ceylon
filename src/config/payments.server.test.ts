import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getProvider } from "@/features/payments/server/providers";

import { getPaymentConfig } from "./payments.server";

const names = [
  "PAYMENTS_MODE",
  "PAYHERE_MERCHANT_ID",
  "PAYHERE_MERCHANT_SECRET",
  "PAYHERE_APP_ID",
  "PAYHERE_APP_SECRET",
  "PAYMENTS_PUBLIC_URL",
  "PAYMENTS_MAX_ONLINE_LKR",
  "PLATFORM_COMMISSION_PERCENT",
  "PAYMENTS_LIVE_VERIFIED_MERCHANT_ID",
  "APP_PUBLIC_URL",
];
const set = (values: Record<string, string>) => Object.entries(values).forEach(([k, v]) => vi.stubEnv(k, v));

const live = {
  PAYMENTS_MODE: "live",
  PAYHERE_MERCHANT_ID: "211149",
  PAYHERE_MERCHANT_SECRET: "not-a-real-secret",
  PAYMENTS_PUBLIC_URL: "https://shop.example",
  PLATFORM_COMMISSION_PERCENT: "10",
  PAYMENTS_LIVE_VERIFIED_MERCHANT_ID: "211149",
};

beforeEach(() => names.forEach((name) => vi.stubEnv(name, "")));
afterEach(() => vi.unstubAllEnvs());

describe("payment configuration", () => {
  it("is off by default, and then only real money counts", () => {
    expect(getPaymentConfig()).toMatchObject({ mode: "off", enabled: false, environment: "live", problems: [], commissionBps: null });
    expect(getProvider()).toBeNull();
  });

  it("returns customers to the site they use, but never sends real ones to a developer's computer", () => {
    set({ ...live, PAYMENTS_MODE: "sandbox", APP_PUBLIC_URL: "http://localhost:3000" });
    expect(getPaymentConfig()).toMatchObject({ publicUrl: "https://shop.example", customerUrl: "http://localhost:3000" });
    set({ PAYMENTS_MODE: "live" });
    expect(getPaymentConfig().customerUrl).toBe("https://shop.example");
    set({ APP_PUBLIC_URL: "https://www.shop.example/" });
    expect(getPaymentConfig().customerUrl).toBe("https://www.shop.example");
    set({ APP_PUBLIC_URL: "" });
    expect(getPaymentConfig().customerUrl).toBe("https://shop.example");
  });

  it("treats an unknown mode as off and says so", () => {
    set({ ...live, PAYMENTS_MODE: "production" });
    expect(getPaymentConfig()).toMatchObject({ mode: "off", enabled: false });
    expect(getPaymentConfig().problems[0]).toMatch(/PAYMENTS_MODE/);
  });

  it("runs the simulator in development but never in a production build", () => {
    set({ PAYMENTS_MODE: "test" });
    expect(getProvider()?.id).toBe("test");
    vi.stubEnv("NODE_ENV", "production");
    expect(getPaymentConfig().enabled).toBe(false);
    expect(getProvider()).toBeNull();
  });

  it.each([
    ["the merchant secret", { PAYHERE_MERCHANT_SECRET: "" }],
    ["a public address", { PAYMENTS_PUBLIC_URL: "" }],
    ["an address PayHere can reach", { PAYMENTS_PUBLIC_URL: "https://localhost:3000" }],
    ["https", { PAYMENTS_PUBLIC_URL: "http://shop.example" }],
    ["the commission", { PLATFORM_COMMISSION_PERCENT: "" }],
    ["a valid commission", { PLATFORM_COMMISSION_PERCENT: "ten" }],
    ["sign-off", { PAYMENTS_LIVE_VERIFIED_MERCHANT_ID: "" }],
    ["sign-off for this merchant", { PAYMENTS_LIVE_VERIFIED_MERCHANT_ID: "999999" }],
  ])("keeps real payments locked without %s", (_, missing) => {
    set({ ...live, ...missing });
    expect(getPaymentConfig().enabled).toBe(false);
    expect(getProvider()).toBeNull();
  });

  it("opens live payments only when everything is in place", () => {
    set(live);
    expect(getPaymentConfig()).toMatchObject({ enabled: true, environment: "live", commissionBps: 1000, maxOnlineLkr: 50_000 });
    expect(getProvider()).toMatchObject({ id: "payhere", environment: "live", refund: null, lookup: null });
  });

  it("never puts a secret in its messages", () => {
    set({ ...live, PAYMENTS_LIVE_VERIFIED_MERCHANT_ID: "", PAYMENTS_PUBLIC_URL: "" });
    const { problems, warnings } = getPaymentConfig();
    expect([...problems, ...warnings].join(" ")).not.toContain("not-a-real-secret");
  });
});
