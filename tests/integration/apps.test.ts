import { randomUUID } from "node:crypto";

import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/apps/v1/actions/[name]/route";
import { GET } from "@/app/api/apps/v1/screens/[...screen]/route";
import { GET as messageFile } from "@/app/api/messages/[conversationId]/[messageId]/[index]/route";
import { appActions } from "@/features/apps/server/actions";
import { appScreens } from "@/features/apps/server/screens";
import { adminAuth, adminDb, adminStorage } from "@/lib/firebase/admin";

import { createCustomerWithAddress, JPEG, resetEmulators, seedCatalogue, seedTechnician } from "./helpers";
import { browser, createLogin, idTokenFor } from "./sessions";

/*
 * The phone apps' boundary: what they may ask for, as whom, and what comes
 * back. The rules behind each action have their own tests.
 */
vi.mock("next/headers", async () => (await import("./sessions")).nextHeaders);
vi.mock("next/server", async (original) => ({ ...(await original<object>()), connection: async () => undefined }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn(), cacheLife: vi.fn(), cacheTag: vi.fn() }));

type Answer = { status: number; ok: boolean; code?: string; error?: string; fieldErrors?: Record<string, string>; data?: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
const site = "http://localhost/api/apps/v1";
const headersFor = (token: string | null, extra: Record<string, string> = {}) => ({ ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra });

async function act(token: string | null, name: string, values?: unknown, extra?: Record<string, string>): Promise<Answer> {
  const body = typeof values === "string" && extra?.raw ? values : JSON.stringify(values);
  const response = await POST(new Request(`${site}/actions/${name}`, { method: "POST", headers: headersFor(token, extra), body }), { params: Promise.resolve({ name }) });
  return { status: response.status, ...((await response.json()) as object) } as Answer;
}
async function see(token: string | null, screen: string, query = "", extra?: Record<string, string>): Promise<Answer> {
  const request = new NextRequest(`${site}/screens/${screen}${query}`, { headers: headersFor(token, extra) });
  const response = await GET(request, { params: Promise.resolve({ screen: screen.split("/") }) });
  return { status: response.status, ...((await response.json()) as object) } as Answer;
}

const token: Record<string, string> = {};
let customerUid = "";
let addressId = "";

const description = "Water drips from the kitchen tap all day and night.";
const newRequest = (mode = "quote_visit") => ({
  submissionKey: randomUUID(), mode, categoryId: "plumbing", serviceId: "leak-repair", addressId, title: "Dripping kitchen tap", description,
  urgency: mode === "urgent" ? "high" : "normal", timing: mode === "urgent" ? "asap" : "flexible", preferredDate: "", preferredTimeSlot: "",
  accessInstructions: "Ring the bell twice", measurements: "", siteConditions: "", attachments: [],
});

beforeAll(async () => {
  await resetEmulators();
  await seedCatalogue();
  ({ uid: customerUid, addressId } = await createCustomerWithAddress("app-customer@example.com", "0771110001"));
  await createCustomerWithAddress("app-stranger@example.com", "0771110002");
  token.customer = await idTokenFor("app-customer@example.com");
  token.stranger = await idTokenFor("app-stranger@example.com");
  for (const uid of ["app-tech", "app-other-tech"]) {
    const email = await createLogin(uid, "technician");
    await seedTechnician(uid);
    await adminDb().doc(`technicians/${uid}`).set({ email, displayName: uid }, { merge: true });
    token[uid] = await idTokenFor(email);
  }
  token.admin = await idTokenFor(await createLogin("app-admin", "admin"));
  token.unfinished = await idTokenFor(await createLogin("app-unfinished", "none"));
});
beforeEach(() => {
  browser.cookie = null;
  browser.headers = new Headers();
});

describe("what the apps can reach", () => {
  it("offers no administrator's action or screen", () => {
    const words = /admin|review(Technician)|suspend|reinstate|issueRefund|rejectRefund|resolve|settlement|reducePrice|moderate|catalogue(?!$)|addNote|takeCase|reopen|reveal|retryDelivery|decideCompletion|decideReport/i;
    expect(Object.keys(appActions).filter((name) => words.test(name))).toEqual([]);
    expect(Object.keys(appScreens).filter((name) => words.test(name))).toEqual([]);
    for (const { access } of [...Object.values(appActions), ...Object.values(appScreens)]) expect(access).not.toContain("admin");
  });

  it("lets only these be used without an account", () => {
    const open = (all: Readonly<Record<string, { access: unknown }>>) => Object.entries(all).filter(([, { access }]) => access === "anyone").map(([name]) => name);
    expect(open(appActions).sort()).toEqual(["requestPasswordReset", "signUp", "startSession"]);
    expect(open(appScreens)).toEqual(["catalogue"]);
  });

  it("refuses everything else to anyone who isn't signed in", async () => {
    browser.cookie = await adminAuth().createSessionCookie(token.customer, { expiresIn: 600_000 }); // a browser's session doesn't count here
    const forged = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from(`{"sub":"${customerUid}"}`).toString("base64url")}.`;
    for (const who of [null, "nonsense", "a.b.c", forged, "x".repeat(9000)]) {
      for (const [name, { access }] of Object.entries(appActions)) {
        if (access !== "anyone") expect(await act(who, name, {}), name).toMatchObject({ status: 401, ok: false, code: "signed_out" });
      }
      for (const [name, { access }] of Object.entries(appScreens)) {
        if (access !== "anyone") expect(await see(who, name), name).toMatchObject({ status: 401, ok: false, code: "signed_out" });
      }
    }
  });

  it("keeps each role to its own side, and administrators out altogether", async () => {
    const roles = [["customer", token.customer], ["technician", token["app-tech"]], ["admin", token.admin], ["none", token.unfinished]] as const;
    for (const [role, who] of roles) {
      const barred = ({ access }: { access: unknown }) => access !== "anyone" && (role === "admin" || (access !== "signed-in" && !(access as string[]).includes(role)));
      for (const [name, action] of Object.entries(appActions).filter(([, a]) => barred(a))) {
        expect(await act(who, name, {}), `${role} ${name}: ${String(action.access)}`).toMatchObject({ status: 403, code: "wrong_role" });
      }
      for (const [name] of Object.entries(appScreens).filter(([, s]) => barred(s))) {
        expect(await see(who, name), `${role} ${name}`).toMatchObject({ status: 403, code: "wrong_role" });
      }
    }
  });

  it("doesn't know names that aren't listed", async () => {
    for (const name of ["issueRefundAction", "issueRefund", "constructor", "__proto__", "toString"]) {
      expect(await act(token.admin, name, {})).toMatchObject({ status: 404, code: "not_found" });
      expect(await see(token.admin, name)).toMatchObject({ status: 404 });
    }
    expect(await see(token.customer, "customer/request", "?id=../admins")).toMatchObject({ status: 404 });
  });

  it("turns away what it can't read", async () => {
    expect(await act(token.customer, "createAddress", "{not json", { raw: "1" })).toMatchObject({ status: 400, code: "invalid" });
    expect(await act(token.customer, "createAddress", { label: "x".repeat(250_000) })).toMatchObject({ status: 413, code: "too_large" });
    expect(await act(token.customer, "createAddress")).toMatchObject({ status: 400, ok: false });
  });

  it("shows the services to everyone, and nothing kept elsewhere for anyone's own data", async () => {
    const get = (screen: string, who: string | null) =>
      GET(new NextRequest(`${site}/screens/${screen}`, { headers: headersFor(who) }), { params: Promise.resolve({ screen: screen.split("/") }) });
    const open = await get("catalogue", null);
    expect(((await open.json()) as Answer).data.categories.map((c: { id: string }) => c.id)).toContain("plumbing");
    expect(open.headers.get("cache-control")).toBe("public, max-age=300");
    expect((await get("customer/home", token.customer)).headers.get("cache-control")).toBe("private, no-store");
    expect((await get("customer/home", null)).headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("starting the app", () => {
  it("says who is signed in, and settles on a language", async () => {
    await adminDb().doc(`customers/${customerUid}`).update({ language: null }); // an account from before languages were kept
    browser.headers = new Headers({ "accept-language": "si" });
    const first = await act(token.customer, "startSession", {});
    expect(first).toMatchObject({ status: 200, data: { user: { uid: customerUid, role: "customer", displayName: "Nimal Perera" }, applicationStatus: null, unread: expect.any(Number), language: "si" } });
    // The account remembers it, on every device, until another is picked.
    browser.headers = new Headers({ "accept-language": "en" });
    expect((await act(token.customer, "startSession", {})).data.language).toBe("si");
    expect((await act(token.customer, "startSession", { picked: "ta" })).data.language).toBe("ta");
    expect((await adminDb().doc(`customers/${customerUid}`).get()).get("language")).toBe("ta");
    await act(token.customer, "setLanguage", "en");
    expect((await act(token.customer, "startSession")).data.language).toBe("en");
  });

  it("asks for a new token until the token names the role", async () => {
    const uid = "app-late-tech";
    const email = await createLogin(uid, "customer");
    await seedTechnician(uid);
    await adminDb().doc(`technicians/${uid}`).set({ email }, { merge: true });
    const before = await idTokenFor(email);
    expect((await act(before, "startSession")).data).toMatchObject({ user: { role: "technician" }, refreshToken: true });
    expect((await act(await idTokenFor(email), "startSession")).data.refreshToken).toBe(false);
  });

  it("tells a suspended person why, and an administrator where to go", async () => {
    const email = await createLogin("app-suspended", "customer");
    const suspended = await idTokenFor(email);
    await adminDb().doc("customers/app-suspended").update({ accountStatus: "suspended" });
    expect((await act(suspended, "startSession")).error).toContain("suspended");
    expect(await see(suspended, "customer/home")).toMatchObject({ status: 401 });
    expect((await act(token.admin, "startSession")).error).toContain("website");
    expect((await act(null, "startSession")).error).toContain("expired");
  });

  it("signs people up and lets them finish an account made elsewhere", async () => {
    const email = "from-the-app@example.com";
    const form = { fullName: "Kamala Silva", email, phoneNumber: "0771110009", password: "Valid1Password", confirmPassword: "Valid1Password", acceptTerms: true, role: "admin" };
    expect((await act(null, "signUp", { ...form, phoneNumber: "12" })).fieldErrors).toHaveProperty("phoneNumber");
    expect(await act(null, "signUp", form)).toMatchObject({ status: 200, ok: true });
    expect((await act(await idTokenFor(email), "startSession")).data.user.role).toBe("customer");

    expect((await act(token.unfinished, "startSession")).data.user.role).toBeNull();
    expect(await see(token.unfinished, "customer/home")).toMatchObject({ status: 403 });
    expect(await act(token.unfinished, "completeProfile", { fullName: "Sunil Fernando", phoneNumber: "0771110010", acceptTerms: true })).toMatchObject({ ok: true });
    expect((await act(token.unfinished, "startSession")).data.user.role).toBe("customer");
  });

  it("stops working when the sign-in is revoked", async () => {
    const email = await createLogin("app-revoked", "customer");
    const old = await idTokenFor(email);
    expect(await see(old, "customer/home")).toMatchObject({ status: 200 });
    await new Promise((r) => setTimeout(r, 1100)); // revocation counts in whole seconds
    await adminAuth().revokeRefreshTokens("app-revoked");
    expect(await see(old, "customer/home")).toMatchObject({ status: 401 });
  });
});

describe("a job, from both apps", () => {
  const ids: Record<string, string> = {};

  it("sends a request and shows it to the right technician without the address", async () => {
    const sent = await act(token.customer, "createServiceRequest", newRequest());
    expect(sent).toMatchObject({ status: 200 });
    ids.request = sent.data.id;
    const queue = await see(token["app-tech"], "technician/requests");
    expect(queue.data.page.items.map((r: { id: string }) => r.id)).toEqual([ids.request]);
    const open = await see(token["app-tech"], "technician/request", `?id=${ids.request}`);
    expect(open.data).toMatchObject({ title: "Dripping kitchen tap", blockedReason: null, conversationId: null, canQuoteAgain: true });
    expect(JSON.stringify([queue, open])).not.toMatch(/Temple Road|0771110001|\+94771110001|Ring the bell|Nimal/);
    // Someone else's request looks the same as a missing one.
    expect(await see(token.stranger, "customer/request", `?id=${ids.request}`)).toMatchObject({ status: 404 });
  });

  it("collects an offer and books it", async () => {
    const visit = { date: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10), timeSlot: "morning" };
    expect(await act(token["app-tech"], "submitVisitOffer", { requestId: ids.request, inspectionFeeLkr: "1500", proposedVisits: [visit], message: "" })).toMatchObject({ ok: true });
    const seen = (await see(token.customer, "customer/request", `?id=${ids.request}`)).data;
    expect(seen.offers).toMatchObject([{ technicianId: "app-tech", inspectionFeeLkr: 1500, technician: { displayName: "app-tech", phoneNumber: null } }]);
    ids.conversation = seen.offers[0].conversationId;

    const chosen = await act(token.customer, "selectVisitOffer", { requestId: ids.request, technicianId: "app-tech", visit, inspectionFeeLkr: 1500 });
    ids.booking = chosen.data.bookingId;
    const job = (await see(token["app-tech"], "technician/job", `?id=${ids.booking}`)).data;
    expect(job.request.address).toMatchObject({ street: "Temple Road" });
    expect(job.booking.stage).toMatchObject({ index: 0, count: 8, label: "Visit booked" });
    expect(await see(token["app-other-tech"], "technician/job", `?id=${ids.booking}`)).toMatchObject({ status: 404 });
    expect(await see(token.stranger, "customer/booking", `?id=${ids.booking}`)).toMatchObject({ status: 404 });
    const mine = (await see(token.customer, "customer/booking", `?id=${ids.booking}`)).data;
    expect(mine.payment).toMatchObject({ settlement: null, status: "awaiting_completion" });
    expect(mine.booking.stages).toHaveLength(8);
    expect((await see(token.customer, "customer/home")).data.jobs).toMatchObject([{ id: ids.booking }]);
    expect((await see(token["app-tech"], "technician/home")).data).toMatchObject({ profile: { displayName: "app-tech" }, jobs: { assigned: [{ id: ids.booking }] }, upcomingVisits: [{ bookingId: ids.booking }] });
  });

  it("speaks the person's language", async () => {
    browser.headers = new Headers({ "accept-language": "si" });
    const job = (await see(token.customer, "customer/booking", `?id=${ids.booking}`)).data;
    expect(job.booking.stage.label).toMatch(/[\u0d80-\u0dff]/);
    expect(job.updates[0].title).toMatch(/[\u0d80-\u0dff]/);
    expect((await see(null, "customer/home")).error).toMatch(/[\u0d80-\u0dff]/);
  });

  it("carries messages and their files to those two people only", async () => {
    const clientKey = randomUUID();
    const path = `messageDrafts/${customerUid}/${clientKey}/1.jpg`;
    await adminStorage().bucket().file(path).save(JPEG, { contentType: "image/jpeg" });
    expect(await act(token.customer, "sendMessage", { conversationId: ids.conversation, clientKey, body: "Please bring a ladder", attachments: [{ storagePath: path, name: "tap.jpg" }] })).toMatchObject({ ok: true });
    const list = (await see(token["app-tech"], "conversations")).data;
    expect(list).toMatchObject([{ id: ids.conversation, preview: "Please bring a ladder", unread: true, other: null, title: "Dripping kitchen tap", bookingId: ids.booking }]);
    expect((await see(token.customer, "conversations")).data).toMatchObject([{ unread: false, other: { name: "app-tech" } }]);
    const chat = (await see(token["app-tech"], "conversation", `?id=${ids.conversation}`)).data;
    expect(chat).toMatchObject({ viewerRole: "technician", posting: { canPost: true }, messages: [{ body: "Please bring a ladder", mine: false }] });
    expect(await see(token["app-other-tech"], "conversation", `?id=${ids.conversation}`)).toMatchObject({ status: 404 });

    const [conversationId, messageId, index] = (chat.messages[0].attachments[0].href as string).split("/").slice(3);
    const open = async (who: string | null) =>
      (await messageFile(new Request("http://localhost/file", { headers: headersFor(who) }), { params: Promise.resolve({ conversationId, messageId, index }) })).status;
    expect(await open(token["app-tech"])).toBe(200);
    expect(await open(token["app-other-tech"])).toBe(404);
    expect(await open("a.b.c")).toBe(401);
    expect(await open(null)).toBe(401);

    await act(token["app-tech"], "markConversationRead", { conversationId: ids.conversation });
    expect((await see(token["app-tech"], "conversations")).data[0].unread).toBe(false);
  });

  it("keeps an administrator's notes on a payment out of the customer's screens", async () => {
    const now = new Date();
    await adminDb().doc("paymentAttempts/HCNOTES").set({
      bookingId: ids.booking, requestId: ids.request, customerId: customerUid, technicianId: "app-tech", title: "Dripping kitchen tap", provider: "test", environment: "test", purpose: "visit_fee",
      amountLkr: 1500, currency: "LKR", status: "pending", providerPending: false, providerPaymentId: null, method: null, statusMessage: "raw provider words", refundedLkr: 0, refundReservedLkr: 0,
      needsReview: true, reviewReason: "Looks odd", reviewNote: "Ask the bank", reviewedBy: "app-admin", lastLookupAt: null, createdAt: now, updatedAt: now, completedAt: null,
    });
    const answers = [await see(token.customer, "customer/payments"), await see(token.customer, "customer/payment", "?id=HCNOTES")];
    expect(answers[1]).toMatchObject({ status: 200, data: { id: "HCNOTES", amountLkr: 1500, status: "pending" } });
    expect(JSON.stringify(answers)).not.toMatch(/Looks odd|Ask the bank|app-admin|raw provider/);
    expect(await see(token.stranger, "customer/payment", "?id=HCNOTES")).toMatchObject({ status: 404 });
  });
});
