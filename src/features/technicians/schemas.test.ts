import { describe, expect, it } from "vitest";

import { addDays, colomboToday } from "@/lib/dates";
import { canTransition } from "@/lib/state-machine";

import {
  reinstateTechnicianSchema,
  reviewApplicationSchema,
  suspendTechnicianSchema,
  technicianAboutSchema,
  technicianCredentialsSchema,
  technicianScheduleSchema,
  technicianServicesSchema,
} from "./schemas";
import { applicationTransitions } from "./types";

const issues = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((i) => i.path.join(".")) ?? [];

describe("application transitions", () => {
  it("let admins ask for more documents, and the applicant resubmit", () => {
    expect(canTransition(applicationTransitions, "pending", "info_requested", "admin")).toBe(true);
    expect(canTransition(applicationTransitions, "under_review", "info_requested", "admin")).toBe(true);
    expect(canTransition(applicationTransitions, "info_requested", "pending", "applicant")).toBe(true);
  });

  it("never let an applicant approve themselves or skip review", () => {
    expect(canTransition(applicationTransitions, "info_requested", "approved", "applicant")).toBe(false);
    expect(canTransition(applicationTransitions, "pending", "approved", "applicant")).toBe(false);
    expect(canTransition(applicationTransitions, "rejected", "approved", "admin")).toBe(false);
    expect(canTransition(applicationTransitions, "info_requested", "approved", "admin")).toBe(false);
  });
});

describe("reviewApplicationSchema", () => {
  it("requires a concrete request when asking for documents", () => {
    const base = { applicantUid: "pat", decision: "info_requested" };
    expect(issues(reviewApplicationSchema.safeParse(base))).toEqual(["requestedInformation"]);
    expect(issues(reviewApplicationSchema.safeParse({ ...base, requestedInformation: "more" }))).toEqual([
      "requestedInformation",
    ]);
    expect(reviewApplicationSchema.safeParse({ ...base, requestedInformation: "Upload your NVQ certificate" }).success).toBe(
      true,
    );
  });
});

describe("decisions about technicians", () => {
  it("need a note of what was checked before approving", () => {
    const base = { applicantUid: "pat", decision: "approved" };
    expect(issues(reviewApplicationSchema.safeParse(base))).toEqual(["approvalNote"]);
    expect(reviewApplicationSchema.safeParse({ ...base, approvalNote: "Certificate and identity checked" }).success).toBe(true);
  });

  it("need a reason to bring someone back, as well as to suspend them", () => {
    expect(issues(reinstateTechnicianSchema.safeParse({ technicianUid: "tom" }))).toEqual(["reason"]);
    expect(reinstateTechnicianSchema.safeParse({ technicianUid: "tom", reason: "The council confirmed the licence" }).success).toBe(true);
  });
});

describe("technicianAboutSchema", () => {
  const about = {
    bio: "I have fixed leaking pipes and installed water heaters across Kandy for ten years.",
    yearsOfExperience: "10",
    district: "Kandy",
    city: "Kandy",
    languages: ["sinhala"],
    skills: "PPR pipes, water heaters, PPR pipes",
  };

  it("parses the form and drops duplicate skills", () => {
    const parsed = technicianAboutSchema.parse(about);
    expect(parsed.yearsOfExperience).toBe(10);
    expect(parsed.skills).toEqual(["PPR pipes", "water heaters"]);
  });

  it("asks for the years of experience instead of counting an empty box as none", () => {
    const years = (yearsOfExperience: unknown) => {
      const result = technicianAboutSchema.safeParse({ ...about, yearsOfExperience });
      return result.success ? result.data.yearsOfExperience : result.error.issues[0].message;
    };
    for (const blank of ["", "  ", undefined, "ten"]) expect(years(blank)).toBe("Enter your years of experience");
    expect([years("0"), years(7), years("1.5"), years("61")]).toEqual([0, 7, "Use whole years", "Enter 60 or fewer"]);
  });

  it("needs at least one language and a real biography", () => {
    expect(issues(technicianAboutSchema.safeParse({ ...about, languages: [], bio: "Plumber" })).sort()).toEqual([
      "bio",
      "languages",
    ]);
  });

  it("ignores fields a technician must never set themselves", () => {
    const parsed = technicianAboutSchema.parse({
      ...about,
      verificationStatus: "approved",
      role: "admin",
      ratingAverage: 5,
      completedJobs: 99,
    }) as Record<string, unknown>;
    expect(parsed).not.toHaveProperty("verificationStatus");
    expect(parsed).not.toHaveProperty("role");
    expect(parsed).not.toHaveProperty("ratingAverage");
    expect(parsed).not.toHaveProperty("completedJobs");
  });
});

