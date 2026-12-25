import { Fragment, createElement, type ReactNode } from "react";

import { englishMonths, formatDate, formatDateTime } from "@/lib/format";

import { defaultLocale, type Locale } from "./config";

/** English text → its translation. */
export type Messages = Readonly<Record<string, string>>;
export type Values = Readonly<Record<string, string | number>>;
export type Tags = Readonly<Record<string, (inside: ReactNode) => ReactNode>>;

/**
 * The English sentence is the key, so the code reads normally and anything
 * not translated yet still shows in English. `{name}` marks what is filled in.
 * A word with two meanings carries a note that never shows: "Free#time".
 */
export type Translator = {
  (text: string, values?: Values): string;
  locale: Locale;
  /** One thing or several: `t.n(jobs, "{n} job", "{n} jobs")`. */
  n: (count: number, one: string, many: string, values?: Values) => string;
  /** Text with links or bold parts: `t.rich("Read the <a>terms</a>", { a: (text) => <Link …>{text}</Link> })`. */
  rich: (text: string, tags: Tags, values?: Values) => ReactNode;
  /** A finished English sentence from the server or the database, whose details are already filled in. */
  message: (text: string) => string;
};

const withoutNote = (text: string) => text.replace(/#[a-z]+$/, "");

const fill = (text: string, values?: Values) =>
  values ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole)) : text;

function richText(text: string, tags: Tags, values?: Values): ReactNode {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const match of text.matchAll(/<(\w+)>(.*?)<\/\1>/g)) {
    const [whole, name, inside] = match;
    if (match.index > at) parts.push(fill(text.slice(at, match.index), values));
    parts.push(createElement(Fragment, { key: match.index }, tags[name] ? tags[name](fill(inside, values)) : fill(inside, values)));
    at = match.index + whole.length;
  }
  if (at < text.length) parts.push(fill(text.slice(at), values));
  return createElement(Fragment, null, ...parts);
}

type Pattern = { test: RegExp; count: number; translation: string; fixed: number };

/** Sentences filled in before they arrive are kept with numbered blanks: "{1}: the technician says the work is done." */
function patternsIn(messages: Messages): Pattern[] {
  return Object.entries(messages)
    .filter(([text]) => text.includes("{1}"))
    .map(([text, translation]) => {
      const source = text
        .split(/\{\d+\}/)
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("([\\s\\S]+?)");
      return { test: new RegExp(`^${source}$`), count: text.split(/\{\d+\}/).length - 1, translation, fixed: text.replace(/\{\d+\}/g, "").length };
    })
    // The most specific sentence wins.
    .sort((a, b) => b.fixed - a.fixed);
}

const writtenDate = new RegExp(`\\b(${englishMonths.join("|")}) (\\d{1,2}), (\\d{4})(?:, (\\d{1,2}):(\\d{2})\\s([AP]M))?`, "g");
const two = (n: number | string) => String(n).padStart(2, "0");

/** "Dec 24, 2026" inside a finished sentence, the way this language writes it. */
const localizeDates = (text: string, locale: Locale) =>
  text.replace(writtenDate, (_, month: string, day: string, year: string, hour?: string, minute?: string, half?: string) => {
    const date = `${year}-${two(englishMonths.indexOf(month) + 1)}-${two(day)}`;
    if (!hour) return formatDate(`${date}T12:00:00+05:30`, locale);
    return formatDateTime(new Date(`${date}T${two((Number(hour) % 12) + (half === "PM" ? 12 : 0))}:${minute}:00+05:30`), locale);
  });

/** Where one sentence, or one part of it, ends and the next begins. */
const seams = /(: | — | · |, (?=[A-Z][a-z]+ \()|(?<=[.!?”"]) )/;

export function createTranslator(locale: Locale, messages: Messages): Translator {
  const has = (text: string) => Object.hasOwn(messages, text);
  const look = (text: string) => (has(text) ? messages[text] : withoutNote(text));
  let patterns: Pattern[] | null = null;

  /** The translation of a finished sentence, or null when it isn't one the app wrote. */
  function finished(text: string, depth: number): string | null {
    if (has(text)) return messages[text];
    // Statuses are written in lower case inside a sentence.
    const label = text[0].toUpperCase() + text.slice(1);
    if (depth > 0 && has(label)) return messages[label];
    // "…, Morning (8am – 12pm)." is a label that happens to end the sentence.
    if (text.endsWith(".") && has(text.slice(0, -1))) return `${messages[text.slice(0, -1)]}.`;
    patterns ??= patternsIn(messages);
    for (const { test, count, translation } of patterns) {
      const found = test.exec(text);
      // What was filled in may be a sentence, a status or a date itself.
      if (found) return fill(translation, Object.fromEntries(Array.from({ length: count }, (_, i) => [i + 1, whole(found[i + 1], depth + 1)])));
    }
    return null;
  }

  function whole(text: string, depth: number): string {
    const [, before, core, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
    if (!core || depth > 3) return text;
    const parts = core.split(seams);
    const translated =
      finished(core, depth) ??
      // Several sentences in a row, some of them a person's own words: those stay as they are.
      (parts.length > 1 ? parts.map((part, i) => (i % 2 ? part : (finished(part, depth) ?? part))).join("") : core);
    return before + translated + after;
  }

  const message = (text: string) => (locale === defaultLocale || !text ? text : localizeDates(whole(text, 0), locale));

  return Object.assign((text: string, values?: Values) => fill(look(text), values), {
    locale,
    n: (count: number, one: string, many: string, values?: Values) => fill(look(count === 1 ? one : many), { n: count, ...values }),
    rich: (text: string, tags: Tags, values?: Values) => richText(look(text), tags, values),
    message,
  });
}

/** For code that runs outside a page, such as tests: English as written. */
export const english = createTranslator(defaultLocale, {});
