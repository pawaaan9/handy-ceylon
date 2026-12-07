import { describe, expect, it } from "vitest";

import { canReschedule, sameSlot } from "./reschedule";
import { bookingStatuses } from "./types";

describe("canReschedule", () => {
  it("allows moving a confirmed Technician Visit before the technician sets off", () => {
    expect(bookingStatuses.filter((s) => canReschedule("quote_visit", s))).toEqual(["visit_scheduled"]);
  });

  it("allows moving a confirmed Quote Online job before work starts", () => {
    expect(bookingStatuses.filter((s) => canReschedule("quote_online", s))).toEqual(["confirmed"]);
  });

  it("never applies to Get Help Now jobs, which run on an arrival estimate", () => {
    expect(bookingStatuses.some((s) => canReschedule("urgent", s))).toBe(false);
  });
});

describe("sameSlot", () => {
  it("compares date and time of day", () => {
    expect(sameSlot({ date: "2026-12-10", timeSlot: "morning" }, { date: "2026-12-10", timeSlot: "morning" })).toBe(true);
    expect(sameSlot({ date: "2026-12-10", timeSlot: "morning" }, { date: "2026-12-10", timeSlot: "evening" })).toBe(false);
    expect(sameSlot(null, { date: "2026-12-10", timeSlot: "morning" })).toBe(false);
  });
});
