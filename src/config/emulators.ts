/**
 * Whether this build or server may talk to the Firebase emulators. They accept
 * unsigned tokens, so a production build only uses them for a demo project
 * ("demo-…"), which Firebase guarantees has no real data behind it. No imports:
 * next.config.ts, the browser and the server all use it.
 */
export function emulatorsAllowed(projectId: string | undefined, nodeEnv: string | undefined = process.env.NODE_ENV): boolean {
  return nodeEnv !== "production" || (projectId ?? "").startsWith("demo-");
}

export const EMULATORS_IN_PRODUCTION =
  "Firebase emulator settings are on in a production build for a real project. " +
  "Remove NEXT_PUBLIC_USE_FIREBASE_EMULATORS and the FIREBASE_AUTH_, FIRESTORE_ and FIREBASE_STORAGE_EMULATOR_HOST variables.";

const HOSTS = ["FIREBASE_AUTH_EMULATOR_HOST", "FIRESTORE_EMULATOR_HOST", "FIREBASE_STORAGE_EMULATOR_HOST"];

/** Stops `next build` and `next start` when emulator settings were left on for a real project. */
export function assertEmulatorSettings(env: Record<string, string | undefined>): void {
  const on = env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true" || HOSTS.some((name) => env[name]);
  // The browser and the server can be given different projects.
  const browser = env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const server = env.FIREBASE_ADMIN_PROJECT_ID || browser;
  if (on && ![browser, server].every((id) => emulatorsAllowed(id, env.NODE_ENV))) throw new Error(EMULATORS_IN_PRODUCTION);
}
