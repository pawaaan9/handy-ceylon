import type { Transition } from "@/lib/state-machine";

export const technicianApplicationStatuses = [
  "pending", // submitted, waiting for an administrator
  "under_review", // an administrator is checking documents / references
  "info_requested", // an administrator asked for more documents or details
  "approved", // technician role granted
  "rejected", // applicant may correct and resubmit
] as const;
export type TechnicianApplicationStatus = (typeof technicianApplicationStatuses)[number];

/**
 * Only administrators decide; applicants may only resubmit after rejection or
 * when asked for more documents. Approval is final here — suspensions are
 * handled on the technician profile.
 */
export const applicationTransitions: readonly Transition<TechnicianApplicationStatus>[] = [
  { from: "pending", to: "under_review", actors: ["admin"] },
  { from: "pending", to: "info_requested", actors: ["admin"] },
  { from: "pending", to: "approved", actors: ["admin"] },
  { from: "pending", to: "rejected", actors: ["admin"] },
  { from: "under_review", to: "info_requested", actors: ["admin"] },
  { from: "under_review", to: "approved", actors: ["admin"] },
  { from: "under_review", to: "rejected", actors: ["admin"] },
  { from: "info_requested", to: "rejected", actors: ["admin"] },
  { from: "info_requested", to: "pending", actors: ["applicant"] },
  { from: "rejected", to: "pending", actors: ["applicant"] },
];

/** Statuses from which the applicant may edit and resubmit their application. */
export const resubmittableStatuses: readonly TechnicianApplicationStatus[] = ["rejected", "info_requested"];

export const applicationStatusLabels: Record<TechnicianApplicationStatus, string> = {
  pending: "Pending review",
  under_review: "Under review",
  info_requested: "Documents requested",
  approved: "Approved",
  rejected: "Not approved",
};

// ── Technician profile ──────────────────────────────────────────────────────

/** Set only by administrators: approval creates the profile, suspension pauses it. */
export const verificationStatuses = ["approved", "suspended"] as const;
export type VerificationStatus = (typeof verificationStatuses)[number];

export const verificationStatusLabels: Record<VerificationStatus, string> = {
  approved: "Verified",
  suspended: "Suspended",
};

export const weekdays = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof weekdays)[number];

export const weekdayLabels: Record<Weekday, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};
export const shortWeekdayLabels: Record<Weekday, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

export const languages = ["sinhala", "tamil", "english"] as const;
export type Language = (typeof languages)[number];

export const languageLabels: Record<Language, string> = {
  sinhala: "Sinhala",
  tamil: "Tamil",
  english: "English",
};

export type Certification = { name: string; issuer: string | null; year: number | null };

export const MAX_PROFILE_DOCUMENTS = 10;
export const MAX_CERTIFICATIONS = 10;
export const MAX_TIME_OFF_DATES = 60;
export const MAX_TRAVEL_RADIUS_KM = 200;
