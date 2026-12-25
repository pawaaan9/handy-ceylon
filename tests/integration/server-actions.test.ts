import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import * as addresses from "@/features/addresses/server/actions";
import * as admin from "@/features/admin/server/actions";
import * as auth from "@/features/auth/server/actions";
import { MAX_SIGN_IN_AGE_SECONDS } from "@/features/auth/constants";
import type { UserRole } from "@/features/auth/roles";
import * as bookings from "@/features/bookings/server/actions";
import * as catalogue from "@/features/catalogue/server/actions";
import * as customers from "@/features/customers/server/actions";
import * as messages from "@/features/messages/server/actions";
import * as notifications from "@/features/notifications/server/actions";
import * as payments from "@/features/payments/server/actions";
import * as requests from "@/features/requests/server/actions";
import * as reviews from "@/features/reviews/server/actions";
import * as support from "@/features/support/server/actions";
import * as technicians from "@/features/technicians/server/actions";
import * as users from "@/features/users/server/actions";
import * as language from "@/i18n/actions";
import { reviewApplication } from "@/features/technicians/server/applications";
import type { ActionResult } from "@/lib/action-result";
import { adminAuth, adminDb } from "@/lib/firebase/admin";

import { addressInput, createCustomer, resetEmulators, seedCatalogue, seedTechnician } from "./helpers";
import { browser, createLogin, idTokenFor } from "./sessions";

/*
 * The boundary a browser reaches: Server Actions called with a real session
 * cookie. Everything below them trusts the role these checks establish.
 */
vi.mock("next/headers", async () => (await import("./sessions")).nextHeaders);
vi.mock("next/server", async (original) => ({ ...(await original<object>()), connection: async () => undefined }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn(), cacheLife: vi.fn(), cacheTag: vi.fn() }));

const C = "customer", T = "technician", A = "admin";
type Who = UserRole | "signed out" | "no profile";

/**
 * Who may call each action. A new action has to be added here, which is the
 * moment to decide it. The public ones have tests of their own below.
 */
const allowed: Record<string, readonly Who[]> = {
  // addresses, customers, requests
  createAddressAction: [C], updateAddressAction: [C], deleteAddressAction: [C], setDefaultAddressAction: [C],
  updateCustomerProfileAction: [C],
  createServiceRequestAction: [C], cancelServiceRequestAction: [C], adminCancelRequestAction: [A],
  // auth and users
  restoreClientSessionAction: [C, T, A, "no profile"], syncLinkedEmailAction: [C, T, A, "no profile"],
  requestVerificationEmailAction: [C, T, A, "no profile"],
  completeProfileAction: ["no profile"], setProfilePhotoAction: [C, T, A], removeProfilePhotoAction: [C, T, A],
  // bookings
  acceptUrgentRequestAction: [T], declineRequestAction: [T], setAvailabilityAction: [T],
  bookingStepAction: [C, T], cancelBookingAction: [C, T, A],
  submitQuotationAction: [T], decideQuotationAction: [C],
  submitVisitOfferAction: [T], withdrawVisitOfferAction: [T], selectVisitOfferAction: [C],
  submitRemoteQuotationAction: [T], withdrawRemoteQuotationAction: [T], selectRemoteQuotationAction: [C],
  requestRescheduleAction: [C, T], respondRescheduleAction: [C, T], withdrawRescheduleAction: [C, T],
  requestCompletionAction: [T], withdrawCompletionAction: [T],
  confirmCompletionAction: [C], disputeCompletionAction: [C], decideCompletionAction: [A],
  // payments
  startCheckoutAction: [C], refreshPaymentAction: [C], simulatePaymentAction: [C], requestRefundAction: [C],
  reportCashAction: [T], respondCashAction: [C, T],
  reducePriceAction: [A], issueRefundAction: [A], rejectRefundAction: [A], resolveRefundAction: [A],
  resolveReviewAction: [A], lookupPaymentAction: [A], recordSettlementAction: [A],
  // messages and notifications
  sendMessageAction: [C, T], markConversationReadAction: [C, T], setBlockAction: [C, T], reportConversationAction: [C, T],
  decideReportAction: [A],
  markNotificationsReadAction: [C, T, A], retryDeliveryAction: [A], sendTestEmailAction: [A],
  // support and reviews
  openCaseAction: [C], replyToCaseAction: [C, T], withdrawCaseAction: [C],
  takeCaseAction: [A], replyAsAdminAction: [A], addNoteAction: [A], resolveCaseAction: [A], reopenCaseAction: [A],
  submitReviewAction: [C], editReviewAction: [C], reportReviewAction: [C, T], moderateReviewAction: [A],
  // technicians
  submitTechnicianApplicationAction: [C], reviewTechnicianApplicationAction: [A], discardDocumentAction: [C, T],
  updateTechnicianContactAction: [T], updateTechnicianAboutAction: [T], updateTechnicianServicesAction: [T],
  updateTechnicianCredentialsAction: [T], updateTechnicianScheduleAction: [T],
  addTechnicianDocumentsAction: [T], removeTechnicianDocumentAction: [T],
  suspendTechnicianAction: [A], reinstateTechnicianAction: [A],
  // admin and catalogue
  revealContactAction: [A],
  refreshCatalogueAction: [A], createCategoryAction: [A], updateCategoryAction: [A], saveSubcategoryAction: [A],
  createServiceAction: [A], updateServiceAction: [A], setCatalogueActiveAction: [A],
  setCategoryImageAction: [A], removeCategoryImageAction: [A],
};
const publicActions = ["signUpAction", "createSessionAction", "signOutAction", "requestPasswordResetAction", "setLanguageAction"];

