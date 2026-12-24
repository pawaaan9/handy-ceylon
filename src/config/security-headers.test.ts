import { describe, expect, it } from "vitest";

import { contentSecurityPolicy, imagePatterns, securityHeaders } from "./security-headers";

const policy = (production: boolean, emulators = false) =>
  Object.fromEntries(
    contentSecurityPolicy({ production, emulators, authDomain: "shop.firebaseapp.com" })
      .split("; ")
      .map((d) => [d.split(" ")[0], d.split(" ").slice(1)]),
  );

describe("content security policy", () => {
  it("lets production pages reach only what the app uses", () => {
    const live = policy(true);
    expect(live["script-src"]).not.toContain("'unsafe-eval'");
    expect(live["object-src"]).toEqual(["'none'"]);
    expect(live["frame-ancestors"]).toEqual(["'none'"]);
    expect(live["form-action"]).toEqual(["'self'", "https://*.payhere.lk"]);
    expect(live["connect-src"]).toContain("https://firestore.googleapis.com");
    // No open doors: no bare wildcard, plain http, or whole-scheme source.
    for (const [name, sources] of Object.entries(live)) {
      expect(sources.length, name).toBeGreaterThan(0);
      for (const source of sources) expect(source, name).not.toMatch(/^(\*|https?:|ws:|http:\/\/.*)$/);
    }
  });

  it("lets every way of signing in work", () => {
    const live = policy(true);
    // Email and password; Google; a code by SMS.
    expect(live["connect-src"]).toEqual(expect.arrayContaining(["https://identitytoolkit.googleapis.com", "https://securetoken.googleapis.com"]));
    expect(live["script-src"]).toContain("https://apis.google.com");
    expect(live["frame-src"]).toContain("https://shop.firebaseapp.com");
    for (const directive of ["script-src", "frame-src", "connect-src"]) expect(live[directive]).toContain("https://www.google.com/recaptcha/");
  });

  it("adds the emulators and development tools only where they're used", () => {
    expect(policy(true, true)["connect-src"]).toContain("http://127.0.0.1:*");
    expect(policy(false)["script-src"]).toContain("'unsafe-eval'");
    expect(policy(false)["connect-src"]).toContain("ws:");
    expect(policy(false)["connect-src"]).not.toContain("http://127.0.0.1:*");
  });
});

describe("security headers", () => {
  it("sends https-only instructions in production alone", () => {
    const keys = (production: boolean) => securityHeaders({ production, emulators: false })[0].headers.map((h) => h.key);
    expect(keys(true)).toContain("Strict-Transport-Security");
    expect(keys(false)).not.toContain("Strict-Transport-Security");
  });

  it("only optimises pictures from the project's own buckets", () => {
    expect(imagePatterns([undefined, ""])).toEqual([]);
    expect(imagePatterns(["shop.app", "shop.app"]).map((p) => p.pathname)).toEqual(["/v0/b/shop.app/o/**", "/shop.app/**"]);
  });
});
