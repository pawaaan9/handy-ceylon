/**
 * Response headers for every page, and where pictures may be loaded from.
 * No imports: next.config.ts reads this before the app is built.
 *
 * The policy allows inline scripts because most pages are prerendered, so no
 * per-visit nonce can be put in them (Next.js needs fully dynamic pages for
 * that). It still blocks scripts, frames, connections and form posts to any
 * address not listed here. Adding a browser-side service (Analytics, a map)
 * means adding its addresses here first.
 */
export type SecurityHeaderSettings = {
  production: boolean;
  /** Pages also talk to the Firebase emulators on this computer. */
  emulators: boolean;
  /** Firebase's own page for Google sign-in, e.g. project.firebaseapp.com. */
  authDomain?: string;
};

/** Sign-in, live updates and uploads. App pages use Firebase for nothing else. */
const FIREBASE = [
  "https://identitytoolkit.googleapis.com",
  "https://securetoken.googleapis.com",
  "https://firestore.googleapis.com",
  "https://firebasestorage.googleapis.com",
];
/** Uploaded photos and videos, including the short-lived links to private ones. */
const FILES = ["https://firebasestorage.googleapis.com", "https://storage.googleapis.com"];
/** Google sign-in: Firebase loads this script, which talks to a hidden frame on the auth domain. */
const GOOGLE_SIGN_IN = "https://apis.google.com";
/** Firebase checks this before sending a sign-in code by SMS. */
const RECAPTCHA = ["https://www.google.com/recaptcha/", "https://www.gstatic.com/recaptcha/", "https://recaptcha.google.com/recaptcha/"];
/** The card form is posted to PayHere's own page. */
const PAYHERE = "https://*.payhere.lk";
const EMULATORS = "http://127.0.0.1:*";

export function contentSecurityPolicy({ production, emulators, authDomain }: SecurityHeaderSettings): string {
  const local = emulators ? [EMULATORS] : [];
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // React's development build needs eval; production doesn't.
    "script-src": ["'self'", "'unsafe-inline'", ...(production ? [] : ["'unsafe-eval'"]), GOOGLE_SIGN_IN, ...RECAPTCHA],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", ...FILES, ...local],
    "media-src": ["'self'", "blob:", ...FILES, ...local],
    "font-src": ["'self'"],
    "connect-src": ["'self'", ...FIREBASE, ...RECAPTCHA, ...local, ...(production ? [] : ["ws:"])],
    "frame-src": [...(authDomain ? [`https://${authDomain}`] : []), ...RECAPTCHA, ...local],
    "worker-src": ["'self'", "blob:"],
    "form-action": ["'self'", PAYHERE],
    "frame-ancestors": ["'none'"],
    "base-uri": ["'self'"],
    "object-src": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}

type Header = { key: string; value: string };

/** For next.config.ts `headers()`. */
export function securityHeaders(settings: SecurityHeaderSettings): { source: string; headers: Header[] }[] {
  const everywhere: Header[] = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
    // The address form can fill in the customer's position if they ask it to.
    { key: "Permissions-Policy", value: "camera=(), microphone=(), payment=(), usb=(), geolocation=(self)" },
  ];
  if (settings.production) {
    // Only this address: whether every subdomain has https is the owner's to confirm.
    everywhere.push({ key: "Strict-Transport-Security", value: "max-age=31536000" });
  }
  return [
    { source: "/:path*", headers: everywhere },
    // Files served by /api carry their own, stricter policy.
    { source: "/((?!api/).*)", headers: [{ key: "Content-Security-Policy", value: contentSecurityPolicy(settings) }] },
  ];
}

/** Pictures the image optimiser may fetch: this project's own bucket, not everyone's. */
export function imagePatterns(buckets: (string | undefined)[]) {
  return [...new Set(buckets.filter((b): b is string => Boolean(b)))].flatMap((bucket) => [
    { protocol: "https" as const, hostname: "firebasestorage.googleapis.com", pathname: `/v0/b/${bucket}/o/**` },
    { protocol: "https" as const, hostname: "storage.googleapis.com", pathname: `/${bucket}/**` },
  ]);
}
