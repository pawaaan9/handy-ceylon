import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE_NAME } from "@/features/auth/constants";
import { technicianRoutes, technicianWorkspacePaths } from "@/features/auth/redirects";
import { hasLocale, LOCALE_COOKIE, LOCALE_COOKIE_AGE, preferredLocale, splitLocale } from "@/i18n/config";

const protectedPrefixes = [
  "/customer",
  ...technicianWorkspacePaths,
  technicianRoutes.application,
  "/admin",
  "/verify-email",
  "/complete-profile",
];

/**
 * Picks the language, then sends visitors without a session to the login page.
 *
 * Pages live under /[lang], but addresses stay plain: `/services` is shown in
 * the language chosen earlier, or else in the browser's own. `/si/services`
 * and `/ta/services` name the language, for search engines, for shared links
 * and for the language menu; opening one also remembers it.
 *
 * The login redirect is an optimistic check only: no cookie → straight to
 * login, saving a render. It never grants access — every protected page and
 * Server Action verifies the session and role on the server (see
 * features/auth/server/dal.ts).
 */
export function proxy(request: NextRequest) {
  const { search } = request.nextUrl;
  const { locale: named, path } = splitLocale(request.nextUrl.pathname);
  const chosen = request.cookies.get(LOCALE_COOKIE)?.value;
  const locale = named ?? (hasLocale(chosen) ? chosen : preferredLocale(request.headers.get("accept-language")));

  const respond = () => {
    const isProtected = protectedPrefixes.some((p) => path === p || path.startsWith(`${p}/`));
    if (isProtected && !request.cookies.has(SESSION_COOKIE_NAME)) {
      const login = new URL("/login", request.url);
      login.searchParams.set("next", `${path}${search}`);
      return NextResponse.redirect(login);
    }
    if (named) return NextResponse.next();
    return NextResponse.rewrite(new URL(`/${locale}${path === "/" ? "" : path}${search}`, request.url));
  };

  const response = respond();
  if (named && named !== chosen) {
    response.cookies.set(LOCALE_COOKIE, named, { path: "/", maxAge: LOCALE_COOKIE_AGE, sameSite: "lax" });
  }
  return response;
}

export const config = {
  // Every page. Not the API, Next.js' own files, or icons and other files at the top of the site.
  matcher: ["/((?!api/|_next/|[^/]*\\.(?:ico|png|svg|txt|webmanifest|xml)$).*)"],
};
