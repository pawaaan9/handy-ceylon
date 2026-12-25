import { describe, expect, it } from "vitest";

import data from "../../../scripts/data/service-catalogue.json";

import { searchCatalogue } from "./search";
import type { Catalogue } from "./types";

const catalogue = {
  categories: data.categories.map((c) => ({ ...c, imageURL: null, subcategories: c.subcategories ?? [] })),
  services: data.services.map((s) => ({ ...s, subcategoryId: null })),
} as unknown as Catalogue;
const found = (query: string, translate?: (text: string) => string) => searchCatalogue(catalogue, query, null, translate).map((m) => m.category.id);

describe("searching the services", () => {
  it("shows everything for an empty search", () => expect(found("  ")).toHaveLength(catalogue.categories.length));
  it("needs every word when something has them all", () => expect(found("washing machine")).toEqual(["appliance-repair"]));
  it("understands the example sentences on the home page", () => {
    expect(found("Kitchen tap is leaking")).toContain("plumbing");
    expect(found("No power in one room")).toContain("electrical");
    expect(found("AC is not cooling")).toContain("air-conditioning");
    expect(found("Washing machine won't spin")).toContain("appliance-repair");
    expect(found("Paint the living room")).toContain("painting");
  });
  it("finds nothing for words that mean nothing here", () => {
    expect(found("zebra")).toEqual([]);
    expect(found("zebra xylophone")).toEqual([]);
  });
  it("also searches in the visitor's language", () => {
    const sinhala = (text: string) => ({ Plumbing: "ජලනල කාර්මික", tap: "කරාම" })[text] ?? text;
    expect(found("කරාම", sinhala)).toEqual(["plumbing"]);
    expect(found("ජලනල", sinhala)).toEqual(["plumbing"]);
    expect(found("කරාම")).toEqual([]);
  });
});
