import { describe, expect, it } from "vitest";

import { canAccessPath, homePathFor, postLoginPath, technicianWorkspacePaths } from "./redirects";

describe("technician workspace access", () => {
  it.each(technicianWorkspacePaths)("%s is for approved technicians only", (path) => {
    expect(canAccessPath("technician", path)).toBe(true);
    expect(canAccessPath("technician", `${path}/abc`)).toBe(true);
    expect(canAccessPath("customer", path)).toBe(false);
    expect(canAccessPath("admin", path)).toBe(false);
    expect(canAccessPath(null, path)).toBe(false);
  });

  it("keeps the application pages open to applicants, who still hold the customer role", () => {
    expect(canAccessPath("customer", "/technician/register")).toBe(true);
    expect(canAccessPath("customer", "/technician/application")).toBe(true);
  });

  it("doesn't let a prefix leak into a look-alike path", () => {
    expect(canAccessPath("customer", "/technician/profile-public")).toBe(true);
    expect(canAccessPath("customer", "/technician/profile")).toBe(false);
  });
});

describe("landing pages", () => {
  it("sends pending, rejected and info-requested applicants to their application, not the workspace", () => {
    for (const status of ["pending", "under_review", "info_requested", "rejected"] as const) {
      expect(homePathFor({ role: "customer", applicationStatus: status })).toBe("/technician/application");
    }
    expect(homePathFor({ role: "technician", applicationStatus: "approved" })).toBe("/technician/dashboard");
  });

  it("never honours ?next= into the workspace for a non-technician", () => {
    expect(postLoginPath({ role: "customer", applicationStatus: "pending" }, "/technician/calendar")).toBe(
      "/technician/application",
    );
    expect(postLoginPath({ role: "technician" }, "/technician/calendar")).toBe("/technician/calendar");
  });
});
