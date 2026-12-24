import { siteConfig } from "@/config/site";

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

const dateTimeFormatter = new Intl.DateTimeFormat(siteConfig.locale, {
  timeZone: siteConfig.timeZone,
  dateStyle: "medium",
  timeStyle: "short",
});

/** Formats in Asia/Colombo regardless of the server or browser time zone. */
export function formatDateTime(date: Date): string {
  return dateTimeFormatter.format(date);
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

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat(siteConfig.locale, {
    timeZone: siteConfig.timeZone,
    dateStyle: "medium",
  }).format(new Date(iso));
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
