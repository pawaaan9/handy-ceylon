import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

import { checkDictionaries, readDictionary } from "../../scripts/i18n/check.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const { texts, report } = checkDictionaries(root) as {
  texts: Map<string, unknown>;
  report: Record<"si" | "ta", { missing: string[]; unused: string[]; broken: string[]; browser: Record<string, string> }>;
};

/** Letters of the other language. The one text that names all three languages is allowed them. */
const foreign = { si: /[\u0B80-\u0BFF]/, ta: /[\u0D80-\u0DFF]/ };

it("finds the app's texts", () => expect(texts.size).toBeGreaterThan(3000));

it.each(["si", "ta"] as const)("%s has every text, whole, and the browser gets the ones it needs (fix with: npm run i18n)", (language) => {
  const { missing, unused, broken, browser } = report[language];
  expect({ missing, unused, broken }).toEqual({ missing: [], unused: [], broken: [] });
  expect(readDictionary(root, language, ".client")).toEqual(browser);
  const mixed = Object.entries(readDictionary(root, language) as Record<string, string>).filter(([text, translated]) => foreign[language].test(translated) && !text.includes("සිංහල"));
  expect(mixed).toEqual([]);
});
