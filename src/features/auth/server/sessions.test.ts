import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The Auth emulator always looks up whether a session was revoked, even when
 * the app forgets to ask. The real service doesn't, so asking is tested here.
 */
const auth = { verifySessionCookie: vi.fn(), verifyIdToken: vi.fn(), createSessionCookie: vi.fn() };
vi.mock("@/lib/firebase/admin", () => ({ adminAuth: () => auth, adminDb: vi.fn() }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "the-cookie" }), set: vi.fn(), delete: vi.fn() }), headers: async () => new Headers() }));

import { createSessionAction } from "./actions";
import { getCurrentUser } from "./dal";

const failure = (code: string) => Object.assign(new Error(code), { code });
const log = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => vi.clearAllMocks());

describe("sessions", () => {
  it("are checked for being revoked or disabled, not only for being genuine", async () => {
    auth.verifySessionCookie.mockRejectedValue(failure("auth/session-cookie-revoked"));
    expect(await getCurrentUser()).toBeNull();
    expect(auth.verifySessionCookie).toHaveBeenCalledWith("the-cookie", true);
    expect(log).not.toHaveBeenCalled();
  });

  it("don't let anyone in when they can't be checked, and say so in the log", async () => {
    auth.verifySessionCookie.mockRejectedValue(failure("app/network-timeout"));
    expect(await getCurrentUser()).toBeNull();
    expect(log).toHaveBeenCalledWith("[auth] sessions can't be checked", "app/network-timeout", expect.any(Error));
  });

  it("only start from a sign-in that is still good", async () => {
    auth.verifyIdToken.mockRejectedValue(failure("auth/id-token-revoked"));
    const idToken = "a-token-that-is-long-enough";
    expect(await createSessionAction({ idToken, remember: false })).toMatchObject({ ok: false, error: expect.stringMatching(/could not be verified/) });
    expect(auth.verifyIdToken).toHaveBeenCalledWith(idToken, true);
    expect(auth.createSessionCookie).not.toHaveBeenCalled();
  });
});
