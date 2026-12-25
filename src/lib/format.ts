import { siteConfig } from "@/config/site";
import { defaultLocale, type Locale } from "@/i18n/config";

/**
 * Money is stored as whole LKR integers (never floats), which is how
 * home-service prices are quoted in Sri Lanka.
 */
const lkrFormatter = new Intl.NumberFormat(siteConfig.locale, {
  style: "currency",
  currency: siteConfig.currency,
  maximumFractionDigits: 0,
});

export function formatLkr(rupees: number): string {
  return lkrFormatter.format(rupees);
}

const dateTimeFormatter = new Intl.DateTimeFormat(siteConfig.locale, { timeZone: siteConfig.timeZone, dateStyle: "medium", timeStyle: "short" });
const dateFormatter = new Intl.DateTimeFormat(siteConfig.locale, { timeZone: siteConfig.timeZone, dateStyle: "medium" });

/** Not left to Intl: browsers don't all know Sinhala, and the server and the browser have to agree. */
const months: Record<Exclude<Locale, "en">, readonly string[]> = {
  si: ["ජනවාරි", "පෙබරවාරි", "මාර්තු", "අප්‍රේල්", "මැයි", "ජූනි", "ජූලි", "අගෝස්තු", "සැප්තැම්බර්", "ඔක්තෝබර්", "නොවැම්බර්", "දෙසැම්බර්"],
  ta: ["ஜனவரி", "பெப்ரவரி", "மார்ச்", "ஏப்ரல்", "மே", "ஜூன்", "ஜூலை", "ஓகஸ்ட்", "செப்டெம்பர்", "ஒக்டோபர்", "நவம்பர்", "டிசம்பர்"],
};
export const englishMonths = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const halves = { si: ["පෙ.ව.", "ප.ව."], ta: ["மு.ப.", "பி.ப."] } as const;

/** "Dec", for a calendar day (YYYY-MM-DD). */
export const monthName = (day: string, locale: Locale = defaultLocale): string =>
  (locale === "en" ? englishMonths : months[locale])[Number(day.slice(5, 7)) - 1];

/** "Dec 24", for a calendar day (YYYY-MM-DD). */
export const formatShortDay = (day: string, locale: Locale = defaultLocale): string =>
  locale === "ta" ? `${Number(day.slice(8))} ${monthName(day, locale)}` : `${monthName(day, locale)} ${Number(day.slice(8))}`;

/** "2 PM" */
export function formatHour(hour: number, locale: Locale = defaultLocale): string {
  const twelve = hour % 12 || 12;
  return locale === "en" ? `${twelve} ${hour < 12 ? "AM" : "PM"}` : `${halves[locale][hour < 12 ? 0 : 1]} ${twelve}`;
}

/** Formats in Asia/Colombo regardless of the server or browser time zone. */
export function formatDateTime(date: Date, locale: Locale = defaultLocale): string {
  if (locale === "en") return dateTimeFormatter.format(date);
  const [hour, minute] = formatStamp(date).slice(11).split(":");
  return `${formatDate(date.toISOString(), locale)}, ${halves[locale][Number(hour) < 12 ? 0 : 1]} ${Number(hour) % 12 || 12}:${minute}`;
}

/** +94771234567 → 077 123 4567 for display and editing. */
export function formatLocalMobile(e164: string | null | undefined): string {
  if (!e164) return "";
  const digits = e164.replace(/\D/g, "").slice(-9);
  if (digits.length !== 9) return e164;
  return `0${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5)}`;
}

/** +94771234567 → 077 ••• ••67: enough to recognise a number, not to use it. */
export function maskMobile(e164: string | null | undefined): string | null {
  const shown = formatLocalMobile(e164);
  return shown ? `${shown.slice(0, 3)} ••• ••${shown.slice(-2)}` : null;
}

/** nimal@example.com → n•••@example.com */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const at = email.lastIndexOf("@");
  return at > 0 ? `${email[0]}•••${email.slice(at)}` : "•••";
}

export function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?"
  );
}

export function formatDate(iso: string, locale: Locale = defaultLocale): string {
  if (locale === "en") return dateFormatter.format(new Date(iso));
  const day = formatStamp(new Date(iso)).slice(0, 10);
  return locale === "si" ? `${day.slice(0, 4)} ${formatShortDay(day, locale)}` : `${formatShortDay(day, locale)} ${day.slice(0, 4)}`;
}

const stampFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: siteConfig.timeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "2026-12-24 14:05" in Sri Lanka, which spreadsheets sort and read as a date. */
export const formatStamp = (date: Date): string => stampFormatter.format(date).replace(", ", " ");
