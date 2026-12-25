"use client";

import dynamic from "next/dynamic";

import type { Locale } from "./config";

/** Each dictionary is a file of its own, so nobody downloads a language they don't read. */
const Sinhala = dynamic(() => import("./provider-si"));
const Tamil = dynamic(() => import("./provider-ta"));

/** Gives everything below it the words of the page's language. English needs none. */
export function LanguageProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  if (locale === "si") return <Sinhala>{children}</Sinhala>;
  if (locale === "ta") return <Tamil>{children}</Tamil>;
  return children;
}
