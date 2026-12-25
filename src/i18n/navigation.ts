"use client";

import { usePathname as useVisiblePath } from "next/navigation";

import { splitLocale } from "./config";

/** The page's path without a language in front, which is the same on the server and in the browser. */
export const usePathname = () => splitLocale(useVisiblePath()).path;
