import { timeSlotHours } from "@/features/technicians/availability";

import type { VisitSlot } from "./schemas";
import type { BookingMode, BookingStatus } from "./types";

/**
 * Moving a booked visit. Either party may ask; only the other party can
 * approve. Pure rules, shared by the server (authoritative) and the UI.
 */
export const rescheduleStatuses = ["pending", "approved", "declined", "withdrawn", "closed"] as const;
export type RescheduleStatus = (typeof rescheduleStatuses)[number];

export const rescheduleStatusLabels: Record<RescheduleStatus, string> = {
  pending: "Waiting for a reply",
  approved: "Approved",
  declined: "Declined",
  withdrawn: "Withdrawn",
  closed: "No longer applies",
};

/**
 * When the visit time can still be moved: before the technician sets off.
 * Get Help Now jobs run on an arrival estimate, not a booked time — cancel
 * those instead.
 */
export const reschedulableStatuses: Record<BookingMode, readonly BookingStatus[]> = {
  urgent: [],
  quote_visit: ["visit_scheduled"],
  quote_online: ["confirmed"],
};

export function canReschedule(mode: BookingMode, status: BookingStatus): boolean {
  return reschedulableStatuses[mode].includes(status);
}

/** Requests per booking, so the other party isn't flooded. */
export const MAX_RESCHEDULE_REQUESTS = 5;

/** The slot has ended, in Sri Lanka time (UTC+05:30, no daylight saving). */
export function slotHasPassed(slot: VisitSlot, now = new Date()): boolean {
  const end = String(timeSlotHours[slot.timeSlot].end).padStart(2, "0");
  return now.getTime() >= Date.parse(`${slot.date}T${end}:00:00+05:30`);
}

export const sameSlot = (a: VisitSlot | null | undefined, b: VisitSlot | null | undefined) =>
  Boolean(a && b && a.date === b.date && a.timeSlot === b.timeSlot);
