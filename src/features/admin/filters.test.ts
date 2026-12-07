import { describe, expect, it } from "vitest";

import {
  hasNarrowingFilters,
  looksLikeId,
  matchesAdminFilters,
  matchesSearch,
  normalizeSearch,
  parseAdminJobFilters,
  parseAdminRequestFilters,
} from "./filters";

describe("parseAdminRequestFilters", () => {
  it("reads status, type, district, category and search", () => {
    expect(
      parseAdminRequestFilters({ status: "open", mode: "urgent", district: "Kandy", category: "plumbing", q: "  Leaking   TAP " }),
    ).toEqual({ status: "open", mode: "urgent", district: "Kandy", categoryId: "plumbing", q: "leaking tap", rawQ: "Leaking   TAP" });
  });

  it("ignores values it doesn't recognise", () => {
    expect(parseAdminRequestFilters({ status: "done", mode: "x", district: "Atlantis", category: "Not A Slug" })).toEqual({
      status: null,
      mode: null,
      district: null,
      categoryId: null,
      q: null,
      rawQ: null,
    });
  });
});

describe("parseAdminJobFilters", () => {
  it("reads the job group from the status tab", () => {
    expect(parseAdminJobFilters({ status: "active" }).group).toBe("active");
    expect(parseAdminJobFilters({ status: "en_route" }).group).toBeNull();
  });
});

describe("search", () => {
  it("normalises and caps the search text", () => {
    expect(normalizeSearch("   ")).toBeNull();
    expect(normalizeSearch("x".repeat(200))).toHaveLength(80);
  });

  it("needs every word somewhere in the record, in any order and case", () => {
    const fields = ["Kitchen tap leaking", "Leak repair", "Kandy", "Nimal Perera", null];
    expect(matchesSearch(fields, "perera tap")).toBe(true);
    expect(matchesSearch(fields, "perera roof")).toBe(false);
    expect(matchesSearch(fields, null)).toBe(true);
  });

  it("only tries a direct lookup for something shaped like a document id", () => {
    expect(looksLikeId("abc123xyz", "abc123XYZ")).toBe(true);
    expect(looksLikeId("tap leak", "tap leak")).toBe(false);
    expect(looksLikeId("ab", "ab")).toBe(false);
  });
});

describe("matchesAdminFilters", () => {
  const record = { mode: "quote_visit" as const, district: "Kandy", categoryId: "plumbing" };
  it("applies each set filter", () => {
    expect(matchesAdminFilters(record, { mode: null, district: null, categoryId: null })).toBe(true);
    expect(matchesAdminFilters(record, { mode: "quote_visit", district: "Kandy", categoryId: "plumbing" })).toBe(true);
    expect(matchesAdminFilters(record, { mode: "urgent", district: null, categoryId: null })).toBe(false);
    expect(matchesAdminFilters(record, { mode: null, district: "Galle", categoryId: null })).toBe(false);
  });

  it("knows when the list is narrowed beyond the status tab", () => {
    expect(hasNarrowingFilters(parseAdminRequestFilters({ status: "open" }))).toBe(false);
    expect(hasNarrowingFilters(parseAdminRequestFilters({ q: "tap" }))).toBe(true);
  });
});
