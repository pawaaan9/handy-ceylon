import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";

import { preferredLocale, splitLocale } from "./config";
import { translatorFor } from "./dictionaries";
import { createTranslator, english } from "./translate";

const t = createTranslator("si", {
  "Hello {name}": "ආයුබෝවන් {name}",
  "{n} job": "වැඩ {n}",
  "{n} jobs": "වැඩ {n}ක්",
  "Read the <a>terms</a>": "<a>නියම</a> කියවන්න",
  "Paid in full": "ගෙවා ඇත",
  "Morning (8am – 12pm)": "උදේ",
  "{1}: {2} left to pay.": "{1}: තව {2}.",
  "Visit on {1}": "{1} දින පැමිණීම",
  "This job is now {1}.": "වැඩය දැන් {1}.",
});

describe("translating", () => {
  it("fills in blanks, and shows English for what has no translation yet", () => {
    expect(t("Hello {name}", { name: "Nimal" })).toBe("ආයුබෝවන් Nimal");
    expect(t("New text {x}", { x: 1 })).toBe("New text 1");
    expect([t.n(1, "{n} job", "{n} jobs"), t.n(3, "{n} job", "{n} jobs")]).toEqual(["වැඩ 1", "වැඩ 3ක්"]);
  });

  it("tells apart two meanings of one word, and never shows the note", () => {
    const slots = createTranslator("si", { Free: "නොමිලේ", "Free#time": "හිස්" });
    expect([slots("Free"), slots("Free#time")]).toEqual(["නොමිලේ", "හිස්"]);
    expect([english("Free#time"), t("Order#position"), english("Booking #42")]).toEqual(["Free", "Order", "Booking #42"]);
  });

  it("keeps links where the language puts them", () => {
    const html = renderToStaticMarkup(createElement("p", null, t.rich("Read the <a>terms</a>", { a: (text) => createElement("a", { href: "/terms" }, text) })));
    expect(html).toBe('<p><a href="/terms">නියම</a> කියවන්න</p>');
  });

  it("never treats a name as a pattern or as HTML", () => {
    expect(t("Hello {name}", { name: "$& {name} <b>" })).toBe("ආයුබෝවන් $& {name} <b>");
  });
});

describe("finished sentences from the database", () => {
  it("translates the sentence and the status or date inside it, but not a person's own words", () => {
    expect(t.message("This job is now paid in full.")).toBe("වැඩය දැන් ගෙවා ඇත.");
    expect(t.message("Fix my tap: LKR 3,500 left to pay.")).toBe("Fix my tap: තව LKR 3,500.");
    expect(t.message("Visit on Dec 24, 2026")).toBe("2026 දෙසැම්බර් 24 දින පැමිණීම");
    expect(t.message("Paid in full · Kitchen tap")).toBe("ගෙවා ඇත · Kitchen tap");
    expect(t.message("I wrote this myself")).toBe("I wrote this myself");
  });

  it("leaves English alone", () => expect(english.message("This job is now Paid in full.")).toBe("This job is now Paid in full."));

  it("copes with odd input", () => {
    for (const text of ["", " ", ":", " — ", "{1}", "…".repeat(500)]) expect(t.message(text)).toBe(text);
  });
});

it("both real dictionaries load", async () => {
  for (const locale of ["si", "ta"] as const) expect((await translatorFor(locale))("Settings")).not.toBe("Settings");
});

describe("which language to show", () => {
  it.each([
    [null, "en"],
    ["", "en"],
    ["fr-FR,fr;q=0.9", "en"],
    ["si-LK,si;q=0.9,en;q=0.8", "si"],
    ["en;q=0.4, ta-LK;q=0.8", "ta"],
    ["si;q=0, en", "en"],
  ])("%s → %s", (header, locale) => expect(preferredLocale(header)).toBe(locale));

  it("reads the language from an address only when it is one", () => {
    expect(splitLocale("/si/services")).toEqual({ locale: "si", path: "/services" });
    expect(splitLocale("/ta")).toEqual({ locale: "ta", path: "/" });
    expect(splitLocale("/size-guide")).toEqual({ locale: null, path: "/size-guide" });
  });
});
