import { readFileSync } from "node:fs";

import { inject } from "vitest";

import { SESSION_COOKIE_NAME } from "@/features/auth/constants";
import type { ActionResult } from "@/lib/action-result";

import { idTokenFor } from "../integration/sessions";

/*
 * What a browser sends and gets back: pages, forms and cookies over HTTP. It
 * calls Server Actions the way Next.js's own client does, so requests pass
 * through the proxy, the real build and the real session checks.
 */
export const baseUrl = inject("baseUrl");

const manifest = JSON.parse(readFileSync(".next-e2e/server/server-reference-manifest.json", "utf8")) as {
  node: Record<string, { exportedName?: string }>;
};
const actionIds = new Map(Object.entries(manifest.node).map(([id, action]) => [action.exportedName, id]));

export type Page = { status: number; html: string; headers: Headers; sentTo: string | null; missing: boolean };

/** Where a page sends the visitor: a redirect answer, or one streamed after the page began. */
function destination(response: Response, html: string): string | null {
  const location = response.headers.get("location");
  const target = location ?? /NEXT_REDIRECT;(?:replace|push);([^;"\\]+);/.exec(html)?.[1] ?? null;
  return target && new URL(target, baseUrl).pathname + new URL(target, baseUrl).search;
}

export class Visitor {
  cookie: string | null = null;

  async request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.cookie) headers.set("cookie", `${SESSION_COOKIE_NAME}=${this.cookie}`);
    const response = await fetch(new URL(path, baseUrl), { redirect: "manual", ...init, headers });
    for (const line of response.headers.getSetCookie()) {
      const value = new RegExp(`^${SESSION_COOKIE_NAME}=([^;]*)`).exec(line)?.[1];
      if (value !== undefined) this.cookie = value || null;
    }
    return response;
  }

  async open(path: string): Promise<Page> {
    const response = await this.request(path);
    const html = await response.text();
    // "Not found" inside a page that has begun to arrive also answers 200.
    const missing = response.status === 404 || html.includes("NEXT_HTTP_ERROR_FALLBACK;404");
    return { status: response.status, html, headers: response.headers, sentTo: destination(response, html), missing };
  }

  /** Runs a Server Action from the page it's used on. */
  async send<T = undefined>(page: string, action: string, values?: unknown, origin = baseUrl): Promise<ActionResult<T>> {
    const id = actionIds.get(action);
    if (!id) throw new Error(`${action} isn't in the build`);
    const response = await this.request(page, {
      method: "POST",
      headers: { "Next-Action": id, "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component", Origin: origin },
      body: JSON.stringify(values === undefined ? [] : [values]),
    });
    const text = await response.text();
    const row = /^1:(\{"ok":.*)$/m.exec(text)?.[1];
    if (!row) throw new Error(`${action} on ${page} answered ${response.status}: ${text.slice(0, 200)}`);
    return JSON.parse(row, (_, value) => (value === "$undefined" ? undefined : value));
  }

  /** The same, for a step that must work. */
  async do<T = undefined>(page: string, action: string, values?: unknown): Promise<T> {
    const result = await this.send<T>(page, action, values);
    if (!result.ok) throw new Error(`${action}: ${result.error} ${JSON.stringify(result.fieldErrors ?? {})}`);
    return result.data;
  }

  /** Logs in with a password, returning where the app sends them. */
  async logIn(email: string): Promise<string> {
    const { redirectTo } = await this.do<{ redirectTo: string }>("/login", "createSessionAction", {
      idToken: await idTokenFor(email),
      remember: false,
    });
    return redirectTo;
  }
}

/** The words on a page, without markup or the data sent along for the browser. */
export const wordsOn = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

/** True when part of the page failed while it was being sent, which still answers 200. */
export const failedPartly = (html: string) => /\$RX\("[^"]*","(?!NEXT_)/.test(html);
