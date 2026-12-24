import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { requestPasswordResetAction, requestVerificationEmailAction } from "@/features/auth/server/actions";
import { countPasswordReset, sendPasswordReset, sendVerificationEmail } from "@/features/auth/server/account-emails";
import { adminAuth, adminDb } from "@/lib/firebase/admin";

import { createCustomer, PROJECT_ID, resetEmulators } from "./helpers";
import { browser, idTokenFor } from "./sessions";
import { mailText, startMailServer } from "./smtp-server";

const later: (() => unknown)[] = [];
vi.mock("next/headers", async () => (await import("./sessions")).nextHeaders);
vi.mock("next/server", async (original) => ({ ...(await original<object>()), after: (work: () => unknown) => later.push(work), connection: async () => undefined }));

const SITE = "https://handy.example";
const EMAIL = "alice@example.com";
const authApi = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;

let mail: Awaited<ReturnType<typeof startMailServer>>;
let uid: string;
beforeEach(async () => {
  await resetEmulators();
  mail = await startMailServer();
  for (const [name, value] of Object.entries({
    EMAIL_PROVIDER: "smtp", SMTP_HOST: "127.0.0.1", SMTP_PORT: String(mail.port), SMTP_USER: "", SMTP_PASSWORD: "",
    EMAIL_FROM: "Handy Ceylon <no-reply@handy.example>", APP_PUBLIC_URL: SITE, NEXT_PUBLIC_FIREBASE_API_KEY: "demo",
  })) vi.stubEnv(name, value);
  uid = await createCustomer(EMAIL, "0771234567");
  later.length = 0;
  browser.cookie = null;
  browser.headers = new Headers();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await mail.close();
});

