import { describe, expect, it } from "vitest";

import { matchesQueueFilters, parseQueueFilters, type QueueRequestFacts } from "./queue";

const covered = { categoryIds: ["plumbing", "electrical"], serviceIds: ["leak-repair", "rewiring"], districts: ["Kandy", "Matale"] };

describe("parseQueueFilters", () => {
  it("accepts filters within what the technician covers", () => {
    expect(
      parseQueueFilters(
        { type: "urgent", category: "plumbing", service: "leak-repair", district: "Matale", urgency: "emergency", timing: "asap" },
        covered,
      ),
    ).toEqual({ mode: "urgent", categoryId: "plumbing", serviceId: "leak-repair", district: "Matale", urgency: "emergency", timing: "asap" });
  });

  it("can't widen the queue beyond the technician's categories, services or districts", () => {
    const f = parseQueueFilters({ category: "roofing", district: "Colombo" }, covered);
    expect(f.categoryId).toBeNull();
    expect(f.district).toBeNull();
    expect(parseQueueFilters({ category: "plumbing", service: "roof-repair" }, covered).serviceId).toBeNull();
  });

  it("ignores a service without a category, and unknown values", () => {
    expect(parseQueueFilters({ service: "leak-repair" }, covered).serviceId).toBeNull();
    const f = parseQueueFilters({ type: "teleport", urgency: "now!", timing: "yesterday" }, covered);
    expect([f.mode, f.urgency, f.timing]).toEqual([null, null, null]);
  });
});

describe("matchesQueueFilters", () => {
  const request: QueueRequestFacts = {
    mode: "quote_visit",
    categoryId: "plumbing",
    serviceId: "leak-repair",
    district: "Kandy",
    urgency: "normal",
    preferredSchedule: { kind: "scheduled", date: "2026-12-10", timeSlot: "morning" },
  };
  const none = { mode: null, categoryId: null, serviceId: null, district: null, urgency: null, timing: null };

  it("matches everything with no filters", () => {
    expect(matchesQueueFilters(request, none)).toBe(true);
  });

  it("requires every set filter to match", () => {
    expect(matchesQueueFilters(request, { ...none, mode: "quote_visit", district: "Kandy", timing: "scheduled" })).toBe(true);
    expect(matchesQueueFilters(request, { ...none, mode: "urgent" })).toBe(false);
    expect(matchesQueueFilters(request, { ...none, district: "Matale" })).toBe(false);
    expect(matchesQueueFilters(request, { ...none, urgency: "emergency" })).toBe(false);
    expect(matchesQueueFilters(request, { ...none, timing: "asap" })).toBe(false);
    expect(matchesQueueFilters(request, { ...none, categoryId: "plumbing", serviceId: "rewiring" })).toBe(false);
  });
});
