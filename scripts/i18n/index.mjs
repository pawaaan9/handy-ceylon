/**
 * npm run i18n
 *
 * Finds every text in the app, tells you which have no Sinhala or Tamil yet,
 * and writes the smaller dictionaries the browser downloads.
 * To add or correct a translation, edit src/i18n/messages/si.json or ta.json and run this again.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { checkDictionaries, dictionaryPath, languages, readDictionary } from "./check.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const save = (path, messages) => writeFileSync(path, `${JSON.stringify(messages, null, 1)}\n`);
const tidy = process.argv.includes("--tidy");

const { texts, report } = checkDictionaries(root);
console.log(`${texts.size} texts in the app.`);
let wrong = 0;
for (const [language, name] of Object.entries(languages)) {
  const { missing, unused, broken, browser } = report[language];
  save(dictionaryPath(root, language, ".client"), browser);
  console.log(`\n${name}: ${texts.size - missing.length} translated, ${Object.keys(browser).length} of them sent to the browser.`);
  const list = (title, items) => items.length && console.log(`  ${title}:\n${items.map((text) => `    ${JSON.stringify(text)}`).join("\n")}`);
  list(`${missing.length} missing`, missing);
  list(`${broken.length} where a {blank}, a <tag> or a leading space was lost`, broken);
  if (tidy) {
    const messages = readDictionary(root, language);
    save(dictionaryPath(root, language), Object.fromEntries(Object.entries(messages).filter(([text]) => !unused.includes(text)).sort(([a], [b]) => (a < b ? -1 : 1))));
  } else if (unused.length) console.log(`  ${unused.length} no longer used (npm run i18n -- --tidy removes them).`);
  wrong += missing.length + broken.length;
}
if (wrong) process.exitCode = 1;