type Action = (...args: unknown[]) => Promise<ActionResult<unknown>>;
const modules = [addresses, admin, auth, bookings, catalogue, customers, language, messages, notifications, payments, requests, reviews, support, technicians, users];
const actions = Object.assign({}, ...modules) as Record<string, Action>;

const REFUSED = /do not have permission|session has expired|Finish setting up your account|account is already set up/;

/** Signs in through the app and keeps the cookie, like a browser. */
async function signIn(email: string): Promise<string> {
  browser.cookie = null;
  const result = await auth.createSessionAction({ idToken: await idTokenFor(email), remember: false });
  if (!result.ok) throw new Error(result.error);
  return browser.cookie!;
}

beforeEach(() => {
  browser.cookie = null;
  browser.jar.clear();
  browser.headers = new Headers();
});

describe("who may call each action", () => {
  const cookies = {} as Record<Who, string | null>;
  beforeAll(async () => {
    await resetEmulators();
    await seedCatalogue();
    await seedTechnician("tess");
    cookies["signed out"] = null;
    cookies.customer = await signIn(await createLogin("cora", "customer"));
    cookies.technician = await signIn(await createLogin("tess", "technician"));
    cookies.admin = await signIn(await createLogin("root", "admin"));
    cookies["no profile"] = await signIn(await createLogin("newcomer", "none"));
  });

  it("is decided for every action there is", () => {
    expect(Object.keys(actions).sort()).toEqual([...Object.keys(allowed), ...publicActions].sort());
  });

  it.each(["signed out", "no profile", "customer", "technician", "admin"] as const)("%s", async (who) => {
    const wrong: string[] = [];
    for (const [name, roles] of Object.entries(allowed)) {
      browser.cookie = cookies[who];
      // Empty input: allowed callers get as far as validation, nobody changes anything.
      const result = await actions[name]({}, {});
      const refused = !result.ok && REFUSED.test(result.error);
      if (refused === roles.includes(who)) wrong.push(`${name}: ${result.ok ? "ran" : result.error}`);
    }
    expect(wrong).toEqual([]);
  });

  it("doesn't change when the caller claims another role", async () => {
    browser.cookie = cookies.customer;
    const forged = { role: "admin", uid: "root", actorId: "root", customerId: "root", technicianId: "tess", accountStatus: "active" };
    for (const [name, roles] of Object.entries(allowed)) {
      if (roles.includes(C)) continue;
      expect(await actions[name](forged, forged), name).toMatchObject({ ok: false, error: expect.stringMatching(REFUSED) });
    }
    // Nor do extra fields in a permitted form.
    const saved = await customers.updateCustomerProfileAction({ fullName: "Cora Silva", phoneNumber: "0771230000", ...forged, uid: "someone-else" });
    expect(saved).toMatchObject({ ok: true });
    expect((await adminDb().doc("customers/cora").get()).data()).toMatchObject({ uid: "cora", displayName: "Cora Silva" });
    expect((await adminDb().doc("customers/cora").get()).get("role")).toBeUndefined();
    expect((await adminDb().doc("admins/cora").get()).exists).toBe(false);
  });
});

