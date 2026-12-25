import { defaultLocale, type Locale } from "@/i18n/config";

import { addDays, colomboToday, isRealDate } from "./dates";
import { formatDate, formatHour, formatShortDay, formatStamp } from "./format";

/**
 * The dates a report covers. Days are Sri Lankan calendar days: the first one
 * counts from midnight in Colombo and the last one is included in full.
 */
export const rangePresets = ["today", "7d", "30d", "month", "last_month", "90d"] as const;
export type RangePreset = (typeof rangePresets)[number];

export const rangePresetLabels: Record<RangePreset, string> = {
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  month: "This month",
  last_month: "Last month",
  "90d": "Last 90 days",
};

export const DEFAULT_RANGE: RangePreset = "30d";
export const MAX_RANGE_DAYS = 366;

export type DateRange = {
  preset: RangePreset | "custom";
  /** YYYY-MM-DD in Asia/Colombo, both included. */
  from: string;
  to: string;
  start: Date;
  /** The moment the range is over: midnight after `to`. */
  end: Date;
  /** Why the dates in the URL weren't used, if they weren't. */
  problem: string | null;
};

/** Sri Lanka has no daylight saving, so midnight is always 18:30 UTC the day before. */
const midnight = (day: string) => new Date(`${day}T00:00:00+05:30`);
const make = (preset: DateRange["preset"], from: string, to: string, problem: string | null = null): DateRange => ({
  preset,
  from,
  to,
  start: midnight(from),
  end: midnight(addDays(to, 1)),
  problem,
});

function presetRange(preset: RangePreset, today: string, problem: string | null = null): DateRange {
  const firstOfMonth = `${today.slice(0, 7)}-01`;
  switch (preset) {
    case "today":
      return make(preset, today, today, problem);
    case "7d":
      return make(preset, addDays(today, -6), today, problem);
    case "30d":
      return make(preset, addDays(today, -29), today, problem);
    case "90d":
      return make(preset, addDays(today, -89), today, problem);
    case "month":
      return make(preset, firstOfMonth, today, problem);
    case "last_month": {
      const end = addDays(firstOfMonth, -1);
      return make(preset, `${end.slice(0, 7)}-01`, end, problem);
    }
  }
}

/** Two chosen dates, or what is wrong with them. */
export function customRange(from: string, to: string, today = colomboToday()): DateRange | { problem: string } {
  if (!isRealDate(from) || !isRealDate(to)) return { problem: "Choose both a start and an end date." };
  if (from > to) return { problem: "The start date must be before the end date." };
  if (from > today) return { problem: "Those dates are in the future." };
  if (addDays(from, MAX_RANGE_DAYS - 1) < to) return { problem: "Choose a year or less at a time." };
  return make("custom", from, to);
}

export type TrendStep = { start: Date; end: Date; label: string };

const HOUR = 3_600_000;

/** Cuts a range into at most `most` equal steps of whole days (three-hour steps for a single day), for a chart over time. */
export function trendSteps(range: Pick<DateRange, "start" | "end">, most = 15, locale: Locale = defaultLocale): TrendStep[] {
  const [start, end] = [range.start.getTime(), range.end.getTime()];
  const days = Math.round((end - start) / (24 * HOUR));
  const size = days <= 1 ? 3 * HOUR : Math.ceil(days / most) * 24 * HOUR;
  return Array.from({ length: Math.ceil((end - start) / size) }, (_, i) => {
    const from = new Date(start + i * size);
    const to = new Date(Math.min(end, from.getTime() + size));
    const last = new Date(to.getTime() - 1);
    const [first, final] = [from, last].map((d) => formatShortDay(colomboToday(d), locale));
    const label = days <= 1 ? formatHour(Number(formatStamp(from).slice(11, 13)), locale) : first === final ? first : `${first} – ${final}`;
    return { start: from, end: to, label };
  });
}

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || null;

/** The range a page's URL asks for. Dates that can't be used fall back to the default, and say so. */
export function parseDateRange(params: Params, now = new Date()): DateRange {
  const today = colomboToday(now);
  const from = one(params.from);
  const to = one(params.to);
  if (from || to) {
    const custom = customRange(from ?? "", to ?? "", today);
    return "start" in custom ? custom : presetRange(DEFAULT_RANGE, today, custom.problem);
  }
  const preset = one(params.range);
  return presetRange(rangePresets.find((p) => p === preset) ?? DEFAULT_RANGE, today);
}

/** "1 Dec 2026 to 24 Dec 2026", or one date for a single day. */
export function rangeText({ from, to }: Pick<DateRange, "from" | "to">, locale: Locale = defaultLocale): string {
  const day = (d: string) => formatDate(midnight(d).toISOString(), locale);
  return from === to ? day(from) : locale === "en" ? `${day(from)} to ${day(to)}` : `${day(from)} – ${day(to)}`;
}
