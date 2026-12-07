import { timeSlotLabels, type TimeSlot } from "@/features/requests/types";

import { weekdayLabels, weekdays, type Weekday } from "./types";

/**
 * Pure scheduling rules for Technician Visit times, shared by the server
 * (authoritative) and forms (hints). Times are Asia/Colombo wall-clock.
 */

/** Hours each visit time slot covers, matching the labels customers see. */
export const timeSlotHours: Record<TimeSlot, { start: number; end: number }> = {
  morning: { start: 8, end: 12 },
  afternoon: { start: 12, end: 16 },
  evening: { start: 16, end: 20 },
};

export type WorkSchedule = {
  workingDays?: readonly Weekday[] | null;
  workingHours?: { start: string; end: string } | null;
  unavailableDates?: readonly string[] | null;
};

/** "08:30" → 8.5 */
export function hoursOf(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h + m / 60;
}

/** Weekday of a YYYY-MM-DD calendar date (the date itself is already Colombo-local). */
export function weekdayOf(isoDate: string): Weekday {
  const [y, m, d] = isoDate.split("-").map(Number);
  const sundayFirst = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return weekdays[(sundayFirst + 6) % 7];
}

/**
 * Why this technician can't take a visit at this date and slot, or null if
 * they can. Anything not set on the profile doesn't restrict (older
 * profiles keep working until the technician fills in their hours).
 */
export function visitSlotConflict(schedule: WorkSchedule, slot: { date: string; timeSlot: TimeSlot }): string | null {
  const when = `${slot.date} (${timeSlotLabels[slot.timeSlot].toLowerCase()})`;
  if (schedule.unavailableDates?.includes(slot.date)) {
    return `You've marked ${slot.date} as a day off.`;
  }
  const days = schedule.workingDays ?? [];
  if (days.length > 0 && !days.includes(weekdayOf(slot.date))) {
    return `${weekdayLabels[weekdayOf(slot.date)]} isn't one of your working days (${when}).`;
  }
  const hours = schedule.workingHours;
  if (hours) {
    const window = timeSlotHours[slot.timeSlot];
    const overlaps = hoursOf(hours.start) < window.end && hoursOf(hours.end) > window.start;
    if (!overlaps) return `${when} is outside your working hours (${hours.start}–${hours.end}).`;
  }
  return null;
}

/** Calendar document id for one technician visit slot. */
export const calendarSlotId = (date: string, timeSlot: TimeSlot) => `${date}_${timeSlot}`;

const slotOrder: Record<TimeSlot, number> = { morning: 0, afternoon: 1, evening: 2 };

/** Chronological order for visit slots. */
export function compareSlots(a: { date: string; timeSlot: TimeSlot }, b: { date: string; timeSlot: TimeSlot }): number {
  return a.date.localeCompare(b.date) || slotOrder[a.timeSlot] - slotOrder[b.timeSlot];
}
