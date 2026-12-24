import { createHash } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import { checkoutHash, connectionCheck, createPayHereProvider, notificationSignature, parseNotification } from "./payhere";

const credentials = { merchantId: "1211149", merchantSecret: "test-merchant-secret", api: null };
const md5 = (v: string) => createHash("md5").update(v).digest("hex").toUpperCase();

function callback(overrides: Record<string, string> = {}, secret = credentials.merchantSecret) {
  const fields: Record<string, string> = {
    merchant_id: "1211149",
    order_id: "HC01",
    payment_id: "320025023469",
    payhere_amount: "1500.00",
    payhere_currency: "LKR",
    status_code: "2",
    method: "VISA",
    status_message: "Successfully completed",
    card_holder_name: "N PERERA",
    card_no: "************1292",
    card_expiry: "12/29",
    ...overrides,
  };
  // Written out from PayHere's documentation rather than calling our own signer.
  fields.md5sig = md5(
    fields.merchant_id + fields.order_id + fields.payhere_amount + fields.payhere_currency + fields.status_code + md5(secret),
  );
  return new URLSearchParams(fields);
}

describe("checkout", () => {
  const order = {
    orderId: "HC01",
    amountLkr: 1500,
    description: "Handy Ceylon visit fee",
    customer: { firstName: "Nimal 😀", lastName: "<b>Perera</b>", email: "n@example.com", phone: "+94771234567", address: "Kandy, Kandy", city: "Kandy" },
  };

  it("signs the order the way PayHere documents", () => {
    const { url, method, fields } = createPayHereProvider("sandbox", credentials, "https://shop.example").createCheckout(order);
    expect([url, method]).toEqual(["https://sandbox.payhere.lk/pay/checkout", "POST"]);
    expect(fields.hash).toBe(md5(`1211149HC011500.00LKR${md5("test-merchant-secret")}`));
    expect(fields).toMatchObject({
      amount: "1500.00",
      currency: "LKR",
      notify_url: "https://shop.example/api/payments/payhere/notify",
      return_url: "https://shop.example/customer/payments/HC01",
    });
  });

  it("brings customers back to the site they use, while confirmations go to the public one", () => {
    const { fields } = createPayHereProvider("sandbox", credentials, "https://shop.example", "http://localhost:3000").createCheckout(order);
    expect(fields).toMatchObject({
      notify_url: "https://shop.example/api/payments/payhere/notify",
      return_url: "http://localhost:3000/customer/payments/HC01",
      cancel_url: "http://localhost:3000/customer/payments/HC01?left=1",
    });
  });

  it("never sends the merchant secret, and strips what PayHere rejects", () => {
    const { fields } = createPayHereProvider("live", credentials, "https://shop.example").createCheckout(order);
    expect(JSON.stringify(fields)).not.toContain("test-merchant-secret");
    expect(JSON.stringify(fields)).not.toContain(md5("test-merchant-secret"));
    expect(fields.first_name).toBe("Nimal");
    expect(fields.last_name).not.toMatch(/[<>]/);
  });

  it("changes the hash with the amount", () => {
    expect(checkoutHash(credentials, "HC01", "1500.00", "LKR")).not.toBe(checkoutHash(credentials, "HC01", "15.00", "LKR"));
  });
});

