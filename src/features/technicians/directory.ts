import { sriLankaDistricts } from "@/features/bookings/schemas";
import { addDays, colomboToday, isRealDate } from "@/lib/dates";

import { weekdayOf } from "./availability";
import type { Weekday } from "./types";

/**
 * Customer-facing technician directory: filters and matching. Only stored
 * facts are used — availability is the technician's own online switch and
 * working schedule, never assumed.
 */
export type DirectoryFilters = {
  categoryId: string | null;
  serviceId: string | null;
  /** A district the technician serves (their service area). */
  area: string | null;
  /** The district the technician is based in. */
  base: string | null;
  /** "online": marked available for Get Help Now right now. */
  availability: "online" | null;
  /** Scheduled to work on this date (YYYY-MM-DD, within the next 60 days). */
  date: string | null;
};

export const DIRECTORY_DATE_DAYS = 60;
export const MAX_COMPARE = 3;

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
const slug = /^[a-z0-9-]{1,64}$/;

export function parseDirectoryFilters(params: Params, today = colomboToday()): DirectoryFilters {
  const district = (v: string | null) => (v && (sriLankaDistricts as readonly string[]).includes(v) ? v : null);
  const categoryId = one(params.category);
  const serviceId = one(params.service);
  const date = one(params.date);
  const validDate = date && isRealDate(date) && date >= today && date <= addDays(today, DIRECTORY_DATE_DAYS) ? date : null;
  const validCategory = categoryId && slug.test(categoryId) ? categoryId : null;
  return {
    categoryId: validCategory,
    serviceId: validCategory && serviceId && slug.test(serviceId) ? serviceId : null,
    area: district(one(params.area)),
    base: district(one(params.base)),
    availability: one(params.availability) === "online" ? "online" : null,
    date: validDate,
  };
}

export type DirectoryFacts = {
  categoryIds: readonly string[];
  servicesByCategory?: Record<string, readonly string[]>;
  serviceDistricts: readonly string[];
  district: string;
  availability: "online" | "offline";
  workingDays?: readonly Weekday[] | null;
  unavailableDates?: readonly string[] | null;
};

/**
 * Whether the technician's own schedule has them working on a date: null
 * when they haven't set working days (unknown — not shown as available).
 */
export function worksOn(tech: Pick<DirectoryFacts, "workingDays" | "unavailableDates">, date: string): boolean | null {
  if (!tech.workingDays || tech.workingDays.length === 0) return null;
  if (tech.unavailableDates?.includes(date)) return false;
  return tech.workingDays.includes(weekdayOf(date));
}

export function offersService(tech: Pick<DirectoryFacts, "categoryIds" | "servicesByCategory">, categoryId: string, serviceId: string | null) {
  if (!tech.categoryIds.includes(categoryId)) return false;
  if (!serviceId) return true;
  const chosen = tech.servicesByCategory?.[categoryId] ?? [];
  return chosen.length === 0 || chosen.includes(serviceId);
}

export function matchesDirectoryFilters(tech: DirectoryFacts, f: DirectoryFilters): boolean {
  if (f.categoryId && !offersService(tech, f.categoryId, f.serviceId)) return false;
  if (f.area && !tech.serviceDistricts.includes(f.area)) return false;
  if (f.base && tech.district !== f.base) return false;
  if (f.availability === "online" && tech.availability !== "online") return false;
  if (f.date && worksOn(tech, f.date) !== true) return false;
  return true;
}

/**
 * The parts of the filters that describe the customer's job (what, where,
 * when), as URL params — carried to the compare and profile pages.
 */
export function directoryContext(filters: DirectoryFilters): [string, string][] {
  const pairs: [string, string | null][] = [
    ["category", filters.categoryId],
    ["service", filters.serviceId],
    ["area", filters.area],
    ["date", filters.date],
  ];
  return pairs.filter((p): p is [string, string] => Boolean(p[1]));
}

/** Up to MAX_COMPARE distinct technician ids from `?id=…&id=…`. */
export function parseCompareIds(params: Params): string[] {
  const raw = params.id;
  const ids = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter((id) => /^[A-Za-z0-9_-]{1,128}$/.test(id));
  return [...new Set(ids)].slice(0, MAX_COMPARE);
}
