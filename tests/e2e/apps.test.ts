import { describe, expect, it } from "vitest";

import { idTokenFor } from "../integration/sessions";
import { baseUrl } from "./browser";
import { newCustomer } from "./people";

/** The phone apps' connection in the real build. What each action and screen allows is tested in tests/integration/apps.test.ts. */
async function ask(path: string, token: string | null, init: RequestInit = {}) {
  const response = await fetch(new URL(`/api/apps/v1/${path}`, baseUrl), { ...init, headers: { ...init.headers, ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  return { status: response.status, headers: response.headers, ...((await response.json()) as { ok: boolean; code?: string; error?: string; data?: unknown }) };
}
const act = (name: string, token: string | null, values: unknown, headers: Record<string, string> = {}) =>
  ask(`actions/${name}`, token, { method: "POST", body: JSON.stringify(values), headers });

describe("the phone apps", () => {
  it("signs in with a token, never with a browser's cookie", async () => {
    const customer = await newCustomer("Ruwan Jayasuriya");
    const token = await idTokenFor(customer.email);
    expect(await act("startSession", token, {}, { "accept-language": "ta" })).toMatchObject({ status: 200, data: { user: { uid: customer.uid, role: "customer" } } });
    expect(await ask("screens/customer/home", token)).toMatchObject({ status: 200, data: { requests: [], jobs: [] } });

    const withCookie = await customer.request("/api/apps/v1/screens/customer/home");
    expect(withCookie.status).toBe(401);
    expect(await ask("screens/customer/home", null, { headers: { "accept-language": "si" } })).toMatchObject({ status: 401, code: "signed_out", error: expect.stringMatching(/[\u0d80-\u0dff]/) });
    expect(await ask("screens/technician/home", token)).toMatchObject({ status: 403 });
    expect(await ask("screens/admin/home", token)).toMatchObject({ status: 404 });
  });

  it("changes what the website shows too", async () => {
    const customer = await newCustomer("Dilini Perera");
    const token = await idTokenFor(customer.email);
    const address = {
      label: "Home", recipientName: "Dilini Perera", contactNumber: "0771234567", houseOrBuilding: "12/A", street: "Lake Road",
      city: "Kandy", district: "Kandy", postalCode: "", directions: "", latitude: "", longitude: "", makeDefault: true,
    };
    expect(await act("createAddress", token, address)).toMatchObject({ ok: true });
    expect(await customer.see("/customer/addresses")).toContain("Lake Road");
  });

  it("lets nobody else keep a copy of private answers", async () => {
    const customer = await newCustomer("Kasun Silva");
    const { headers } = await ask("screens/customer/home", await idTokenFor(customer.email));
    expect(headers.get("cache-control")).toContain("no-store");
    expect(headers.get("access-control-allow-origin")).toBeNull();
  });
});
