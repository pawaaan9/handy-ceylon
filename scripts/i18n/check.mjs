/** What is wrong with the dictionaries, if anything. Used by `npm run i18n` and by a unit test. */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { clientTexts } from "./client.mjs";
import { collectTexts } from "./collect.mjs";

export const languages = { si: "Sinhala", ta: "Tamil" };
export const dictionaryPath = (root, language, part = "") => join(root, "src/i18n/messages", `${language}${part}.json`);
export const readDictionary = (root, language, part) => JSON.parse(readFileSync(dictionaryPath(root, language, part), "utf8"));

/** `{name}` blanks and `<b>` tags must survive translation, or people see gaps. */
const pieces = (text) => [...text.matchAll(/\{\w+\}|<\/?\w+>/g)].map(([piece]) => piece).sort();

export function checkDictionaries(root) {
  const texts = collectTexts(root);
  const forBrowser = clientTexts(root, texts);
  const report = {};
  for (const language of Object.keys(languages)) {
    const messages = readDictionary(root, language);
    const known = Object.keys(messages);
    report[language] = {
      missing: [...texts.keys()].filter((text) => !messages[text]?.trim()),
      unused: known.filter((text) => !texts.has(text)),
      broken: known.filter((text) => pieces(text).join() !== pieces(messages[text]).join() || text.length - text.trimStart().length !== messages[text].length - messages[text].trimStart().length),
      browser: Object.fromEntries(known.filter((text) => forBrowser.has(text)).sort().map((text) => [text, messages[text]])),
    };
  }
  return { texts, report };
}
