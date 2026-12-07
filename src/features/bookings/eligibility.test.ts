import { describe, expect, it } from "vitest";

import type { TechnicianDoc } from "@/lib/firestore/models";

import { accountReadiness, serviceCoverage, technicianEligibility, technicianReadiness } from "./eligibility";

const approved = {
  accountStatus: "active" as const,
  verificationStatus: "approved" as const,
  availability: "online" as const,
  categoryIds: ["plumbing", "electrical"],
  serviceDistricts: ["Kandy", "Colombo"] as TechnicianDoc["serviceDistricts"],
};

const request = {
  customerId: "alice",
  categoryId: "plumbing",
  serviceId: "leak-repair",
  district: "Kandy" as const,
  mode: "urgent" as const,
};

describe("accountReadiness", () => {
  it("accepts only an approved, active account", () => {
    expect(accountReadiness(approved)).toEqual({ eligible: true });
    expect(accountReadiness({ ...approved, accountStatus: "suspended" })).toMatchObject({ eligible: false });
  });

  it("tells a suspended technician why, and who to contact", () => {
    const result = accountReadiness({ ...approved, verificationStatus: "suspended" });
    expect(result).toMatchObject({ eligible: false });
    expect(!result.eligible && result.reason).toMatch(/suspended/);
    expect(!result.eligible && result.reason).toMatch(/support/);
  });
});

describe("technicianReadiness", () => {
  it("needs the technician online for urgent work — never assumed", () => {
    expect(technicianReadiness(approved)).toEqual({ eligible: true });
    expect(technicianReadiness({ ...approved, availability: "offline" })).toEqual({
      eligible: false,
      reason: "Go online to accept urgent requests.",
    });
  });

  it("checks the account before availability", () => {
    const result = technicianReadiness({ ...approved, verificationStatus: "suspended" });
    expect(!result.eligible && result.reason).toMatch(/suspended/);
  });
});

describe("serviceCoverage", () => {
  it("matches the request's category", () => {
    expect(serviceCoverage(approved, request)).toEqual({ eligible: true });
    expect(serviceCoverage(approved, { ...request, categoryId: "painting" })).toMatchObject({ eligible: false });
  });

  it("treats a category with no specific services chosen as covering all of it", () => {
    expect(serviceCoverage({ ...approved, servicesByCategory: {} }, request)).toEqual({ eligible: true });
    expect(serviceCoverage({ ...approved, servicesByCategory: { plumbing: [] } }, request)).toEqual({ eligible: true });
  });

  it("respects the specific services chosen in a category", () => {
    const narrowed = { ...approved, servicesByCategory: { plumbing: ["water-heater"] } };
    expect(serviceCoverage(narrowed, request)).toEqual({
      eligible: false,
      reason: "This request is for a service you don't offer.",
    });
    expect(serviceCoverage(narrowed, { ...request, serviceId: "water-heater" })).toEqual({ eligible: true });
    // Narrowing plumbing doesn't affect electrical.
    expect(serviceCoverage(narrowed, { ...request, categoryId: "electrical", serviceId: "wiring" })).toEqual({
      eligible: true,
    });
  });
});

describe("technicianEligibility", () => {
  it("accepts an approved technician covering the category and district", () => {
    expect(technicianEligibility("tom", approved, request)).toEqual({ eligible: true });
  });

  it("rejects pending, rejected or suspended accounts whatever they cover", () => {
    expect(technicianEligibility("tom", { ...approved, verificationStatus: "suspended" }, request)).toMatchObject({
      eligible: false,
    });
    expect(
      technicianEligibility("tom", { ...approved, verificationStatus: "suspended" }, { ...request, mode: "quote_visit" }),
    ).toMatchObject({ eligible: false });
  });

  it("rejects districts outside the technician's areas and their own requests", () => {
    expect(technicianEligibility("tom", approved, { ...request, district: "Galle" })).toEqual({
      eligible: false,
      reason: "This request is outside the districts you cover.",
    });
    expect(technicianEligibility("alice", approved, request)).toEqual({
      eligible: false,
      reason: "You can't accept your own request.",
    });
  });

  it("doesn't need the technician online for quotations", () => {
    const offline = { ...approved, availability: "offline" as const };
    expect(technicianEligibility("tom", offline, request)).toMatchObject({ eligible: false });
    expect(technicianEligibility("tom", offline, { ...request, mode: "quote_visit" })).toEqual({ eligible: true });
    expect(technicianEligibility("tom", offline, { ...request, mode: "quote_online" })).toEqual({ eligible: true });
  });
});
