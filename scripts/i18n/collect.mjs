/**
 * Finds every English text people can see, so a missing translation is
 * noticed here and not by them. Used by `npm run i18n` and by a unit test.
 *
 * Two kinds of text are collected:
 * - what is passed to a translator: t("…"), t.n(n, "…", "…"), t.rich("…");
 * - loose sentences and labels in constants, form checks, errors and
 *   notifications, which are translated where they are shown. Their filled-in
 *   parts are numbered: `${title}: done` becomes "{1}: done".
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

import { extraTexts, ignoredFiles, ignoredTexts } from "./ignore.mjs";

const TRANSLATE = /^(t|tr|translate)(\.(n|rich|message))?$/;
/** Attributes and object keys whose text is never shown. */
const HIDDEN_ATTRIBUTE =
  /^(className|classNames|href|id|name|type|key|variant|size|role|htmlFor|d|fill|stroke|viewBox|tone|rel|target|autoComplete|inputMode|enterKeyHint|method|action|src|side|align|value|xmlns|points|transform|preload|accept|pattern|as|sizes|style|scope|offset|strokeLinecap|strokeLinejoin|data-.*|aria-live|aria-hidden|aria-current|aria-controls|aria-describedby|aria-labelledby|clipPath|mask|textAnchor|orientation|position|path|lang|kind|mode|preserveAspectRatio|locale|focus|scene|field|media|property|from|to|patternUnits|basePath)$/i;
const HIDDEN_KEY = /^(className|href|id|mode|tone|icon|d|path|key|kind|status|variant|type|url|link|font|fontFamily|padding|margin|template|cid|filename|art|lang|robots|openGraph|images|event|action|outcome|operation)$/;
/** Calls whose arguments are for the computer. */
const HIDDEN_CALL =
  /^(cn|cva|console\.\w+|z\.(enum|literal)|querySelector\w*|document\..*|window\..*|.*\.(querySelector\w*|closest|matches|addEventListener|setProperty|getPropertyValue|get|has|startsWith|endsWith|split|replace|replaceAll|join|test|exec|match|normalize|where|orderBy|collection|doc|createHash|createHmac|update|digest|setHeader|header|localeCompare)|logged|localFont|Sora|Noto_\w+|revalidateTag|cacheTag|cacheLife|fetch|dynamic|createHash|createHmac)$/;

const letters = (text) => /[A-Za-z]{2}/.test(text);
/** Sentences the app keeps in the database, and errors, reach the translator with their blanks filled in. */
const enoughWords = (text) => /[A-Za-z]{3}/.test(text.replace(/\{\d+\}/g, " "));