describe("parseNotification", () => {
  it("accepts a genuine callback and drops the card fields", () => {
    const parsed = parseNotification(callback(), credentials);
    expect(parsed).toEqual({
      ok: true,
      event: {
        orderId: "HC01",
        paymentId: "320025023469",
        amount: "1500.00",
        currency: "LKR",
        statusCode: "2",
        status: "successful",
        method: "VISA",
        message: "Successfully completed",
      },
    });
    expect(JSON.stringify(parsed)).not.toMatch(/1292|N PERERA|12\/29/);
  });

  it.each([
    ["2", "successful"],
    ["0", "pending"],
    ["-1", "cancelled"],
    ["-2", "failed"],
    ["-3", "charged_back"],
  ])("reads status code %s as %s", (code, status) => {
    expect(parseNotification(callback({ status_code: code }), credentials)).toMatchObject({ ok: true, event: { status } });
  });

  it.each(["order_id", "payhere_amount", "payhere_currency", "status_code"])("rejects a callback whose %s was changed", (field) => {
    const form = callback({ status_code: "-2" });
    form.set(field, field === "status_code" ? "2" : field === "payhere_amount" ? "1.00" : "XX");
    expect(parseNotification(form, credentials)).toEqual({ ok: false, reason: "bad signature" });
  });

  it("rejects forged, unsigned and ambiguous callbacks", () => {
    expect(parseNotification(callback({}, "guessed-secret"), credentials)).toEqual({ ok: false, reason: "bad signature" });
    const unsigned = callback();
    unsigned.delete("md5sig");
    expect(parseNotification(unsigned, credentials)).toEqual({ ok: false, reason: "missing fields" });
    const twice = callback();
    twice.append("payhere_amount", "1.00");
    expect(parseNotification(twice, credentials)).toEqual({ ok: false, reason: "missing fields" });
    expect(parseNotification(callback({ merchant_id: "9" }), credentials)).toEqual({ ok: false, reason: "wrong merchant" });
    expect(parseNotification(callback({ status_code: "7" }), credentials)).toEqual({ ok: false, reason: "unknown status" });
  });

  it("recognises this app's own check, only when it's signed with the same secret", () => {
    expect(parseNotification(connectionCheck(credentials), credentials)).toMatchObject({ ok: false, isCheck: true });
    expect(parseNotification(connectionCheck({ ...credentials, merchantSecret: "other" }), credentials)).toEqual({ ok: false, reason: "bad signature" });
    expect(connectionCheck(credentials).toString()).not.toContain("test-merchant-secret");
  });

  it("accepts a lower-case signature", () => {
    const form = callback();
    form.set("md5sig", form.get("md5sig")!.toLowerCase());
    expect(parseNotification(form, credentials).ok).toBe(true);
  });

  it("agrees with the exported signer", () => {
    expect(notificationSignature(credentials, { orderId: "HC01", amount: "1500.00", currency: "LKR", statusCode: "2" })).toBe(
      callback().get("md5sig"),
    );
  });
});

describe("status lookup", () => {
  afterEach(() => vi.unstubAllGlobals());
  const lookup = async (status: string) => {
    vi.stubGlobal("fetch", async (url: string) =>
      Response.json(
        url.endsWith("/oauth/token")
          ? { access_token: "t", expires_in: 599 }
          : { status: 1, data: [{ payment_id: 320, order_id: "HC01", status, currency: "LKR", amount: 1500, payment_method: { method: "VISA" } }] },
      ),
    );
    const provider = createPayHereProvider("sandbox", { ...credentials, api: { appId: "lookup", appSecret: "s" } }, "https://shop.example");
    return provider.lookup!("HC01");
  };

  it("counts what PayHere documents as received, and reports anything else instead of guessing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await lookup("RECEIVED")).toMatchObject([{ paymentId: "320", amount: "1500.00", status: "successful", refundSeen: false }]);
    expect(await lookup("CHARGEBACKED")).toMatchObject([{ status: "charged_back" }]);
    expect(warn).not.toHaveBeenCalled();
    expect(await lookup("SOMETHING NEW")).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("doesn't know"), "SOMETHING NEW");
    warn.mockRestore();
  });
});

describe("refund API", () => {
  afterEach(() => vi.unstubAllGlobals());
  let app = 0;
  /** Fresh credentials each time, so no test reuses another's cached token. */
  const refund = (answer: () => Promise<Response>, token: () => Promise<Response> = async () => Response.json({ access_token: "t", expires_in: 599 })) => {
    const fetchMock = vi.fn((url: string) => (url.endsWith("/oauth/token") ? token() : answer()));
    vi.stubGlobal("fetch", fetchMock);
    const provider = createPayHereProvider("sandbox", { ...credentials, api: { appId: `app${++app}`, appSecret: "s" } }, "https://shop.example");
    return provider.refund!({ paymentId: "320", amountLkr: 500, reason: "Poor work" });
  };

  it("counts only an explicit success as refunded", async () => {
    expect(await refund(async () => Response.json({ status: 1, msg: "ok", data: 77 }))).toEqual({ outcome: "completed", reference: "77" });
    expect(await refund(async () => Response.json({ status: -1, msg: "Not refundable" }))).toEqual({ outcome: "failed", message: "Not refundable" });
  });

  it("treats a timeout or a garbled answer as unknown, never as failed", async () => {
    expect((await refund(async () => Promise.reject(new Error("timeout")))).outcome).toBe("unknown");
    expect((await refund(async () => new Response("<html>", { status: 502 }))).outcome).toBe("unknown");
  });

  it("fails cleanly when it couldn't sign in, because nothing was sent", async () => {
    expect((await refund(async () => Response.json({}), async () => new Response("", { status: 401 }))).outcome).toBe("failed");
  });
});
