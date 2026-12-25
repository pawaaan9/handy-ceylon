import { SESSION_COOKIE_NAME } from "@/features/auth/constants";
import { setRoleClaim } from "@/features/auth/server/claims";
import type { UserRole } from "@/features/auth/roles";
import { adminAuth, adminDb } from "@/lib/firebase/admin";

/**
 * Stands in for the browser's cookie jar and request headers, so tests can
 * call the real Server Actions with real session cookies. Use with:
 *   vi.mock("next/headers", async () => (await import("./sessions")).nextHeaders);
 */
export const browser = { cookie: null as string | null, /** Every cookie but the session. */ jar: new Map<string, string>(), headers: new Headers() };

export const nextHeaders = {
  headers: async () => browser.headers,
  cookies: async () => ({
    get: (name: string) => {
      const value = name === SESSION_COOKIE_NAME ? browser.cookie : browser.jar.get(name);
      return value ? { name, value } : undefined;
    },
    set: (name: string, value: string) => {
      if (name === SESSION_COOKIE_NAME) browser.cookie = value;
      else browser.jar.set(name, value);
    },
    delete: (name: string) => {
      if (name === SESSION_COOKIE_NAME) browser.cookie = null;
      else browser.jar.delete(name);
    },
  }),
};

/** Signs in to Firebase the way the browser does. */
export async function idTokenFor(email: string, password = "Valid1Password"): Promise<string> {
  const response = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  if (!response.ok) throw new Error(`sign-in failed: ${await response.text()}`);
  return ((await response.json()) as { idToken: string }).idToken;
}

/** An account with a login of its own. Role "none" has a login but never finished signing up. */
export async function createLogin(uid: string, role: UserRole | "none", profile: Record<string, unknown> = {}): Promise<string> {
  const email = `${uid}@example.com`;
  await adminAuth().createUser({ uid, email, password: "Valid1Password", emailVerified: true });
  if (role !== "none") {
    const now = new Date();
    await adminDb()
      .doc(`${role}s/${uid}`)
      .set({ uid, accountStatus: "active", displayName: `${uid} (${role})`, email, phoneNumber: null, photoURL: null, createdAt: now, updatedAt: now, ...profile }, { merge: true });
    await setRoleClaim(uid, role);
  }
  return email;
}
