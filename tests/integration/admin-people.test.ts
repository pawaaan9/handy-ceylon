import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getDocument } from "@/app/api/admin/technicians/[uid]/documents/[file]/route";
import { parseAuditFilters } from "@/features/admin/audit";
import { listAuditFor, listAuditPage } from "@/features/admin/server/audit";
import { getAdminCustomer, getAdminTechnician, listCustomersPage, listTechniciansPage, revealContact } from "@/features/admin/server/people";
import { getCurrentUser, type CurrentUser } from "@/features/auth/server/dal";
import { cancelBooking } from "@/features/bookings/server/repository";
import { listNotifications } from "@/features/notifications/server/notify";
import { cancelRequestAsAdmin, getRequestForViewer } from "@/features/requests/server/repository";
import { technicianApplicationSchema } from "@/features/technicians/schemas";
import { reinstateTechnician, suspendTechnician } from "@/features/technicians/server/account-control";
import { listApplications, reviewApplication, submitApplication } from "@/features/technicians/server/applications";
import { adminAuth, adminDb } from "@/lib/firebase/admin";

import { createCustomer, resetEmulators, seedCatalogue, seedTechnician, uploadAs } from "./helpers";
import { inspectedJob, read, root, sandbox } from "./payment-helpers";

vi.mock("@/features/auth/server/dal", async (original) => ({ ...(await original<object>()), getCurrentUser: vi.fn() }));

const first = { after: null, trail: [] };
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n");
const admin = { uid: "root", role: "admin" } as CurrentUser;
const everyone = { status: "all", q: null, rawQ: null } as const;
const entries = () => listAuditPage(root, parseAuditFilters({}), first).then((p) => p.items);

beforeEach(async () => {
  sandbox();
  await resetEmulators();
  await seedCatalogue();
  await adminDb().doc("admins/root").set({ uid: "root", accountStatus: "active", displayName: "Ruwan Admin", email: "root@example.com" });
});

async function applicant(documents: string[] = []) {
  const uid = await createCustomer("pat@example.com", "0771112222");
  await adminAuth().updateUser(uid, { emailVerified: true });
  await adminDb().doc(`customers/${uid}`).update({ photoURL: "https://example.test/pat.jpg" });
  const user = { uid, role: "customer" } as CurrentUser;
  const paths = documents.map((name) => `technicianDocuments/${uid}/${name}`);
  await Promise.all(paths.map((p) => uploadAs(p, "application/pdf", PDF)));
  const input = technicianApplicationSchema.parse({
    fullName: "Pat Fernando",
    phoneNumber: "0771112222",
    professionalIntroduction: "Licensed plumber with ten years fixing leaks and fitting water heaters in Kandy.",
    yearsOfExperience: "10",
    serviceCategoryIds: ["plumbing"],
    skills: "PPR pipes, water heaters",
    qualifications: "NVQ Level 4 Plumbing",
    serviceAreas: ["Kandy"],
    district: "Kandy",
    city: "Kandy",
    qualificationDocumentPaths: paths,
  });
  await submitApplication(user, input);
  return { uid, user, input };
}

