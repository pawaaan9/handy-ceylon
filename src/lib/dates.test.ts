import { describe, expect, it } from "vitest";

import { partOfDay } from "./dates";

describe("partOfDay", () => {
  it("follows the clock in Sri Lanka, not the server's", () => {
    const at = (utc: string) => partOfDay(new Date(`2026-12-24T${utc}:00Z`));
    expect([at("23:29"), at("23:30"), at("06:29"), at("06:30"), at("10:30"), at("13:30"), at("18:30")]).toEqual(["night", "morning", "morning", "afternoon", "evening", "night", "night"]);
  });
});
