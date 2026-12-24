import { describe, expect, it } from "vitest";

import { filterHref, pageLinks, pageNumber, parsePageRequest } from "./pagination";

describe("parsePageRequest", () => {
  it("starts at the first page without a cursor", () => {
    expect(parsePageRequest({})).toEqual({ after: null, trail: [] });
  });

  it("reads the cursor and the trail of earlier cursors", () => {
    expect(parsePageRequest({ after: "c3", trail: "c1.c2" })).toEqual({ after: "c3", trail: ["c1", "c2"] });
  });

  it("treats a malformed cursor as the first page", () => {
    expect(parsePageRequest({ after: "../etc/passwd" })).toEqual({ after: null, trail: [] });
    expect(parsePageRequest({ after: "job~entry~more" })).toEqual({ after: null, trail: [] });
    expect(parsePageRequest({ after: "job1~payment_9" })).toEqual({ after: "job1~payment_9", trail: [] });
    expect(parsePageRequest({ after: "x".repeat(200) })).toEqual({ after: null, trail: [] });
  });

  it("drops malformed trail entries and ignores a trail without a cursor", () => {
    expect(parsePageRequest({ after: "c3", trail: "c1.bad/one.c2" }).trail).toEqual(["c1", "c2"]);
    expect(parsePageRequest({ trail: "c1.c2" })).toEqual({ after: null, trail: [] });
  });

  it("uses the first value when a parameter repeats", () => {
    expect(parsePageRequest({ after: ["c1", "c2"] }).after).toBe("c1");
  });

  it("caps the trail length", () => {
    const trail = Array.from({ length: 80 }, (_, i) => `c${i}`).join(".");
    expect(parsePageRequest({ after: "x", trail }).trail).toHaveLength(50);
  });
});

describe("pageNumber", () => {
  it("counts from one", () => {
    expect(pageNumber({ after: null, trail: [] })).toBe(1);
    expect(pageNumber({ after: "c1", trail: [] })).toBe(2);
    expect(pageNumber({ after: "c3", trail: ["c1", "c2"] })).toBe(4);
  });
});

describe("pageLinks", () => {
  const params = { status: "active", after: "c2", trail: "c1" };

  it("has no previous link on the first page", () => {
    expect(pageLinks("/x", {}, { after: null, trail: [] }, "c1")).toEqual({ previous: null, next: "/x?after=c1" });
  });

  it("goes back to the first page from page two", () => {
    expect(pageLinks("/x", { after: "c1" }, { after: "c1", trail: [] }, null)).toEqual({ previous: "/x", next: null });
  });

  it("keeps filters and the trail in both directions", () => {
    const links = pageLinks("/x", params, { after: "c2", trail: ["c1"] }, "c3");
    expect(links.previous).toBe("/x?status=active&after=c1");
    expect(links.next).toBe("/x?status=active&after=c3&trail=c1.c2");
  });

  it("has no next link on the last page", () => {
    expect(pageLinks("/x", {}, { after: null, trail: [] }, null)).toEqual({ previous: null, next: null });
  });
});

describe("filterHref", () => {
  it("changes a filter and returns to the first page", () => {
    expect(filterHref("/x", { status: "active", after: "c2", trail: "c1", q: "tap" }, { status: "completed" })).toBe(
      "/x?status=completed&q=tap",
    );
  });

  it("removes a filter set to null", () => {
    expect(filterHref("/x", { status: "active" }, { status: null })).toBe("/x");
  });
});
