import { describe, expect, it } from "vitest";

import { auditActionGroup, auditActionLabel, auditActions, auditGroups, describeChanges, parseAuditFilters } from "./audit";
import { exportReportSchema } from "./reports";

describe("audit log", () => {
  it("names and groups every action", () => {
    for (const action of auditActions) {
      expect(auditActionLabel(action), action).toMatch(/^[A-Z]/);
      expect(auditGroups, action).toContain(auditActionGroup(action));
    }
  });

  it("describes only what an edit really changed", () => {
    const labels = { name: "Name", keywords: "Search words", active: "Live", note: "Note" };
    const before = { name: "Taps", keywords: ["tap"], active: true, note: "" };
    expect(describeChanges(labels, before, { ...before })).toEqual([]);
    expect(describeChanges(labels, before, { name: "Taps and sinks", keywords: ["tap", "sink"], active: false })).toEqual([
      { field: "Name", from: "Taps", to: "Taps and sinks" },
      { field: "Search words", from: "tap", to: "tap; sink" },
      { field: "Live", from: "Yes", to: "No" },
    ]);
  });

  it("ignores filters it doesn't recognise", () => {
    expect(parseAuditFilters({ group: "money", admin: "root", record: "job_1" })).toEqual({ group: "money", adminId: "root", target: "job_1" });
    expect(parseAuditFilters({ group: "everything", admin: "../admins", record: "a b" })).toEqual({ group: null, adminId: null, target: null });
  });
});

describe("exportReportSchema", () => {
  it("needs usable dates and a reason", () => {
    const ok = { from: "2025-12-01", to: "2025-12-24", reason: "December accounts" };
    expect(exportReportSchema.parse(ok).range).toMatchObject({ from: "2025-12-01", to: "2025-12-24" });
    expect(exportReportSchema.safeParse({ ...ok, reason: " x " }).success).toBe(false);
    expect(exportReportSchema.safeParse({ ...ok, from: "2025-12-25" }).success).toBe(false);
    expect(exportReportSchema.safeParse({ ...ok, to: "2027-12-24" }).success).toBe(false);
  });
});
