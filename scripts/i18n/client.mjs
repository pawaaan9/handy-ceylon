/** Which texts the browser needs: those reachable from "use client" files, so nobody downloads the words of pages the server draws. */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import ts from "typescript";

import { sourceFiles, textsIn } from "./collect.mjs";
import { ignoredFiles } from "./ignore.mjs";

/** Names from the catalogue are chosen from in forms. */
const catalogue = "scripts/data/service-catalogue.json";
/** Files that write notifications, which appear in the browser while people are looking at something else. */
const notifies = (source) => /import \{[^}]*\bnotify\w*\b[^}]*\} from/.test(source);

const directive = (source, name) => new RegExp(`^(\\s|//.*\\n|/\\*[\\s\\S]*?\\*/)*["']use ${name}["']`).test(source);

function importsOf(root, file, source) {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
  const found = [];
  const add = (specifier) => {
    const base = specifier.startsWith("@/") ? join(root, "src", specifier.slice(2)) : specifier.startsWith(".") ? join(dirname(file), specifier) : null;
    const path = base && [`${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")].find(existsSync);
    if (path) found.push(path);
  };
  (function visit(node) {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      const clause = ts.isImportDeclaration(node) ? node.importClause : node;
      const names = ts.isImportDeclaration(node) ? node.importClause?.namedBindings?.elements : node.exportClause?.elements;
      const onlyTypes = clause?.isTypeOnly || (names?.length && !node.importClause?.name && names.every((each) => each.isTypeOnly));
      if (!onlyTypes) add(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteralLike(node.arguments[0])) add(node.arguments[0].text);
    ts.forEachChild(node, visit);
  })(sf);
  return found;
}

/** The files whose code runs in the browser. */
export function clientFiles(root) {
  const seen = new Set();
  const read = (file) => readFileSync(file, "utf8");
  const queue = sourceFiles(root).filter((file) => directive(read(file), "client"));
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    const source = read(file);
    if (directive(source, "server")) continue; // the browser only gets a way to call it
    seen.add(file);
    queue.push(...importsOf(root, file, source));
  }
  return [...seen];
}

/** Every text the browser may have to translate itself. `all` is what `collectTexts` found. */
export function clientTexts(root, all) {
  const texts = new Set();
  for (const file of clientFiles(root)) {
    if (ignoredFiles.some((pattern) => pattern.test(relative(root, file)))) continue;
    const { asked, loose } = textsIn(file);
    asked.forEach((text) => texts.add(text));
    loose.forEach((text) => texts.add(text.trim()));
  }
  for (const file of sourceFiles(root)) {
    const source = readFileSync(file, "utf8");
    // Pages hand labels, fields and choices to browser components, which translate them.
    if (!/\/(server|api)\/|\.server\.ts$/.test(file)) textsIn(file, source).loose.forEach((text) => texts.add(text.trim()));
    // Errors are translated before they leave the server.
    if (notifies(source)) textsIn(file, source.replace(/new UserFacingError\((`[^`]*`|"[^"]*")/g, "new UserFacingError(''")).loose.forEach((text) => texts.add(text.trim()));
  }
  for (const [text, { files }] of all) if (files.has(catalogue)) texts.add(text);
  return texts;
}
