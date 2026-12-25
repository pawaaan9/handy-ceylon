import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { proxy } from "./proxy";

const visit = (path: string, { cookie = "", accepts = "en" } = {}) => {
  const response = proxy(new NextRequest(`https://handy.example${path}`, { headers: { cookie, "accept-language": accepts } }));
  const inside = (name: string) => response.headers.get(name)?.replace("https://handy.example", "") ?? null;
  return { page: inside("x-middleware-rewrite"), sentTo: inside("location"), remembered: response.cookies.get("lang")?.value };
};

describe("the language of a page", () => {
  it("is the one chosen earlier, or else the browser's own", () => {
    expect(visit("/services?q=tap")).toMatchObject({ page: "/en/services?q=tap", remembered: undefined });
    expect(visit("/", { accepts: "ta-LK,ta;q=0.9" }).page).toBe("/ta");
    expect(visit("/services", { cookie: "lang=si", accepts: "ta" }).page).toBe("/si/services");
    expect(visit("/services", { cookie: "lang=../admin" }).page).toBe("/en/services");
  });

  it("follows an address that names it, and remembers that", () => {
    expect(visit("/si/services")).toEqual({ page: null, sentTo: null, remembered: "si" });
    expect(visit("/si/services", { cookie: "lang=si" }).remembered).toBeUndefined();
  });
});

describe("pages that need a login", () => {
  it.each(["/customer/dashboard", "/si/customer/dashboard", "/ta/admin", "/en/technician/jobs"])("%s asks a visitor to log in", (path) => {
    const page = path.replace(/^\/(en|si|ta)\//, "/");
    expect(visit(path).sentTo).toBe(`/login?next=${encodeURIComponent(page)}`);
    expect(visit(path, { cookie: "__session=x" }).sentTo).toBeNull();
  });

  it("keeps public pages open in every language", () => {
    for (const path of ["/", "/si", "/ta/services", "/technician/register", "/si/technician/register"]) expect(visit(path).sentTo).toBeNull();
  });
});
