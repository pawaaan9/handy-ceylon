/** Files whose text never reaches a page: settings checks at start-up, logs, drawings and spreadsheets for accountants. */
export const ignoredFiles = [
  /^src\/i18n\//,
  /^src\/config\/(emulators|env\.|security-headers)/,
  /^src\/lib\/(firebase|firestore)\//,
  /^src\/app\/api\/(notifications|payments)\//,
  /^src\/app\/global-error\.tsx$/, // speaks all three languages itself
  /^src\/features\/admin\/server\/finance\.ts$/, // downloaded reports stay in English
  /^src\/features\/payments\/server\/providers\/index\.ts$/,
  /email-art\.ts$/,
];

/** Names, formats and words for the computer. */
export const ignoredTexts = [
  "Handy Ceylon",
  "Handy",
  "Ceylon",
  "PayHere",
  "WhatsApp",
  "LKR",
  "(LKR)",
  "English",
  "Asia/Colombo",
  "Overpass",
  /^LKR [\d,]+$/,
  /^(Bearer|Basic|TEST-?) ?\{1\}$/,
  /^(UserFacing|Auth|Transition)Error$/,
  /^(missing fields|wrong merchant|bad signature|connection check|unknown status)$/,
  /YMax slice$/,
  /Helvetica|sans-serif/,
  /npm run|Firestore Database/,
  /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)$/,
  /^use (client|server|cache)/,
  /^\{1\}(\{2\})?$/,
];

/** Shown, but too short to be recognised as text where they are written. */
export const extraTexts = ["video", "photo", "test", "sandbox", "wrote", "opened"];
