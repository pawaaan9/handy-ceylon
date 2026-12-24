import { afterEach, describe, expect, it, vi } from "vitest";

import { assertEmulatorSettings, emulatorsAllowed } from "./emulators";

afterEach(() => vi.unstubAllEnvs());

describe("emulator settings", () => {
  it("are never allowed for a real project in production", () => {
    expect(emulatorsAllowed("handy-shop", "production")).toBe(false);
    expect(emulatorsAllowed(undefined, "production")).toBe(false);
    expect(emulatorsAllowed("my-demo-shop", "production")).toBe(false);
    expect(emulatorsAllowed("demo-shop", "production")).toBe(true);
    expect(emulatorsAllowed("handy-shop", "development")).toBe(true);
  });

  it.each(["NEXT_PUBLIC_USE_FIREBASE_EMULATORS", "FIREBASE_AUTH_EMULATOR_HOST", "FIRESTORE_EMULATOR_HOST", "FIREBASE_STORAGE_EMULATOR_HOST"])(
    "stop a production build when %s is left on",
    (name) => {
      const env = { NODE_ENV: "production", NEXT_PUBLIC_FIREBASE_PROJECT_ID: "handy-shop", [name]: name.startsWith("NEXT") ? "true" : "127.0.0.1:1" };
      expect(() => assertEmulatorSettings(env)).toThrow(/emulator/);
      expect(() => assertEmulatorSettings({ ...env, NODE_ENV: "development" })).not.toThrow();
      expect(() => assertEmulatorSettings({ ...env, NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-shop" })).not.toThrow();
      // Browser and server can name different projects: both must be demos.
      expect(() => assertEmulatorSettings({ ...env, NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-shop", FIREBASE_ADMIN_PROJECT_ID: "handy-shop" })).toThrow();
    },
  );

  it("don't matter when they're off", () => {
    expect(() =>
      assertEmulatorSettings({ NODE_ENV: "production", NEXT_PUBLIC_FIREBASE_PROJECT_ID: "handy-shop", NEXT_PUBLIC_USE_FIREBASE_EMULATORS: "false" }),
    ).not.toThrow();
    expect(() => assertEmulatorSettings({ NODE_ENV: "production" })).not.toThrow();
  });
});
