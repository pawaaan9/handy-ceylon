import { z } from "zod";

import { fullNameSchema, sriLankaMobileSchema } from "@/features/auth/schemas";
import { MAX_INSPECTION_FEE_LKR, districtSchema, wholeRupees } from "@/features/bookings/schemas";
import { catalogueSlugSchema } from "@/features/catalogue/types";
import { addDays, colomboToday, isRealDate } from "@/lib/dates";

import {
  MAX_CERTIFICATIONS,
  MAX_PROFILE_DOCUMENTS,
  MAX_TIME_OFF_DATES,
  MAX_TRAVEL_RADIUS_KM,
  languages,
  weekdays,
} from "./types";

export const MAX_APPLICATION_DOCUMENTS = 5;
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const ALLOWED_DOCUMENT_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

/** "PPR pipes, DB boards" → unique, trimmed skills. */
const skillsSchema = z
  .string()
  .trim()
  .min(2, "List at least one skill")
  .max(500)
  .transform((value) => [...new Set(value.split(/[,\n]/).map((s) => s.trim()).filter(Boolean))])
  .pipe(
    z
      .array(z.string().min(2, "Each skill needs at least 2 characters").max(60))
      .min(1, "List at least one skill")
      .max(20, "List up to 20 skills"),
  );

const introductionSchema = z
  .string()
  .trim()
  .min(50, "Write at least 50 characters about your experience")
  .max(1000, "Keep your introduction under 1000 characters");

const yearsSchema = z.preprocess(
  // An empty box would otherwise count as 0 years.
  (value) => (typeof value === "string" && !value.trim() ? undefined : value),
  z.coerce
    .number<string | number>({ error: "Enter your years of experience" })
    .int("Use whole years")
    .min(0, "Cannot be negative")
    .max(60, "Enter 60 or fewer"),
);

export const technicianApplicationSchema = z.object({
  fullName: fullNameSchema,
  phoneNumber: sriLankaMobileSchema,
  professionalIntroduction: introductionSchema,
  yearsOfExperience: yearsSchema,
  serviceCategoryIds: z
    .array(catalogueSlugSchema)
    .min(1, "Choose at least one service")
    .max(8, "Choose up to 8 services"),
  skills: skillsSchema,
  qualifications: z.string().trim().max(1000, "Keep this under 1000 characters").optional(),
  serviceAreas: z.array(districtSchema).min(1, "Choose at least one district").max(25),
  district: districtSchema,
  city: z.string().trim().min(2, "Enter your city or town").max(60),
  qualificationDocumentPaths: z.array(z.string().min(1).max(300)).max(MAX_APPLICATION_DOCUMENTS),
});
export type TechnicianApplicationFormValues = z.input<typeof technicianApplicationSchema>;
export type TechnicianApplicationInput = z.output<typeof technicianApplicationSchema>;

export const reviewApplicationSchema = z
  .object({
    applicantUid: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, "Invalid application"),
    decision: z.enum(["under_review", "info_requested", "approved", "rejected"]),
    /** Which submission the administrator was looking at. */
    submission: z.coerce.number().int().min(1).optional(),
    /** What was checked before approving. Kept in the audit log; the applicant doesn't see it. */
    approvalNote: z.string().trim().max(500, "Keep the note under 500 characters").optional(),
    rejectionReason: z.string().trim().max(500).optional(),
    /** What the applicant should add or correct (decision "info_requested"). */
    requestedInformation: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.decision !== "rejected" || (v.rejectionReason?.length ?? 0) >= 10, {
    message: "Explain the reason in at least 10 characters so the applicant can fix it",
    path: ["rejectionReason"],
  })
  .refine((v) => v.decision !== "info_requested" || (v.requestedInformation?.length ?? 0) >= 10, {
    message: "Say which documents or details you need, in at least 10 characters",
    path: ["requestedInformation"],
  })
  .refine((v) => v.decision !== "approved" || (v.approvalNote?.length ?? 0) >= 10, {
    message: "Note what you checked, in at least 10 characters",
    path: ["approvalNote"],
  });
export type ReviewApplicationInput = z.output<typeof reviewApplicationSchema>;

// ── Technician profile (Phase 7) ────────────────────────────────────────────
// Every schema lists only what the technician may change. Verification
// status, role, ratings, job counts and approval details are never accepted.

const blankToNull = (v: unknown) => (v === "" || v === undefined ? null : v);

/** Personal and contact details shown on the profile. Email changes go through Firebase Auth. */
export const technicianContactSchema = z.object({
  fullName: fullNameSchema,
  phoneNumber: sriLankaMobileSchema,
});
export type TechnicianContactFormValues = z.input<typeof technicianContactSchema>;
export type TechnicianContactInput = z.output<typeof technicianContactSchema>;

export const technicianAboutSchema = z.object({
  bio: introductionSchema,
  yearsOfExperience: yearsSchema,
  district: districtSchema,
  city: z.string().trim().min(2, "Enter your city or town").max(60),
  languages: z.array(z.enum(languages)).min(1, "Choose at least one language").max(languages.length),
  skills: skillsSchema,
});
export type TechnicianAboutFormValues = z.input<typeof technicianAboutSchema>;
export type TechnicianAboutInput = z.output<typeof technicianAboutSchema>;

