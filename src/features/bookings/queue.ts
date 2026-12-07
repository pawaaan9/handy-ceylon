import { timings, urgencyLevels, type PreferredSchedule, type Timing, type Urgency } from "@/features/requests/types";

import { bookingModes, type BookingMode } from "./types";

/**
 * Filters for a technician's request queue. Parsed from the URL and only
 * ever narrowed to what the technician covers — a filter can't widen what
 * they're allowed to see.
 */
export type QueueFilters = {
  mode: BookingMode | null;
  categoryId: string | null;
  serviceId: string | null;
  district: string | null;
  urgency: Urgency | null;
  timing: Timing | null;
};

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

export function parseQueueFilters(
  params: Params,
  covered: { categoryIds: readonly string[]; serviceIds: readonly string[]; districts: readonly string[] },
): QueueFilters {
  const pick = <T extends string>(value: string | null, allowed: readonly T[]) =>
    value && (allowed as readonly string[]).includes(value) ? (value as T) : null;
  const categoryId = pick(one(params.category), covered.categoryIds);
  return {
    mode: pick(one(params.type), bookingModes),
    categoryId,
    serviceId: categoryId ? pick(one(params.service), covered.serviceIds) : null,
    district: pick(one(params.district), covered.districts),
    urgency: pick(one(params.urgency), urgencyLevels),
    timing: pick(one(params.timing), timings),
  };
}

export type QueueRequestFacts = {
  mode: BookingMode;
  categoryId: string;
  serviceId: string;
  district: string;
  urgency: Urgency;
  preferredSchedule: PreferredSchedule;
};

export function matchesQueueFilters(r: QueueRequestFacts, f: QueueFilters): boolean {
  return (
    (!f.mode || r.mode === f.mode) &&
    (!f.categoryId || r.categoryId === f.categoryId) &&
    (!f.serviceId || r.serviceId === f.serviceId) &&
    (!f.district || r.district === f.district) &&
    (!f.urgency || r.urgency === f.urgency) &&
    (!f.timing || r.preferredSchedule.kind === f.timing)
  );
}

export const timingLabels: Record<Timing, string> = {
  asap: "As soon as possible",
  scheduled: "On a set date",
  flexible: "Flexible",
};