/** Whether a string that isn't passed to a translator still looks like something people read. */
function looksWritten(text) {
  const s = text.trim();
  if (!letters(s) || /^(https?:|\/|#|--|@|<)/.test(s)) return false;
  if (/^[a-z0-9_\-./:#@[\]()%,*?&=+~{}]+$/.test(s) || /^[A-Z0-9_]+$/.test(s) || /^[a-z]+[A-Z]\w*$/.test(s)) return false;
  if (/(^|\s)-?(flex|grid|text-|bg-|size-|m[trblxy]?-|p[trblxy]?-|rounded|border|absolute|relative|sm:|lg:|md:|max-|w-|h-|gap-|fill-|stroke-|opacity-|animate-|transition|inset-|top-|left-|origin-|translate)/.test(s) && !/[.!?]$/.test(s)) return false;
  if (/\d/.test(s) && /^[MLHVCSQTAZmlhvcsqtaz][\d\s.,MLHVCSQTAZmlhvcsqtaz-]+$/.test(s)) return false;
  return /^[“"(]?[A-Z{]/.test(s) || /^[a-z]+('[a-z]+)?( [\w{}'’,-]+)+[.?!]?$/.test(s);
}

export function sourceFiles(root) {
  const files = [];
  (function walk(folder) {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) files.push(path);
    }
  })(join(root, "src"));
  return files.filter((file) => !ignoredFiles.some((pattern) => pattern.test(relative(root, file))));
}

/** The texts in one file: `asked` go through a translator there, `loose` ones are translated where they're shown. */
export function textsIn(file, source = readFileSync(file, "utf8")) {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const asked = new Set();
  const loose = new Set();
  const nameOf = (node) => node.name?.getText(sf).replace(/["']/g, "") ?? "";

  function literals(node, found) {
    if (ts.isStringLiteralLike(node)) found.add(node.text);
    else if (ts.isConditionalExpression(node)) [node.whenTrue, node.whenFalse].forEach((n) => literals(n, found));
    else if (ts.isBinaryExpression(node)) [node.left, node.right].forEach((n) => literals(n, found));
    else if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) literals(node.expression, found);
    else visit(node);
  }

  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return;
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(sf);
      if (TRANSLATE.test(callee)) {
        const [first, second, third] = node.arguments;
        const texts = callee.endsWith(".n") ? [second, third] : [first];
        for (const argument of node.arguments) {
          if (texts.includes(argument)) literals(argument, asked);
          else visit(argument);
        }
        return;
      }
      if (HIDDEN_CALL.test(callee)) {
        visit(node.expression);
        node.arguments.forEach((argument) => ts.isStringLiteralLike(argument) || ts.isTemplateExpression(argument) || visit(argument));
        return;
      }
    }
    if (ts.isNewExpression(node) && /^(Error|Intl\..*|URL|Set|Map|RegExp|Function|Response|TextEncoder|Blob|File)$/.test(node.expression.getText(sf))) return;
    if (ts.isJsxAttribute(node) && HIDDEN_ATTRIBUTE.test(node.name.getText(sf))) {
      if (node.initializer && ts.isJsxExpression(node.initializer) && !/class|style/i.test(node.name.getText(sf))) ts.forEachChild(node.initializer, visit);
      return;
    }
    if (ts.isPropertyAssignment(node) && HIDDEN_KEY.test(nameOf(node))) {
      if (!ts.isStringLiteralLike(node.initializer) && !ts.isTemplateExpression(node.initializer)) visit(node.initializer);
      return;
    }
    if (ts.isJsxText(node)) return void (letters(node.text.replace(/&\w+;/g, "")) && loose.add(node.text.replace(/\s+/g, " ").trim()));
    if (ts.isStringLiteralLike(node)) {
      const p = node.parent;
      const isName = (ts.isPropertyAssignment(p) && p.name === node) || ts.isElementAccessExpression(p) || ts.isCaseClause(p) || ts.isExpressionStatement(p);
      const isCompared = ts.isBinaryExpression(p) && /^([=!]==?|in)$/.test(p.operatorToken.getText(sf));
      if (!isName && !isCompared && looksWritten(node.text)) loose.add(node.text);
      return;
    }
    if (ts.isTemplateExpression(node)) {
      const text = node.head.text + node.templateSpans.map((span, i) => `{${i + 1}}${span.literal.text}`).join("");
      if (looksWritten(text) && enoughWords(text)) loose.add(text);
      node.templateSpans.forEach((span) => visit(span.expression));
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  const wanted = (text) => letters(text.replace(/\{\w+\}/g, "")) && !ignoredTexts.some((x) => (typeof x === "string" ? x === text : x.test(text)));
  return { asked: [...asked].filter(wanted), loose: [...loose].filter(wanted) };
}

/** Text → the files it is in. */
export function collectTexts(root) {
  const found = new Map();
  const add = (text, file, how) => {
    if (!found.has(text)) found.set(text, { files: new Set(), asked: false });
    found.get(text).files.add(file);
    if (how === "asked") found.get(text).asked = true;
  };
  for (const file of sourceFiles(root)) {
    const { asked, loose } = textsIn(file);
    const name = relative(root, file);
    asked.forEach((text) => add(text, name, "asked"));
    loose.forEach((text) => add(text.trim(), name, "loose"));
  }
  extraTexts.forEach((text) => add(text, "scripts/i18n/ignore.mjs", "loose"));
  // The starting catalogue. What administrators add later is shown as they typed it.
  const catalogue = "scripts/data/service-catalogue.json";
  const data = JSON.parse(readFileSync(join(root, catalogue), "utf8"));
  (function read(value, key) {
    if (Array.isArray(value)) value.forEach((each) => read(each, key));
    else if (value && typeof value === "object") Object.entries(value).forEach(([k, v]) => read(v, k));
    else if (typeof value === "string" && /^(name|description|requirements|keywords)$/.test(key)) add(value, catalogue, "loose");
  })(data, "");
  return found;
}
