import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Who is calling from one of the phone apps. The apps have no session cookie:
 * each request carries the person's own Firebase ID token instead. It is kept
 * here for the length of that request, and features/auth/server/dal.ts checks
 * it, so every action and read behaves exactly as it does on the website.
 */
export type AppCaller<User = unknown> = {
  idToken: string | null;
  /** Filled in by the first check, so one request verifies its token once. */
  user?: Promise<User | null>;
};

const current = new AsyncLocalStorage<AppCaller>();

/** Null for anything that didn't come through an app route: then only the cookie counts. */
export const appCaller = () => current.getStore() ?? null;

const bearer = /^Bearer ([\w-]+\.[\w-]+\.[\w-]*)$/;
const MAX_TOKEN_LENGTH = 8192;

/** Handles a request as the person whose token it carries. Its cookies are never looked at. */
export function asAppCaller<T>(request: Request, handle: () => Promise<T>): Promise<T> {
  const token = bearer.exec(request.headers.get("authorization") ?? "")?.[1];
  return current.run({ idToken: token && token.length <= MAX_TOKEN_LENGTH ? token : null }, handle);
}

/** For routes both use, such as files: an app sends a token, a browser its cookie. */
export const asEither = <T>(request: Request, handle: () => Promise<T>): Promise<T> =>
  request.headers.has("authorization") ? asAppCaller(request, handle) : handle();
