import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, inject, it } from "vitest";

import { Visitor, failedPartly } from "./browser";
import { newCustomer } from "./people";
import { cronSecret, merchant, publicUrl } from "./settings";

const open = (path: string) => new Visitor().open(path);
const publicPages = ["/", "/services", "/services/plumbing", "/get-help-now", "/get-a-quote", "/terms", "/privacy", "/login", "/signup", "/forgot-password", "/technician/register"];

describe("public pages", () => {
  it.each(publicPages)("%s is complete and describes itself", async (path) => {
    const page = await open(path);
    expect([page.status, page.sentTo, failedPartly(page.html)]).toEqual([200, null, false]);
    expect(page.html).toMatch(/<html[^>]* lang="en-LK"/);
    expect(page.html).toMatch(/<title>[^<]*Handy Ceylon[^<]*<\/title>/);
    expect(page.html).toMatch(/<meta name="description" content="[^"]{10,}"/);
    expect(page.html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(page.html).toContain('id="main"');
    expect(page.html).not.toContain("noindex");
  });

  it.each([
    ["/si", "si-LK", /[\u0D80-\u0DFF]/],
    ["/ta/services", "ta-LK", /[\u0B80-\u0BFF]/],
    ["/si/login", "si-LK", /[\u0D80-\u0DFF]/],
  ])("%s arrives in its own language", async (path, lang, letters) => {
    const page = await open(path);
    expect([page.status, page.sentTo, failedPartly(page.html)]).toEqual([200, null, false]);
    expect(page.html).toContain(` lang="${lang}"`);
    expect(/<h1[\s\S]*?<\/h1>/.exec(page.html)?.[0]).toMatch(letters);
    expect(/<title>([^<]*)/.exec(page.html)?.[1]).toMatch(letters);
  });

  it("answers 404 for anything else", async () => {
    const page = await open("/no-such-page");
    expect(page.status).toBe(404);
    // The browser draws the page itself, in the visitor's language.
    expect(page.html).toContain('<meta name="robots" content="noindex"/>');
    expect((await open("/services/retired")).missing).toBe(true);
  });

  it("tells search engines what's public", async () => {
    const robots = (await open("/robots.txt")).html;
    for (const line of ["Allow: /technician/register", "Disallow: /admin/", "Disallow: /customer/", `Sitemap: ${publicUrl}/sitemap.xml`]) expect(robots).toContain(line);
    const sitemap = (await open("/sitemap.xml")).html;
    for (const page of ["/services/plumbing", "/si/services/plumbing", "/ta/services/plumbing"]) expect(sitemap).toContain(`${publicUrl}${page}"`);
    expect(sitemap).toContain(`<loc>${publicUrl}/services/plumbing</loc>`);
    expect(sitemap).not.toMatch(/admin|customer|retired/);
  });
});

describe("security headers", () => {
  it.each(["/", "/login", "/customer/dashboard", "/no-such-page"])("are on %s", async (path) => {
    const { headers } = await open(path);
    expect(Object.fromEntries(headers)).toMatchObject({
      "content-security-policy": expect.stringContaining("frame-ancestors 'none'"),
      "strict-transport-security": expect.any(String),
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "strict-origin-when-cross-origin",
      "permissions-policy": expect.stringContaining("camera=()"),
    });
    expect(headers.get("content-security-policy")).not.toContain("unsafe-eval");
    expect(headers.has("x-powered-by")).toBe(false);
  });

  it("only resizes pictures from this project", async () => {
    const image = (url: string) => new Visitor().request(`/_next/image?w=64&q=75&url=${encodeURIComponent(url)}`).then((r) => r.status);
    expect(await image("https://firebasestorage.googleapis.com/v0/b/someone-else/o/x.jpg?alt=media")).toBe(400);
    expect(await image("http://127.0.0.1:1/x.jpg")).toBe(400);
  });
});

describe("login cookie", () => {
  it("is out of reach of scripts and other sites", async () => {
    const person = await newCustomer("Kamal Perera");
    const cookies: string[] = [];
    const request = person.request.bind(person);
    person.request = async (...args) => {
      const response = await request(...args);
      cookies.push(...response.headers.getSetCookie());
      return response;
    };
    await person.logIn(person.email);
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toMatch(/^__session=[^;]+; Path=\/;.*Secure; HttpOnly; SameSite=lax$/i);
  });
});

describe("what the browser downloads", () => {
  it("holds no secret, nor the name of one", () => {
    const folder = ".next-e2e/static";
    const files = (readdirSync(folder, { recursive: true }) as string[]).filter((f) => /\.(js|css|json|map|txt)$/.test(f));
    expect(files.length).toBeGreaterThan(20);
    const secrets = [
      merchant.merchantSecret, cronSecret, "PAYHERE_MERCHANT_SECRET", "PAYHERE_APP_SECRET", "FIREBASE_ADMIN_PRIVATE_KEY", "SMTP_PASSWORD", "CRON_SECRET",
      "BEGIN PRIVATE KEY", "firebase-admin", "service_account",
    ];
    for (const file of files) {
      const text = readFileSync(join(folder, file), "utf8");
      for (const secret of secrets) expect(text.includes(secret), `${file} contains ${secret}`).toBe(false);
    }
  });
});

afterAll(() => {
  // Expected refusals are answered, not logged; anything unexpected is.
  // access.test.ts sends an action from another site; Next.js reports refusing it.
  const log = readFileSync(inject("serverLog"), "utf8").replaceAll("⨯ Error: Invalid Server Actions request.", "");
  expect(log).not.toMatch(/unexpected error|⨯|Unhandled|TypeError|ReferenceError/);
});