describe("sessions", () => {
  beforeEach(async () => {
    await resetEmulators();
    await seedCatalogue();
  });

  const myAddress = () => addresses.createAddressAction({ ...addressInput(), contactNumber: "0771234567", latitude: "", longitude: "" });

  it("need a genuine, recent sign-in", async () => {
    const email = await createLogin("cora", "customer");
    const idToken = await idTokenFor(email);
    for (const token of ["not-a-token-at-all-but-long-enough", `${idToken.slice(0, -4)}`.replace(/\.[^.]*\./, ".e30.")]) {
      expect(await auth.createSessionAction({ idToken: token, remember: true })).toMatchObject({ ok: false });
    }
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + (MAX_SIGN_IN_AGE_SECONDS + 60) * 1000 });
    try {
      expect(await auth.createSessionAction({ idToken, remember: true })).toMatchObject({ ok: false });
    } finally {
      vi.useRealTimers();
    }
    expect(browser.cookie).toBeNull();

    // A cookie someone made up is no session either.
    browser.cookie = "forged.cookie.value";
    expect(await myAddress()).toMatchObject({ ok: false, error: expect.stringMatching(/session has expired/) });
  });

  it("stop working at once when the account is suspended, disabled or signed out everywhere", async () => {
    const email = await createLogin("cora", "customer");
    const cookie = await signIn(email);
    expect(await myAddress()).toMatchObject({ ok: true });

    await adminDb().doc("customers/cora").update({ accountStatus: "suspended" });
    expect(await myAddress()).toMatchObject({ ok: false, error: expect.stringMatching(/session has expired/) });
    expect(await auth.createSessionAction({ idToken: await idTokenFor(email), remember: false })).toMatchObject({ ok: false, error: expect.stringMatching(/suspended/) });

    await adminDb().doc("customers/cora").update({ accountStatus: "active" });
    browser.cookie = cookie;
    expect(await myAddress()).toMatchObject({ ok: true });
    await adminAuth().updateUser("cora", { disabled: true });
    expect(await myAddress()).toMatchObject({ ok: false });
    await adminAuth().updateUser("cora", { disabled: false });

    await new Promise((r) => setTimeout(r, 1100)); // revocation works in whole seconds
    await adminAuth().revokeRefreshTokens("cora");
    browser.cookie = cookie;
    expect(await myAddress()).toMatchObject({ ok: false, error: expect.stringMatching(/session has expired/) });
  });

  it("follow the recorded role, whatever the token's claim says", async () => {
    // An administrator claim without an administrator record gives nothing.
    const email = await createLogin("cora", "customer");
    await adminAuth().setCustomUserClaims("cora", { role: "admin" });
    await signIn(email);
    expect(await admin.revealContactAction({})).toMatchObject({ ok: false, error: expect.stringMatching(/permission/) });
    expect((await adminAuth().getUser("cora")).customClaims).toEqual({ role: "customer" }); // put right at sign-in
  });

  it("put a role claim right that an approval couldn't update", async () => {
    await createLogin("root", "admin");
    const email = await createLogin("pat", "customer", { photoURL: "https://example.test/pat.jpg" });
    await signIn(email);
    const now = new Date();
    await adminDb().doc("technicianApplications/pat").set({
      uid: "pat", displayName: "Pat", email, phoneNumber: "+94771112222", photoURL: null, professionalIntroduction: "Plumber", yearsOfExperience: 4,
      serviceCategoryIds: ["plumbing"], skills: ["Pipes"], qualifications: null, serviceAreas: ["Kandy"], district: "Kandy", city: "Kandy",
      qualificationDocumentPaths: [], applicationStatus: "pending", submissionCount: 1, submittedAt: now, updatedAt: now,
    });
    const claims = vi.spyOn(adminAuth(), "setCustomUserClaims").mockRejectedValueOnce(new Error("Auth is down"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    // The approval is saved, so the administrator isn't told it failed.
    await expect(reviewApplication({ uid: "root", role: "admin" } as never, { applicantUid: "pat", decision: "approved" })).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/claim/), "pat", expect.any(Error));
    claims.mockRestore();
    log.mockRestore();
    expect((await adminAuth().getUser("pat")).customClaims).toEqual({ role: "customer" });

    // The same session is a technician's straight away, and the browser's token catches up.
    expect(await technicians.updateTechnicianAboutAction({})).toMatchObject({ ok: false, fieldErrors: expect.any(Object) });
    expect(await auth.restoreClientSessionAction()).toMatchObject({ ok: true });
    expect((await adminAuth().getUser("pat")).customClaims).toEqual({ role: "technician" });
  });
});

describe("signing up", () => {
  beforeEach(resetEmulators);
  let n = 0;
  const form = (overrides: Record<string, unknown> = {}) => ({
    fullName: "Nimal Perera", email: `new${++n}@example.com`, phoneNumber: `07712${String(n).padStart(5, "0")}`,
    password: "Valid1Password", confirmPassword: "Valid1Password", acceptTerms: true, ...overrides,
  });

  it("only ever makes a customer", async () => {
    expect(await auth.signUpAction(form({ role: "admin", accountStatus: "active", customClaims: { role: "admin" } }))).toMatchObject({ ok: true });
    const user = await adminAuth().getUserByEmail(`new${n}@example.com`);
    expect(user.customClaims).toEqual({ role: "customer" });
    expect(user.emailVerified).toBe(false);
    for (const other of ["admins", "technicians"]) expect((await adminDb().doc(`${other}/${user.uid}`).get()).exists).toBe(false);
  });

  it("is limited per network, counting failed tries, without keeping the address", async () => {
    browser.headers = new Headers({ "x-forwarded-for": "203.0.113.9" });
    await createCustomer("taken@example.com", "0770000001");
    const results = [];
    for (let i = 0; i < 21; i++) results.push(await auth.signUpAction(form({ email: "taken@example.com" })));
    expect(results.slice(0, 20).every((r) => !r.ok && /already exists/.test(r.error))).toBe(true);
    expect(results[20]).toMatchObject({ ok: false, error: expect.stringMatching(/Too many sign-ups/) });

    browser.headers = new Headers({ "x-forwarded-for": "203.0.113.10" });
    expect(await auth.signUpAction(form())).toMatchObject({ ok: true });
    const counters = await adminDb().collection("rateLimits").get();
    expect(counters.size).toBe(2);
    expect(JSON.stringify(counters.docs.map((d) => [d.id, d.data()]))).not.toContain("203.0.113");
  });
});
