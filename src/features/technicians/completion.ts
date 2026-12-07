import type { Certification, Language, Weekday } from "./types";

/** The parts of a profile the technician fills in themselves (nothing admin- or system-set). */
export type CompletionInput = {
  photoURL: string | null;
  phoneNumber: string | null;
  bio: string;
  yearsOfExperience: number | null;
  city: string;
  categoryIds: readonly string[];
  serviceDistricts: readonly string[];
  languages: readonly Language[];
  workingDays: readonly Weekday[];
  workingHours: { start: string; end: string } | null;
  qualifications: string | null;
  certifications: readonly Certification[];
  documentCount: number;
};

export type CompletionItem = { key: string; label: string; done: boolean; href: string };

/**
 * A simple checklist, weighted equally, so the meter is easy to explain:
 * each item says exactly what is missing and where to fix it.
 */
export function profileCompletion(p: CompletionInput): { percent: number; items: CompletionItem[] } {
  const items: CompletionItem[] = [
    { key: "photo", label: "Profile photo", done: Boolean(p.photoURL), href: "/technician/profile#details" },
    { key: "contact", label: "Mobile number", done: Boolean(p.phoneNumber), href: "/technician/profile#details" },
    { key: "bio", label: "Biography (50+ characters)", done: p.bio.trim().length >= 50, href: "/technician/profile#about" },
    {
      key: "experience",
      label: "Years of experience and home town",
      done: p.yearsOfExperience !== null && p.city.trim().length >= 2,
      href: "/technician/profile#about",
    },
    { key: "languages", label: "Languages you speak", done: p.languages.length > 0, href: "/technician/profile#about" },
    {
      key: "services",
      label: "Service categories and districts",
      done: p.categoryIds.length > 0 && p.serviceDistricts.length > 0,
      href: "/technician/profile#services",
    },
    {
      key: "hours",
      label: "Working days and hours",
      done: p.workingDays.length > 0 && p.workingHours !== null,
      href: "/technician/calendar#hours",
    },
    {
      key: "credentials",
      label: "Qualifications, certifications or documents",
      done: Boolean(p.qualifications?.trim()) || p.certifications.length > 0 || p.documentCount > 0,
      href: "/technician/profile#credentials",
    },
  ];
  const done = items.filter((i) => i.done).length;
  return { percent: Math.round((done / items.length) * 100), items };
}