describe("technicianServicesSchema", () => {
  const services = {
    categoryIds: ["plumbing"],
    serviceIds: [],
    serviceDistricts: ["Kandy"],
    travelRadiusKm: "",
    baseVisitFeeLkr: "",
  };

  it("treats a blank radius and fee as not set", () => {
    expect(technicianServicesSchema.parse(services)).toMatchObject({ travelRadiusKm: null, baseVisitFeeLkr: null });
    expect(technicianServicesSchema.parse({ ...services, travelRadiusKm: "25", baseVisitFeeLkr: "1500" })).toMatchObject({
      travelRadiusKm: 25,
      baseVisitFeeLkr: 1500,
    });
  });

  it("rejects cents, negative fees, huge radii and empty coverage", () => {
    expect(issues(technicianServicesSchema.safeParse({ ...services, baseVisitFeeLkr: "1500.50" }))).toEqual(["baseVisitFeeLkr"]);
    expect(issues(technicianServicesSchema.safeParse({ ...services, baseVisitFeeLkr: -1 }))).toEqual(["baseVisitFeeLkr"]);
    expect(issues(technicianServicesSchema.safeParse({ ...services, travelRadiusKm: 500 }))).toEqual(["travelRadiusKm"]);
    expect(issues(technicianServicesSchema.safeParse({ ...services, categoryIds: [], serviceDistricts: [] })).sort()).toEqual([
      "categoryIds",
      "serviceDistricts",
    ]);
  });
});

describe("technicianCredentialsSchema", () => {
  it("stores blank optional fields as null", () => {
    expect(
      technicianCredentialsSchema.parse({
        qualifications: "",
        certifications: [{ name: "NVQ Level 4", issuer: "", year: "2019" }],
      }),
    ).toEqual({ qualifications: null, certifications: [{ name: "NVQ Level 4", issuer: null, year: 2019 }] });
  });

  it("rejects a certificate from the future", () => {
    const nextYear = new Date().getFullYear() + 1;
    expect(
      issues(technicianCredentialsSchema.safeParse({ qualifications: null, certifications: [{ name: "NVQ", year: nextYear }] })),
    ).toEqual(["certifications.0.year"]);
  });
});

describe("technicianScheduleSchema", () => {
  const today = colomboToday();
  const schedule = {
    workingDays: ["fri", "mon", "wed"],
    workingHours: { start: "08:00", end: "17:00" },
    unavailableDates: [addDays(today, 3), addDays(today, 1), addDays(today, 3)],
  };

  it("orders working days and days off, dropping duplicates", () => {
    expect(technicianScheduleSchema.parse(schedule)).toEqual({
      workingDays: ["mon", "wed", "fri"],
      workingHours: { start: "08:00", end: "17:00" },
      unavailableDates: [addDays(today, 1), addDays(today, 3)],
    });
  });

  it("needs at least an hour of work, ending after it starts", () => {
    expect(issues(technicianScheduleSchema.safeParse({ ...schedule, workingHours: { start: "17:00", end: "08:00" } }))).toEqual([
      "workingHours.end",
    ]);
    expect(issues(technicianScheduleSchema.safeParse({ ...schedule, workingHours: { start: "08:00", end: "08:30" } }))).toEqual([
      "workingHours.end",
    ]);
    expect(issues(technicianScheduleSchema.safeParse({ ...schedule, workingHours: { start: "8am", end: "17:00" } }))).toEqual([
      "workingHours.start",
    ]);
  });

  it("only takes days off from today to a year ahead, and real dates", () => {
    expect(issues(technicianScheduleSchema.safeParse({ ...schedule, unavailableDates: [addDays(today, -1)] }))).toEqual([
      "unavailableDates.0",
    ]);
    expect(issues(technicianScheduleSchema.safeParse({ ...schedule, unavailableDates: [addDays(today, 400)] }))).toEqual([
      "unavailableDates.0",
    ]);
    expect(issues(technicianScheduleSchema.safeParse({ ...schedule, unavailableDates: ["2030-02-30"] }))).toContain(
      "unavailableDates.0",
    );
  });

  it("needs at least one working day", () => {
    expect(issues(technicianScheduleSchema.safeParse({ ...schedule, workingDays: [] }))).toEqual(["workingDays"]);
  });
});

describe("suspendTechnicianSchema", () => {
  it("needs a reason the technician can understand", () => {
    expect(issues(suspendTechnicianSchema.safeParse({ technicianUid: "tom", reason: "bad" }))).toEqual(["reason"]);
    expect(
      suspendTechnicianSchema.safeParse({ technicianUid: "tom", reason: "Repeated no-shows reported by customers" }).success,
    ).toBe(true);
    expect(issues(suspendTechnicianSchema.safeParse({ technicianUid: "../admins/x", reason: "Repeated no-shows" }))).toEqual([
      "technicianUid",
    ]);
  });
});