const switchOff = () => vi.stubEnv("EMAIL_PROVIDER", "");
const quiet = () => [vi.spyOn(console, "warn").mockImplementation(() => {}), vi.spyOn(console, "error").mockImplementation(() => {})];
/** The link in the plain text part, as a mail program would open it. */
const linkIn = (raw: string) => new URL(/https:\/\/handy\.example\/auth\/action\S+/.exec(mailText(raw))![0]);
/** What the browser library does with a link's code. */
const useCode = (method: "update" | "resetPassword", body: object) =>
  fetch(`${authApi}/identitytoolkit.googleapis.com/v1/accounts:${method}?key=demo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
/** Links Firebase itself would have emailed or made. */
const codes = async () =>
  ((await (await fetch(`${authApi}/emulator/v1/projects/${PROJECT_ID}/oobCodes`)).json()) as { oobCodes: { email: string; requestType: string }[] }).oobCodes;

describe("verification email", () => {
  it("goes to the person's own address with a link to this site that works", async () => {
    expect(await sendVerificationEmail(uid, "/technician/register")).toBe(true);
    expect(mail.received).toHaveLength(1);
    const [{ to, raw }] = mail.received;
    expect(to).toBe(EMAIL);
    expect(mailText(raw)).toContain("Hi Nimal,");
    expect(raw).toMatch(/Content-ID: <account@handy-ceylon>/i);
    expect(raw).not.toContain("firebaseapp.com");

    const link = linkIn(raw);
    expect(link.searchParams.get("mode")).toBe("verifyEmail");
    expect(link.searchParams.get("continueUrl")).toBe(`${SITE}/verify-email?next=%2Ftechnician%2Fregister`);
    expect((await useCode("update", { oobCode: link.searchParams.get("oobCode") })).ok).toBe(true);
    expect((await adminAuth().getUser(uid)).emailVerified).toBe(true);
    await expect(sendVerificationEmail(uid, null)).rejects.toThrow(/already verified/);
  });

  it("never leads to another site", async () => {
    for (const next of ["https://evil.example", "//evil.example", "/\\evil.example"]) await sendVerificationEmail(uid, next);
    expect(mail.received).toHaveLength(3);
    for (const { raw } of mail.received) expect(linkIn(raw).searchParams.get("continueUrl")).toBe(`${SITE}/verify-email`);
  });

  it("leaves it to Firebase when this site can't send, and says so", async () => {
    const [warn] = quiet();
    mail.answer((step) => (step === "RCPT" ? "550 no" : null));
    expect(await sendVerificationEmail(uid, null)).toBe(false);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/alice|oobCode/);
    switchOff();
    expect(await sendVerificationEmail(uid, null)).toBe(false);
    expect(mail.received).toEqual([]);
  });

  it("stops after a few in an hour", async () => {
    for (let i = 0; i < 5; i++) expect(await sendVerificationEmail(uid, null)).toBe(true);
    await expect(sendVerificationEmail(uid, null)).rejects.toThrow(/several emails/);
    expect(mail.received).toHaveLength(5);
  });

  it("needs a session, and ignores an address in the request", async () => {
    expect(await requestVerificationEmailAction({ next: null, email: "bob@example.com" })).toMatchObject({ ok: false });
    const { createSessionAction } = await import("@/features/auth/server/actions");
    await createSessionAction({ idToken: await idTokenFor(EMAIL), remember: false });
    expect(await requestVerificationEmailAction({ next: null, email: "bob@example.com", uid: "bob" })).toEqual({ ok: true, data: { sent: true } });
    expect(mail.received.map((m) => m.to)).toEqual([EMAIL]);
  });

  it("is never stored", async () => {
    await sendVerificationEmail(uid, null);
    const code = linkIn(mail.received[0].raw).searchParams.get("oobCode")!;
    for (const collection of await adminDb().listCollections()) {
      expect(JSON.stringify((await collection.get()).docs.map((d) => d.data())), collection.id).not.toContain(code);
    }
  });
});

describe("password reset email", () => {
  it("has a link to this site that sets a new password once", async () => {
    await sendPasswordReset(EMAIL);
    expect(mail.received.map((m) => m.to)).toEqual([EMAIL]);
    const link = linkIn(mail.received[0].raw);
    expect(link.searchParams.get("mode")).toBe("resetPassword");
    const use = { oobCode: link.searchParams.get("oobCode"), newPassword: "Another1Password" };
    expect((await useCode("resetPassword", use)).ok).toBe(true);
    expect(await idTokenFor(EMAIL, "Another1Password")).toBeTruthy();
    await expect(idTokenFor(EMAIL)).rejects.toThrow();
    expect((await useCode("resetPassword", use)).ok).toBe(false);
  });

  it("sends nothing to an unknown or disabled account", async () => {
    const before = (await codes()).length; // the emulator keeps codes between tests
    await sendPasswordReset("nobody@example.com");
    await adminAuth().updateUser(uid, { disabled: true });
    await sendPasswordReset(EMAIL);
    expect(mail.received).toEqual([]);
    expect(await codes()).toHaveLength(before);
  });

  it("falls back to Firebase's own email when the mail server refuses", async () => {
    quiet();
    const resets = async () => (await codes()).filter((c) => c.requestType === "PASSWORD_RESET" && c.email === EMAIL).length;
    const before = await resets();
    mail.answer((step) => (step === "DATA" ? "554 no" : null));
    await sendPasswordReset(EMAIL);
    expect(mail.received).toEqual([]);
    // One code for the email that was refused, one for Firebase's.
    expect(await resets()).toBe(before + 2);
  });

  it("answers the same whether or not the account exists, before doing the work", async () => {
    const known = await requestPasswordResetAction({ email: ` ${EMAIL.toUpperCase()} ` });
    const unknown = await requestPasswordResetAction({ email: "nobody@example.com" });
    expect(known).toEqual({ ok: true, data: { accepted: true } });
    expect(unknown).toEqual(known);
    expect(mail.received).toEqual([]);
    for (const work of later) await work();
    expect(mail.received.map((m) => m.to)).toEqual([EMAIL]);
  });

  it("says when this site can't send, so the browser asks Firebase", async () => {
    switchOff();
    expect(await requestPasswordResetAction({ email: EMAIL })).toEqual({ ok: true, data: { accepted: false } });
    expect(await requestPasswordResetAction({ email: "not an email" })).toMatchObject({ ok: false, fieldErrors: { email: expect.any(String) } });
    expect(later).toEqual([]);
  });

  it("can't be used to flood an inbox, and the limit says nothing about accounts", async () => {
    for (const email of [EMAIL, "nobody@example.com"]) {
      for (let i = 0; i < 4; i++) await countPasswordReset(email, `10.0.${i}.${email.length}`);
      await expect(countPasswordReset(email, "10.9.9.9")).rejects.toThrow(/Several reset links/);
    }
    for (let i = 0; i < 20; i++) await countPasswordReset(`p${i}@example.com`, "10.1.1.1");
    await expect(countPasswordReset("p21@example.com", "10.1.1.1")).rejects.toThrow(/your network/);
    const saved = JSON.stringify((await adminDb().collection("rateLimits").get()).docs.map((d) => [d.id, d.data()]));
    expect(saved).not.toMatch(/alice|nobody|10\.1\.1\.1/);
  });
});
