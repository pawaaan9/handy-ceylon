import { sriLankaDistricts } from "@/features/bookings/schemas";
import {
  bookingModes,
  serviceRequestStatuses,
  type BookingMode,
  type ServiceRequestStatus,
} from "@/features/bookings/types";
import { formatLocalMobile } from "@/lib/format";

/**
 * Filters for the admin request and job lists, parsed from the URL. Anything
 * unrecognised is ignored rather than rejected, so an edited link still works.
 */
type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
const pick = <T extends string>(value: string | null, allowed: readonly T[]) =>
  value && (allowed as readonly string[]).includes(value) ? (value as T) : null;
const slug = /^[a-z0-9-]{1,64}$/;

export const MAX_SEARCH_LENGTH = 80;

/** Trimmed, single-spaced, lower-case search text; null when empty. */
export function normalizeSearch(value: string | null): string | null {
  const text = (value ?? "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, MAX_SEARCH_LENGTH);
  return text || null;
}

/** Every word of the search appears somewhere in the record's searchable text. */
export function matchesSearch(fields: readonly (string | null | undefined)[], search: string | null): boolean {
  if (!search) return true;
  const haystack = fields.filter(Boolean).join(" ").toLowerCase();
  return search.split(" ").every((word) => haystack.includes(word));
}

/** The ways someone might type a stored +94… number. */
export const phoneForms = (e164: string | null | undefined): string[] =>
  e164 ? [e164, `0${e164.replace(/\D/g, "").slice(-9)}`, formatLocalMobile(e164)] : [];

/** The search box of a list, normalised for matching and as typed for an exact id. */
export function parseSearch(params: Params): { q: string | null; rawQ: string | null } {
  const rawQ = one(params.q)?.trim().slice(0, MAX_SEARCH_LENGTH) || null;
  return { q: normalizeSearch(rawQ), rawQ };
}

/** Search text that could be a document id, worth trying as a direct lookup first. */
export const looksLikeId = (search: string | null, raw: string | null) =>
  Boolean(search && raw && /^[A-Za-z0-9_-]{6,128}$/.test(raw.trim()));

type Common = {
  mode: BookingMode | null;
  district: string | null;
  categoryId: string | null;
  /** Normalised search text. */
  q: string | null;
  /** The search as typed, for an exact id lookup (ids are case-sensitive). */
  rawQ: string | null;
};

function parseCommon(params: Params): Common {
  const categoryId = one(params.category);
  return {
    mode: pick(one(params.mode), bookingModes),
    district: pick(one(params.district), sriLankaDistricts),
    categoryId: categoryId && slug.test(categoryId) ? categoryId : null,
    ...parseSearch(params),
  };
}

export type AdminRequestFilters = Common & { status: ServiceRequestStatus | null };

export function parseAdminRequestFilters(params: Params): AdminRequestFilters {
  return { ...parseCommon(params), status: pick(one(params.status), serviceRequestStatuses) };
}

export const adminJobGroups = ["active", "completed", "cancelled"] as const;
export type AdminJobGroup = (typeof adminJobGroups)[number];

export type AdminJobFilters = Common & { group: AdminJobGroup | null };

export function parseAdminJobFilters(params: Params): AdminJobFilters {
  return { ...parseCommon(params), group: pick(one(params.status), adminJobGroups) };
}

/** Whether any filter beyond the status tabs is set. */
export const hasNarrowingFilters = (f: Common) => Boolean(f.mode || f.district || f.categoryId || f.q);

export type AdminRecordFacts = { mode: BookingMode; district: string; categoryId: string };

export function matchesAdminFilters(record: AdminRecordFacts, f: Pick<Common, "mode" | "district" | "categoryId">): boolean {
  return (
    (!f.mode || record.mode === f.mode) &&
    (!f.district || record.district === f.district) &&
    (!f.categoryId || record.categoryId === f.categoryId)
  );
}
