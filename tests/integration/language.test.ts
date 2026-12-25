import { beforeEach, describe, expect, it, vi } from "vitest";

import { createSessionAction, signUpAction } from "@/features/auth/server/actions";
import { accountLanguage } from "@/features/users/server/language";
import { setLanguageAction } from "@/i18n/actions";
import { LOCALE_COOKIE, LOCALE_PICKED_COOKIE } from "@/i18n/config";
import { requestTranslator } from "@/i18n/request";
import { adminDb } from "@/lib/firebase/admin";

import { resetEmulators, seedTechnician } from "./helpers";
import { browser, createLogin, idTokenFor } from "./sessions";

vi.mock("next/headers", async () => (await import("./sessions")).nextHeaders);
vi.mock("next/server", async (original) => ({ ...(await original<object>()), connection: async () => {}, after: (work: () => unknown) => void work() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn(), cacheLife: vi.fn(), cacheTag: vi.fn() }));

/** Another phone or computer: nothing remembered, and a browser set to `accepts`. */
function newBrowser(accepts = "en-US,en;q=0.9") {
  browser.cookie = null;
  browser.jar.clear();
  browser.headers = new Headers({ "accept-language": accepts });
}
const signIn = async (uid: string) => {
  expect(await createSessionAction({ idToken: await idTokenFor(`${uid}@example.com`), remember: false })).toMatchObject({ ok: true });
};
const shown = async () => (await requestTranslator()).locale;

beforeEach(async () => {
  await resetEmulators();
  newBrowser();
});

describe("choosing a language", () => {
  it("is remembered in the browser for a visitor", async () => {
    expect(await shown()).toBe("en");
    expect(await setLanguageAction("ta")).toMatchObject({ ok: true });
    expect(browser.jar.get(LOCALE_COOKIE)).toBe("ta");
    expect(await shown()).toBe("ta");
  });

  it("ignores anything that isn't one of the languages", async () => {
    for (const wrong of ["fr", "", null, { $ne: 1 }, "si; Domain=evil"]) expect(await setLanguageAction(wrong)).toMatchObject({ ok: true });
    expect(browser.jar.size).toBe(0);
  });

  it.each(["customer", "technician", "admin"] as const)("is saved to a signed-in %s's own account, and nobody else's", async (role) => {
    if (role === "technician") await seedTechnician("someone");
    await createLogin("someone", role);
    await createLogin("other", "customer", { language: "ta" });
    await signIn("someone");
    const before = (await adminDb().doc(`${role}s/someone`).get()).data()!;

    expect(await setLanguageAction("si")).toMatchObject({ ok: true });
    expect((await adminDb().doc(`${role}s/someone`).get()).data()).toEqual({ ...before, language: "si" });
    expect(await accountLanguage("someone")).toBe("si");
    expect(await accountLanguage("other")).toBe("ta");
    expect(browser.jar.has(LOCALE_PICKED_COOKIE)).toBe(false);
  });
});

describe("logging in", () => {
  it("shows the account's language on a new device", async () => {
    await createLogin("nimal", "customer", { language: "si" });
    await signIn("nimal");
    expect(await shown()).toBe("si");
    expect(await accountLanguage("nimal")).toBe("si");
  });

  it("keeps a language picked just before, and saves it", async () => {
    await createLogin("nimal", "customer", { language: "si" });
    await setLanguageAction("ta");
    await signIn("nimal");
    expect(await shown()).toBe("ta");
    expect(await accountLanguage("nimal")).toBe("ta");
    expect(browser.jar.has(LOCALE_PICKED_COOKIE)).toBe(false);
  });

  it("gives an older account the language its browser shows", async () => {
    await createLogin("kamala", "customer");
    newBrowser("ta-LK,ta;q=0.9,en;q=0.5");
    await signIn("kamala");
    expect(await accountLanguage("kamala")).toBe("ta");
  });
});

it("a new account starts in the language of the sign-up page, and mistakes are explained in it", async () => {
  await setLanguageAction("si");
  const details = { fullName: "Nimal Perera", email: "new@example.com", phoneNumber: "0771234567", password: "Valid1Password", confirmPassword: "Valid1Password", acceptTerms: true };
  const refused = await signUpAction({ ...details, email: "not an address" });
  expect(refused.ok).toBe(false);
  expect(JSON.stringify(refused)).toMatch(/[\u0D80-\u0DFF]/);

  expect(await signUpAction(details)).toMatchObject({ ok: true });
  const account = (await adminDb().collection("customers").where("email", "==", "new@example.com").get()).docs[0];
  expect(account.get("language")).toBe("si");
});
