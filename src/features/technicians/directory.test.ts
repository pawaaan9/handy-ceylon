import { describe, expect, it } from "vitest";

import {
  MAX_COMPARE,
  directoryContext,
  matchesDirectoryFilters,
  offersService,
  parseCompareIds,
  parseDirectoryFilters,
  worksOn,
  type DirectoryFacts,
  type DirectoryFilters,
} from "./directory";

const today = "2026-12-07"; // a Monday
const none: DirectoryFilters = { categoryId: null, serviceId: null, area: null, base: null, availability: null, date: null };

const tech: DirectoryFacts = {
  categoryIds: ["plumbing", "electrical"],
  servicesByCategory: { plumbing: ["leak-repair"], electrical: [] },
  serviceDistricts: ["Kandy", "Matale"],
  district: "Kandy",
  availability: "offline",
  workingDays: ["mon", "tue", "wed", "thu", "fri"],
  unavailableDates: ["2026-12-08"],
};

describe("parseDirectoryFilters", () => {
  it("reads every filter", () => {
    expect(
      parseDirectoryFilters(
        { category: "plumbing", service: "leak-repair", area: "Matale", base: "Kandy", availability: "online", date: "2026-12-10" },
        today,
      ),
    ).toEqual({
      categoryId: "plumbing",
      serviceId: "leak-repair",
      area: "Matale",
      base: "Kandy",
      availability: "online",
      date: "2026-12-10",
    });
  });

  it("ignores unknown districts, bad ids and a service without a category", () => {
    expect(parseDirectoryFilters({ area: "Atlantis", base: "<script>", category: "Bad Id!", service: "leak-repair" }, today)).toEqual(none);
  });

  it("only accepts real dates from today up to 60 days ahead", () => {
    expect(parseDirectoryFilters({ date: "2026-12-06" }, today).date).toBeNull();
    expect(parseDirectoryFilters({ date: "2026-02-30" }, today).date).toBeNull();
    expect(parseDirectoryFilters({ date: "2027-02-05" }, today).date).toBe("2027-02-05");
    expect(parseDirectoryFilters({ date: "2027-02-06" }, today).date).toBeNull();
  });
});

describe("worksOn", () => {
  it("follows the technician's own working days and days off", () => {
    expect(worksOn(tech, "2026-12-07")).toBe(true); // Monday
    expect(worksOn(tech, "2026-12-08")).toBe(false); // marked unavailable
    expect(worksOn(tech, "2026-12-12")).toBe(false); // Saturday
  });

  it("is unknown when no working days are set, rather than assuming", () => {
    expect(worksOn({ workingDays: [] }, "2026-12-07")).toBeNull();
    expect(worksOn({ workingDays: null }, "2026-12-07")).toBeNull();
  });
});

describe("offersService", () => {
  it("matches the chosen services, or every service in a category left open", () => {
    expect(offersService(tech, "plumbing", "leak-repair")).toBe(true);
    expect(offersService(tech, "plumbing", "drain-cleaning")).toBe(false);
    expect(offersService(tech, "electrical", "rewiring")).toBe(true);
    expect(offersService(tech, "roofing", null)).toBe(false);
  });
});

describe("matchesDirectoryFilters", () => {
  it("matches with no filters", () => {
    expect(matchesDirectoryFilters(tech, none)).toBe(true);
  });

  it("checks service, area served and base district", () => {
    expect(matchesDirectoryFilters(tech, { ...none, categoryId: "plumbing", serviceId: "leak-repair", area: "Matale" })).toBe(true);
    expect(matchesDirectoryFilters(tech, { ...none, area: "Colombo" })).toBe(false);
    expect(matchesDirectoryFilters(tech, { ...none, base: "Matale" })).toBe(false);
  });

  it("only shows someone as available when their own settings say so", () => {
    expect(matchesDirectoryFilters(tech, { ...none, availability: "online" })).toBe(false);
    expect(matchesDirectoryFilters({ ...tech, availability: "online" }, { ...none, availability: "online" })).toBe(true);
    expect(matchesDirectoryFilters(tech, { ...none, date: "2026-12-07" })).toBe(true);
    expect(matchesDirectoryFilters(tech, { ...none, date: "2026-12-08" })).toBe(false);
    expect(matchesDirectoryFilters({ ...tech, workingDays: [] }, { ...none, date: "2026-12-07" })).toBe(false);
  });
});

describe("parseCompareIds", () => {
  it("takes distinct, well-formed ids up to the limit", () => {
    expect(parseCompareIds({ id: ["a", "b", "a", "bad/id", "c", "d"] })).toEqual(["a", "b", "c"].slice(0, MAX_COMPARE));
    expect(parseCompareIds({ id: "solo" })).toEqual(["solo"]);
    expect(parseCompareIds({})).toEqual([]);
  });
});

describe("directoryContext", () => {
  it("keeps the customer's job details for the compare page", () => {
    expect(directoryContext({ ...none, categoryId: "plumbing", area: "Kandy", availability: "online" })).toEqual([
      ["category", "plumbing"],
      ["area", "Kandy"],
    ]);
  });
});
