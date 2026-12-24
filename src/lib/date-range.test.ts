import { describe, expect, it } from "vitest";

import { customRange, parseDateRange, rangeText, trendSteps } from "./date-range";

/** 24 December 2026, 01:00 in Sri Lanka — still the 23rd in UTC. */
const now = new Date("2026-12-23T19:30:00Z");
const days = (params: Record<string, string>) => {
  const { preset, from, to } = parseDateRange(params, now);
  return [preset, from, to];
};

describe("parseDateRange", () => {
  it("counts days in Sri Lanka, not in UTC", () => {
    const today = parseDateRange({ range: "today" }, now);
    expect([today.from, today.to]).toEqual(["2026-12-24", "2026-12-24"]);
    expect(today.start.toISOString()).toBe("2026-12-23T18:30:00.000Z");
    expect(today.end.toISOString()).toBe("2026-12-24T18:30:00.000Z");
  });

  it("knows each preset, and uses 30 days when none is given or recognised", () => {
    expect(days({ range: "7d" })).toEqual(["7d", "2026-12-18", "2026-12-24"]);
    expect(days({ range: "month" })).toEqual(["month", "2026-12-01", "2026-12-24"]);
    expect(days({ range: "last_month" })).toEqual(["last_month", "2026-11-01", "2026-11-30"]);
    expect(days({ range: "90d" })).toEqual(["90d", "2026-09-26", "2026-12-24"]);
    expect(days({})).toEqual(["30d", "2026-11-25", "2026-12-24"]);
    expect(days({ range: "forever" })).toEqual(["30d", "2026-11-25", "2026-12-24"]);
  });

  it("takes chosen dates and includes the whole last day", () => {
    const range = parseDateRange({ from: "2026-12-01", to: "2026-12-10" }, now);
    expect(range).toMatchObject({ preset: "custom", problem: null });
    expect(range.end.getTime() - range.start.getTime()).toBe(10 * 86_400_000);
  });

  it("explains dates it can't use instead of quietly showing others", () => {
    const problem = (from: string, to: string) => parseDateRange({ from, to }, now).problem;
    expect(problem("2026-12-10", "2026-12-01")).toMatch(/before the end/);
    expect(problem("2026-02-30", "2026-03-01")).toMatch(/both a start and an end/);
    expect(problem("2026-12-01", "")).toMatch(/both a start and an end/);
    expect(problem("2027-01-01", "2027-01-02")).toMatch(/future/);
    expect(problem("2025-01-01", "2026-12-01")).toMatch(/year or less/);
    expect("start" in customRange("2025-12-25", "2026-12-24", "2026-12-24")).toBe(true); // 365 days
  });

  it("names the dates", () => {
    expect(rangeText({ from: "2026-12-24", to: "2026-12-24" })).toMatch(/24/);
    expect(rangeText({ from: "2026-12-01", to: "2026-12-24" })).toMatch(/ to /);
  });
});

describe("trendSteps", () => {
  const steps = (params: Record<string, string>) => trendSteps(parseDateRange(params, new Date("2026-12-24T06:00:00Z")));
  it("covers the whole range once, without gaps", () => {
    for (const params of [{ range: "today" }, { range: "7d" }, { range: "30d" }, { range: "90d" }, { from: "2026-01-01", to: "2026-12-24" }] as Record<string, string>[]) {
      const range = parseDateRange(params, new Date("2026-12-24T06:00:00Z"));
      const list = trendSteps(range);
      expect(list.length).toBeLessThanOrEqual(15);
      expect(list[0].start).toEqual(range.start);
      expect(list.at(-1)!.end).toEqual(range.end);
      list.slice(1).forEach((s, i) => expect(s.start).toEqual(list[i].end));
      expect(new Set(list.map((s) => s.label)).size).toBe(list.length);
    }
  });
  it("names hours, days or spans of days in Sri Lankan time", () => {
    expect(steps({ range: "today" }).map((s) => s.label)).toEqual(["12 AM", "3 AM", "6 AM", "9 AM", "12 PM", "3 PM", "6 PM", "9 PM"]);
    expect(steps({ range: "7d" }).map((s) => s.label)).toEqual(["Dec 18", "Dec 19", "Dec 20", "Dec 21", "Dec 22", "Dec 23", "Dec 24"]);
    expect(steps({ range: "30d" })[0].label).toBe("Nov 25 – Nov 26");
  });
});
