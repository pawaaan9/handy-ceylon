import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/*
 * Layouts and the proxy don't protect pages here: each page does. This reads
 * the source so that a page or address added without its check fails a test.
 * What the checks do is tested over HTTP in tests/e2e.
 */
const app = fileURLToPath(new URL(".", import.meta.url));
const files = (readdirSync(app, { recursive: true }) as string[]).map((f) => f.replaceAll("\\", "/"));
const source = (file: string) => readFileSync(join(app, file), "utf8");
const pages = files.filter((f) => f.endsWith("/page.tsx") && f.startsWith("[lang]/(app)/"));

/** Open to people without the technician role, because that's what they're for. */
const forApplicants: Record<string, RegExp> = {
  "[lang]/(app)/technician/register/page.tsx": /getCurrentUser\(/,
  "[lang]/(app)/technician/application/page.tsx": /requireUser\(/,
};

describe("page protection", () => {
  it("finds the signed-in pages", () => expect(pages.length).toBeGreaterThan(50));

  it.each(pages)("%s checks who is asking", (page) => {
    if (forApplicants[page]) return expect(source(page)).toMatch(forApplicants[page]);
    const area = page.split("/")[2];
    expect(["admin", "customer", "technician"]).toContain(area);
    const checks = source(page).match(/await requireRole\([^)]{0,20}/g) ?? [];
    expect(checks.length, "no requireRole call").toBeGreaterThan(0);
    for (const check of checks) expect(check).toContain(`await requireRole(["${area}"]`);
  });

  it("knows every address that isn't a page, and how each is protected", () => {
    const guards: Record<string, RegExp> = {
      "api/admin/reports/[report]/route.ts": /user\.role !== "admin"/,
      "api/admin/technicians/[uid]/documents/[file]/route.ts": /user\.role !== "admin"/,
      // The phone apps. Who may use each action and screen is listed beside it, and tested in tests/integration/apps.test.ts.
      "api/apps/v1/actions/[name]/route.ts": /const refused = await turnAway\(access\);\s+if \(refused\) return refused;[^]*run\(values\)/,
      "api/apps/v1/screens/[...screen]/route.ts": /const refused = await turnAway\(access\);\s+if \(refused\) return refused;[^]*read\(asked\)/,
      "api/bookings/[bookingId]/completions/[completionId]/[index]/route.ts": /await asEither\(request, getCurrentUser\);\s+if \(!user\?\.role\) return loginToSeeFile/,
      "api/messages/[conversationId]/[messageId]/[index]/route.ts": /await asEither\(request, getCurrentUser\);\s+if \(!user\?\.role\) return loginToSeeFile/,
      // Only ever the visitor's own: the address names nobody.
      "api/profile-photo/route.ts": /if \(!user\) return loginToSeeFile[^]*ownProfilePhoto\(user\.uid\)/,
      "api/support/[caseId]/[eventId]/[index]/route.ts": /await asEither\(request, getCurrentUser\);\s+if \(!user\?\.role\) return loginToSeeFile/,
      // No session: a scheduler's secret and PayHere's signature.
      "api/notifications/deliver/route.ts": /dispatchSecret/,
      "api/payments/payhere/notify/route.ts": /parseNotification\(/,
    };
    expect(files.filter((f) => f.endsWith("route.ts")).sort()).toEqual(Object.keys(guards).sort());
    for (const [file, guard] of Object.entries(guards)) expect(source(file), file).toMatch(guard);
  });
});