describe("application decisions", () => {
  it("are all kept, with who decided, when and why", async () => {
    const pat = await applicant();
    await reviewApplication(admin, { applicantUid: pat.uid, submission: 1, decision: "info_requested", requestedInformation: "Upload your NVQ certificate." });
    await submitApplication(pat.user, pat.input);
    await reviewApplication(admin, { applicantUid: pat.uid, submission: 2, decision: "approved", approvalNote: "NVQ and identity card checked." });

    const history = await listAuditFor(root, pat.uid);
    expect(history).toMatchObject([
      { action: "application_approved", actorId: "root", actorName: "Ruwan Admin", reason: "NVQ and identity card checked.", targetLabel: "Pat Fernando" },
      { action: "application_info_requested", reason: "Upload your NVQ certificate." },
    ]);
    expect(history[0].changes).toContainEqual({ field: "Submission", from: null, to: "#2" });
    expect(new Date(history[0].at).getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect((await adminAuth().getUser(pat.uid)).customClaims).toMatchObject({ role: "technician" });
  });

  it("can't be made by the applicant, whatever role they hold", async () => {
    const pat = await applicant();
    const decide = (uid: string, role: CurrentUser["role"]) =>
      reviewApplication({ uid, role } as CurrentUser, { applicantUid: pat.uid, decision: "approved", approvalNote: "I am a good plumber." });
    await expect(decide(pat.uid, "customer")).rejects.toThrow(/Only administrators/);
    await expect(decide(pat.uid, "technician")).rejects.toThrow(/Only administrators/);
    await expect(decide("tom", "technician")).rejects.toThrow(/Only administrators/);
    await expect(decide(pat.uid, "admin")).rejects.toThrow(/your own application/);
    expect((await read(`technicianApplications/${pat.uid}`)).applicationStatus).toBe("pending");
    expect(await entries()).toEqual([]);
  });

  it("apply only to the version the administrator read", async () => {
    const pat = await applicant();
    await reviewApplication(admin, { applicantUid: pat.uid, decision: "rejected", rejectionReason: "The certificate is unreadable." });
    await submitApplication(pat.user, pat.input);
    await expect(
      reviewApplication(admin, { applicantUid: pat.uid, submission: 1, decision: "approved", approvalNote: "Everything checked." }),
    ).rejects.toThrow(/sent again after you opened it/);
  });

  it("can be found by name, email or mobile number", async () => {
    const pat = await applicant();
    const find = async (rawQ: string) => (await listApplications(root, { status: "pending", q: rawQ.toLowerCase(), rawQ }, first)).items.map((a) => a.uid);
    expect(await find("fernando")).toEqual([pat.uid]);
    expect(await find("pat@example.com")).toEqual([pat.uid]);
    expect(await find("0771112222")).toEqual([pat.uid]);
    expect(await find("perera")).toEqual([]);
  });
});

describe("suspension", () => {
  it("keeps every suspension and return with its reason", async () => {
    await seedTechnician("tom", { displayName: "Tom Jayasuriya" });
    const suspend = { technicianUid: "tom", reason: "Two customers reported missed visits." };
    await suspendTechnician(root, suspend);
    await suspendTechnician(root, suspend); // pressed twice
    await reinstateTechnician(root, { technicianUid: "tom", reason: "Both customers confirmed the visits were made." });
    expect(await read("technicians/tom")).toMatchObject({ verificationStatus: "approved", suspension: null });
    const history = await listAuditFor(root, "tom");
    expect(history.map((h) => [h.action, h.reason])).toEqual([
      ["technician_reactivated", "Both customers confirmed the visits were made."],
      ["technician_suspended", "Two customers reported missed visits."],
    ]);
    expect(history[0].changes).toContainEqual({ field: "Was suspended because", from: suspend.reason, to: null });
  });

  it("leaves no trace when it is refused", async () => {
    await seedTechnician("tom");
    await expect(suspendTechnician({ uid: "tina", role: "technician" }, { technicianUid: "tom", reason: "They undercut my prices." })).rejects.toThrow(/Only administrators/);
    expect(await entries()).toEqual([]);
  });
});

describe("private details", () => {
  it("are masked in every list and page, and searching by them still works", async () => {
    const alice = await createCustomer("alice@example.com", "0771234567");
    await seedTechnician("tom", { phoneNumber: "+94719876543" });
    const seen = JSON.stringify([
      await listCustomersPage(root, everyone, first),
      await listTechniciansPage(root, everyone, first),
      await getAdminCustomer(root, alice),
      await getAdminTechnician(root, "tom"),
    ]);
    expect(seen).not.toMatch(/alice@example|771234567|tom@example|719876543/);
    const found = async (rawQ: string) => (await listCustomersPage(root, { status: "all", q: rawQ.toLowerCase(), rawQ }, first)).items.map((c) => c.uid);
    expect(await found("alice@example.com")).toEqual([alice]);
    expect(await found("077 123 4567")).toEqual([alice]);
    expect(await found("0779999999")).toEqual([]);
  });

  it("are shown only to an administrator, after recording why", async () => {
    const job = await inspectedJob();
    const reason = "Helping with a support case";
    expect(await revealContact(root, { type: "customer", id: job.alice, reason })).toMatchObject({ email: "alice@example.com", phoneNumber: "077 123 4567", address: null });
    const request = await revealContact(root, { type: "request", id: job.requestId, reason });
    expect(request.address?.join(" ")).toMatch(/Temple Road/);
    expect((await entries()).map((e) => [e.action, e.targetId, e.reason])).toEqual([
      ["contact_viewed", job.requestId, reason],
      ["contact_viewed", job.alice, reason],
    ]);
    // The log says whose details were opened, never what they are.
    expect(JSON.stringify(await entries())).not.toMatch(/alice@example|1234567|Temple/);
    for (const role of ["customer", "technician", null] as const) {
      await expect(revealContact({ uid: "tom", role }, { type: "customer", id: job.alice, reason })).rejects.toThrow(/Only administrators/);
    }
  });

  it("include documents, which open one at a time and are recorded", async () => {
    const pat = await applicant(["1-nvq.pdf"]);
    await uploadAs(`technicianDocuments/${pat.uid}/9-unlisted.pdf`, "application/pdf", PDF);
    const open = (file: string, uid = pat.uid) =>
      getDocument(new Request("https://shop.example/x"), { params: Promise.resolve({ uid, file }) } as Parameters<typeof getDocument>[1]);

    vi.mocked(getCurrentUser).mockResolvedValue(null);
    expect((await open("1-nvq.pdf")).status).toBe(401);
    vi.mocked(getCurrentUser).mockResolvedValue({ uid: "tom", role: "technician" } as CurrentUser);
    expect((await open("1-nvq.pdf")).status).toBe(404);
    expect(await entries()).toEqual([]);

    vi.mocked(getCurrentUser).mockResolvedValue(admin);
    const file = await open("1-nvq.pdf");
    expect(file.status).toBe(200);
    expect(file.headers.get("cache-control")).toContain("no-store");
    expect(Buffer.from(await file.arrayBuffer()).equals(PDF)).toBe(true);
    expect((await open("9-unlisted.pdf")).status).toBe(404); // in the folder, but not on the application
    expect(await entries()).toMatchObject([{ action: "document_viewed", targetId: pat.uid }]);
  });
});

describe("cancelling for someone", () => {
  it("closes an open request with a reason the customer sees", async () => {
    const job = await inspectedJob();
    await adminDb().doc(`serviceRequests/${job.requestId}`).update({ status: "open", bookingId: null, bookingStatus: null, selectedTechnicianId: null });
    const input = { requestId: job.requestId, reason: "The customer asked us by phone to cancel it." };
    await expect(cancelRequestAsAdmin({ uid: "tom", role: "technician" }, input)).rejects.toThrow(/Only administrators/);
    await cancelRequestAsAdmin(root, input);
    expect(await getRequestForViewer({ uid: job.alice, role: "customer" }, job.requestId)).toMatchObject({ status: "cancelled", cancellation: { by: "admin", reason: "handy_ceylon", note: input.reason } });
    expect((await listNotifications(job.alice))[0].body).toContain(input.reason);
    expect(await listAuditFor(root, job.requestId)).toMatchObject([{ action: "request_cancelled", reason: input.reason }]);
    await cancelRequestAsAdmin(root, input); // pressed twice
    expect(await listAuditFor(root, job.requestId)).toHaveLength(1);
  });

  it("records a cancelled job without touching its earlier history", async () => {
    const job = await inspectedJob();
    const history = async () => (await adminDb().collection(`bookings/${job.bookingId}/statusHistory`).orderBy("at").get()).docs.map((d) => d.data());
    const before = await history();
    await cancelBooking(root, { bookingId: job.bookingId, reason: "The house was sold before the work began." });
    const after = await history();
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after).toHaveLength(before.length + 1);
    expect(await listAuditFor(root, job.bookingId)).toMatchObject([{ action: "job_cancelled", reason: "The house was sold before the work began." }]);
  });
});

