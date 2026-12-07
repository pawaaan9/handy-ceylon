import { describe, expect, it } from "vitest";

import { calendarSlotId, compareSlots, hoursOf, visitSlotConflict, weekdayOf } from "./availability";

describe("weekdayOf", () => {
  it("reads the weekday of a calendar date, independent of the server's time zone", () => {
    expect(weekdayOf("2030-01-01")).toBe("tue");
    expect(weekdayOf("2030-01-05")).toBe("sat");
    expect(weekdayOf("2030-01-06")).toBe("sun");
    expect(weekdayOf("2024-02-29")).toBe("thu");
  });
});

describe("hoursOf", () => {
  it("turns HH:MM into fractional hours", () => {
    expect(hoursOf("08:00")).toBe(8);
    expect(hoursOf("16:30")).toBe(16.5);
  });
});

describe("visitSlotConflict", () => {
  const weekdaysNineToFive = {
    workingDays: ["mon", "tue", "wed", "thu", "fri"] as const,
    workingHours: { start: "09:00", end: "17:00" },
    unavailableDates: ["2030-01-02"],
  };

  it("allows a slot on a working day that overlaps working hours", () => {
    expect(visitSlotConflict(weekdaysNineToFive, { date: "2030-01-01", timeSlot: "morning" })).toBeNull();
    // 16:00–20:00 still overlaps a 17:00 finish.
    expect(visitSlotConflict(weekdaysNineToFive, { date: "2030-01-01", timeSlot: "evening" })).toBeNull();
  });

  it("rejects a marked day off", () => {
    expect(visitSlotConflict(weekdaysNineToFive, { date: "2030-01-02", timeSlot: "morning" })).toMatch(/day off/);
  });

  it("rejects a day that isn't a working day", () => {
    expect(visitSlotConflict(weekdaysNineToFive, { date: "2030-01-05", timeSlot: "morning" })).toMatch(
      /Saturday isn't one of your working days/,
    );
  });

  it("rejects a slot entirely outside working hours", () => {
    const earlyFinish = { ...weekdaysNineToFive, workingHours: { start: "07:00", end: "12:00" } };
    expect(visitSlotConflict(earlyFinish, { date: "2030-01-01", timeSlot: "afternoon" })).toMatch(
      /outside your working hours/,
    );
    expect(visitSlotConflict(earlyFinish, { date: "2030-01-01", timeSlot: "morning" })).toBeNull();
  });

  it("doesn't restrict anything a profile hasn't set yet", () => {
    expect(visitSlotConflict({}, { date: "2030-01-05", timeSlot: "evening" })).toBeNull();
    expect(
      visitSlotConflict({ workingDays: [], workingHours: null, unavailableDates: null }, { date: "2030-01-06", timeSlot: "morning" }),
    ).toBeNull();
  });
});

describe("calendar slots", () => {
  it("have one id per technician, date and time slot", () => {
    expect(calendarSlotId("2030-01-01", "afternoon")).toBe("2030-01-01_afternoon");
  });

  it("sort by date, then morning → afternoon → evening", () => {
    const slots = [
      { date: "2030-01-02", timeSlot: "morning" as const },
      { date: "2030-01-01", timeSlot: "evening" as const },
      { date: "2030-01-01", timeSlot: "morning" as const },
    ];
    expect([...slots].sort(compareSlots).map((s) => calendarSlotId(s.date, s.timeSlot))).toEqual([
      "2030-01-01_morning",
      "2030-01-01_evening",
      "2030-01-02_morning",
    ]);
  });
});
