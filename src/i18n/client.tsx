"use client";

import { createContext, use } from "react";

import { english, type Translator } from "./translate";

export const TranslatorContext = createContext<Translator>(english);

/** Translates in ordinary components: `const t = useT();` */
export const useT = () => use(TranslatorContext);
