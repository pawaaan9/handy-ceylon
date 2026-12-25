import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/** Checks on the source itself, so a page or route added later can't skip the guard unnoticed. */
const files = (dir: string, wanted: RegExp) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => wanted.test(f) && !f.includes(".test."))
    .map((f) => ({ name: f, text: readFileSync(join(dir, f), "utf8") }));

describe("admin area", () => {
  it("checks the role on every page", () => {
    const pages = files("src/app/[lang]/(app)/admin", /page\.tsx$/);
    expect(pages.length).toBeGreaterThan(20);
    for (const { name, text } of pages) expect(text, name).toContain('requireRole(["admin"]');
  });

  it("checks the role in every API route", () => {
    const routes = files("src/app/api/admin", /route\.ts$/);
    expect(routes.length).toBeGreaterThan(1);
    for (const { name, text } of routes) expect(text, name).toMatch(/getCurrentUser\(\)[\s\S]*user\.role !== "admin"/);
  });

  it("has every admin server module check the caller itself", () => {
    for (const { name, text } of files("src/features/admin/server", /\.ts$/)) {
      if (name === "actor.ts") continue;
      const exported = [...text.matchAll(/^export (?:async )?function (\w+)[\s\S]*?^}/gm)];
      expect(exported.length, name).toBeGreaterThan(0);
      for (const [body, fn] of exported) expect(body, `${name} ${fn}`).toMatch(/assertAdmin\(actor\)|requireActionUser\(\["admin"\]\)/);
    }
  });

  it("can't make anyone an administrator from the app", () => {
    const source = files("src", /\.tsx?$/);
    // Claims are written in one place, always from the role already in Firestore.
    expect(source.filter((f) => f.text.includes("setCustomUserClaims(")).map((f) => f.name)).toEqual(["features/auth/server/claims.ts"]);
    for (const { name, text } of source) {
      expect(text, name).not.toMatch(/setRoleClaim\([^)]*"admin"/);
      expect(text, name).not.toMatch(/collections\.admins\)\s*\.doc\([^)]*\)\s*\.(set|create|update|delete)\(/);
      expect(text, name).not.toMatch(/tx\.(set|create|update|delete)\(adminRef/);
    }
  });

  it("never changes or deletes an audit entry", () => {
    const users = files("src", /\.tsx?$/).filter((f) => f.text.includes("collections.adminAuditLog"));
    expect(users.map((f) => f.name)).toEqual(["features/admin/server/audit.ts"]);
    expect(users[0].text).not.toMatch(/\.(update|delete|set)\(/);
  });
});