describe("audit log", () => {
  it("filters by kind, administrator and record, and pages without skipping", async () => {
    await seedTechnician("tom");
    await seedTechnician("tina");
    const sam = { uid: "sam", role: "admin" } as const;
    await suspendTechnician(root, { technicianUid: "tom", reason: "Reported by two customers." });
    await suspendTechnician(sam, { technicianUid: "tina", reason: "Licence has expired this week." });
    await revealContact(sam, { type: "technician", id: "tina", reason: "A safety concern" });
    const list = async (params: Record<string, string>) => (await listAuditPage(root, parseAuditFilters(params), first)).items.map((e) => `${e.action}:${e.targetId}`);
    expect(await list({ group: "technicians" })).toEqual(["technician_suspended:tina", "technician_suspended:tom"]);
    expect(await list({ admin: "sam" })).toEqual(["contact_viewed:tina", "technician_suspended:tina"]);
    expect(await list({ record: "tom" })).toEqual(["technician_suspended:tom"]);
    expect(await list({ admin: "root", group: "privacy" })).toEqual([]);
    const one = await listAuditPage(root, parseAuditFilters({}), first, 2);
    const two = await listAuditPage(root, parseAuditFilters({}), { after: one.nextAfter, trail: [] }, 2);
    expect([...one.items, ...two.items].map((e) => e.targetId)).toEqual(["tina", "tina", "tom"]);
    await expect(listAuditPage({ uid: "tom", role: "technician" }, parseAuditFilters({}), first)).rejects.toThrow(/Only administrators/);
  });

  it("shows who was made an administrator by the server script", async () => {
    const uid = await createCustomer("sam@example.com", "0775556666");
    await adminAuth().updateUser(uid, { emailVerified: true });
    const run = (...args: string[]) =>
      promisify(execFile)("node", ["scripts/grant-admin.mjs", "sam@example.com", ...args], { env: { ...process.env, FIREBASE_ADMIN_PROJECT_ID: "demo-handy-ceylon" } });
    await run();
    expect((await adminAuth().getUser(uid)).customClaims).toMatchObject({ role: "admin" });
    await run("--revoke");
    expect((await adminAuth().getUser(uid)).customClaims).toMatchObject({ role: "customer" });
    expect(await listAuditFor(root, uid)).toMatchObject([
      { action: "admin_revoked", actorName: "Server script" },
      { action: "admin_granted", actorName: "Server script" },
    ]);
  });
});