export const technicianServicesSchema = z.object({
  categoryIds: z
    .array(catalogueSlugSchema)
    .min(1, "Choose at least one service category")
    .max(8, "Choose up to 8 categories"),
  /** Specific services; none chosen in a category means every service in it. */
  serviceIds: z.array(catalogueSlugSchema).max(80, "Choose up to 80 services"),
  serviceDistricts: z.array(districtSchema).min(1, "Choose at least one district").max(25),
  travelRadiusKm: z.preprocess(
    blankToNull,
    z
      .coerce.number<string | number>({ error: "Enter a distance in kilometres" })
      .int("Use whole kilometres")
      .min(1, "At least 1 km")
      .max(MAX_TRAVEL_RADIUS_KM, `${MAX_TRAVEL_RADIUS_KM} km or less`)
      .nullable(),
  ),
  baseVisitFeeLkr: z.preprocess(blankToNull, wholeRupees("a visit fee", MAX_INSPECTION_FEE_LKR).nullable()),
});
export type TechnicianServicesFormValues = z.input<typeof technicianServicesSchema>;
export type TechnicianServicesInput = z.output<typeof technicianServicesSchema>;

const certificationSchema = z.object({
  name: z.string().trim().min(2, "Name the certificate").max(120, "Keep it under 120 characters"),
  issuer: z.preprocess(blankToNull, z.string().trim().max(120, "Keep it under 120 characters").nullable()),
  year: z.preprocess(
    blankToNull,
    z
      .coerce.number<string | number>({ error: "Enter a year" })
      .int("Enter a year")
      .min(1950, "Enter a year after 1950")
      .max(new Date().getFullYear(), "The year can't be in the future")
      .nullable(),
  ),
});

export const technicianCredentialsSchema = z.object({
  qualifications: z.preprocess(blankToNull, z.string().trim().max(1000, "Keep this under 1000 characters").nullable()),
  certifications: z.array(certificationSchema).max(MAX_CERTIFICATIONS, `Add up to ${MAX_CERTIFICATIONS} certifications`),
});
export type TechnicianCredentialsFormValues = z.input<typeof technicianCredentialsSchema>;
export type TechnicianCredentialsInput = z.output<typeof technicianCredentialsSchema>;

const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 08:00");

export const technicianScheduleSchema = z
  .object({
    workingDays: z.array(z.enum(weekdays)).min(1, "Choose at least one working day").max(7),
    workingHours: z.object({ start: timeOfDay, end: timeOfDay }),
    unavailableDates: z
      .array(z.string().refine(isRealDate, "Choose a real date"))
      .max(MAX_TIME_OFF_DATES, `Add up to ${MAX_TIME_OFF_DATES} days off`),
  })
  .superRefine((v, ctx) => {
    const [sh, sm] = v.workingHours.start.split(":").map(Number);
    const [eh, em] = v.workingHours.end.split(":").map(Number);
    if (eh * 60 + em - (sh * 60 + sm) < 60) {
      ctx.addIssue({ code: "custom", path: ["workingHours", "end"], message: "Finish at least an hour after you start" });
    }
    const today = colomboToday();
    const last = addDays(today, 365);
    v.unavailableDates.forEach((date, i) => {
      if (date < today || date > last) {
        ctx.addIssue({ code: "custom", path: ["unavailableDates", i], message: "Choose a date in the next 12 months" });
      }
    });
  })
  .transform((v) => ({
    ...v,
    workingDays: weekdays.filter((d) => v.workingDays.includes(d)),
    unavailableDates: [...new Set(v.unavailableDates)].sort(),
  }));
export type TechnicianScheduleFormValues = z.input<typeof technicianScheduleSchema>;
export type TechnicianScheduleInput = z.output<typeof technicianScheduleSchema>;

const documentPath = z.string().min(1).max(300);
export const addTechnicianDocumentsSchema = z.object({
  paths: z.array(documentPath).min(1).max(MAX_PROFILE_DOCUMENTS),
});
export const documentOnlySchema = z.object({ path: documentPath });

// ── Admin: technician account control ───────────────────────────────────────

const technicianUid = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, "Invalid technician");

export const suspendTechnicianSchema = z.object({
  technicianUid,
  reason: z
    .string()
    .trim()
    .min(10, "Explain the suspension in at least 10 characters")
    .max(500, "Keep the reason under 500 characters"),
});
export type SuspendTechnicianInput = z.output<typeof suspendTechnicianSchema>;

export const reinstateTechnicianSchema = z.object({
  technicianUid,
  reason: z
    .string()
    .trim()
    .min(10, "Explain why in at least 10 characters")
    .max(500, "Keep the reason under 500 characters"),
});
export type ReinstateTechnicianInput = z.output<typeof reinstateTechnicianSchema>;
