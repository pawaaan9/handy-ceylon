import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getFile } from "@/app/api/support/[caseId]/[eventId]/[index]/route";
import { getCurrentUser, type CurrentUser } from "@/features/auth/server/dal";
import { disputeCompletion, requestCompletion } from "@/features/bookings/server/completion";
import { disputeCompletionSchema } from "@/features/bookings/schemas";
import { listNotifications } from "@/features/notifications/server/notify";
import { reportCash } from "@/features/payments/server/cash";
import { reducePrice } from "@/features/payments/server/adjustments";
import { getPaymentView } from "@/features/payments/server/queries";
import { issueRefund, resolveRefund } from "@/features/payments/server/refunds";
import { recordSettlement } from "@/features/payments/server/settlements";
import {
  addNote,
  countOpenCases,
  getAdminCase,
  listBookingCases,
  listCasesPage,
  reopenCase,
  replyAsAdmin,
  resolveCase,
  takeCase,
} from "@/features/support/server/admin";
import { getCase, listCasesForBooking, listOwnCases, openCase, openCaseFile, replyToCase, withdrawCase } from "@/features/support/server/repository";
import { openCaseSchema, replySchema } from "@/features/support/schemas";
import { adminDb, adminStorage } from "@/lib/firebase/admin";

import { completionInput, createCustomer, resetEmulators, seedCatalogue, uploadAs } from "./helpers";
import {
  account,
  answerCash,
  completedJob,
  inspectedJob,
  ledger,
  payOnline,
  read,
  REPAIRS,
  root,
  sandbox,
  stubPayHere,
  VISIT_FEE,
  workingJob,
} from "./payment-helpers";

vi.mock("@/features/auth/server/dal", async (original) => ({ ...(await original<object>()), getCurrentUser: vi.fn() }));

const TOTAL = VISIT_FEE + REPAIRS;
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n");
const first = { after: null, trail: [] };
const sam = { uid: "sam", role: "admin" } as const;
let n = 0;
const key = () => `support-key-${Date.now()}-${++n}`;
const NOTE = "PRIVATE: third complaint about this technician";

beforeEach(async () => {
  sandbox();
  await resetEmulators();
  await seedCatalogue();
  for (const uid of ["root", "sam"]) {
    await adminDb().doc(`admins/${uid}`).set({ uid, accountStatus: "active", displayName: uid, email: `${uid}@example.com` });
  }
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const caseInput = (bookingId: string, overrides: Record<string, unknown> = {}) =>
  openCaseSchema.parse({ bookingId, category: "work", description: "The tap started leaking again the next morning.", attachments: [], submissionKey: key(), ...overrides });
const reply = (caseId: string, body = "It also drips at night.") => replySchema.parse({ caseId, body, attachments: [], submissionKey: key() });
const resolution = (caseId: string, outcome: "refunded" | "price_reduced" | "put_right" | "advice" | "no_action") => ({
  caseId,
  resolution: outcome,
  note: "We looked at both sides and settled it.",
});
const refundInput = (attemptId: string, amountLkr: number, caseId?: string) => ({
  attemptId,
  amountLkr,
  reason: "Part of the work has to be redone",
  submissionKey: key(),
  requestId: undefined,
  caseId,
});

async function reportedJob() {
  const job = await completedJob();
  const { id: caseId } = await openCase(job.alice, caseInput(job.bookingId));
  return { ...job, caseId };
}
async function disputedJob() {
  const job = await workingJob();
  const { id: completionId } = await requestCompletion("tom", completionInput(job.bookingId));
  const { caseId } = await disputeCompletion(
    job.alice,
    disputeCompletionSchema.parse({ bookingId: job.bookingId, completionId, submissionKey: key(), description: "Water still comes out under the sink.", attachments: [] }),
  );
  return { ...job, caseId };
}

describe("reporting a problem", () => {
  it("saves one case about the customer's own booking and tells administrators, not the technician", async () => {
    const { alice, bookingId, requestId } = await completedJob();
    const bob = await createCustomer("bob@example.com", "0777654321");
    for (const uid of [bob, "tom"]) await expect(openCase(uid, caseInput(bookingId))).rejects.toThrow(/could not be found/);
    const before = (await listNotifications("tom")).length;
    const input = caseInput(bookingId, { category: "technician" });
    const ids = await Promise.all([openCase(alice, input), openCase(alice, input)]);
    expect(ids[0]).toEqual(ids[1]);
    expect((await adminDb().collection("supportCases").get()).size).toBe(1);
    const saved = await read(`supportCases/${ids[0].id}`);
    expect(saved).toMatchObject({ kind: "report", category: "technician", description: input.description, bookingId, requestId, customerId: alice, status: "open", assignedTo: null, resolvedAt: null });
    expect(await listNotifications("root")).toMatchObject([{ type: "admin_alert", link: `/admin/support/${ids[0].id}` }]);
    expect(await listNotifications("tom")).toHaveLength(before);
  });

  it("needs a category, a real description and a booking", () => {
    const valid = { bookingId: "b1", category: "payment", description: "I was charged twice for one visit.", attachments: [], submissionKey: key() };
    expect(openCaseSchema.safeParse(valid).success).toBe(true);
    for (const bad of [{ category: "anger" }, { category: undefined }, { description: "Bad" }, { bookingId: "" }, { bookingId: "../x" }]) {
      expect(openCaseSchema.safeParse({ ...valid, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("limits new cases per day", async () => {
    const { alice, bookingId } = await completedJob();
    for (let i = 0; i < 5; i++) await openCase(alice, caseInput(bookingId));
    await expect(openCase(alice, caseInput(bookingId))).rejects.toThrow(/several cases today/);
    expect(await listCasesForBooking(alice, bookingId)).toHaveLength(5);
  });

  it("changes no money and nothing about the job", async () => {
    const job = await completedJob();
    const { orderId } = await payOnline(job, TOTAL);
    const snapshot = async () => [await account(job.bookingId), await read(`paymentAttempts/${orderId}`), await read(`bookings/${job.bookingId}`), await ledger(job.bookingId)];
    const before = await snapshot();
    const calls = stubPayHere(() => Response.json({ status: 1, data: 1 }));
    const { id } = await openCase(job.alice, caseInput(job.bookingId, { category: "payment", description: "Please give me all of my money back now." }));
    await replyToCase({ uid: job.alice, role: "customer" }, reply(id));
    await replyAsAdmin(root, { caseId: id, body: "We're looking into it.", next: "investigating", submissionKey: key() });
    await resolveCase(root, resolution(id, "no_action"));
    expect(await snapshot()).toEqual(before);
    expect(calls).toEqual([]);
    expect((await adminDb().collection("refunds").get()).empty).toBe(true);
  });
});

describe("who can see a case", () => {
  it("keeps a report between the customer and Handy Ceylon", async () => {
    const { alice, bookingId, caseId } = await reportedJob();
    const bob = await createCustomer("bob@example.com", "0777654321");
    expect(await getCase({ uid: alice, role: "customer" }, caseId)).toMatchObject({ id: caseId, allowed: { reply: true, withdraw: true } });
    expect(await getCase({ uid: "tom", role: "technician" }, caseId)).toBeNull();
    expect(await getCase({ uid: bob, role: "customer" }, caseId)).toBeNull();
    expect(await listCasesForBooking(bob, bookingId)).toEqual([]);
    expect((await listOwnCases(bob, first)).items).toEqual([]);
    expect((await listOwnCases(bob, { after: caseId, trail: [] })).items).toEqual([]);
    expect((await listOwnCases(alice, first)).items.map((c) => c.id)).toEqual([caseId]);
    await expect(replyToCase({ uid: "tom", role: "technician" }, reply(caseId))).rejects.toThrow(/could not be found/);
    await expect(replyToCase({ uid: bob, role: "customer" }, reply(caseId))).rejects.toThrow(/could not be found/);
    await expect(withdrawCase(bob, caseId)).rejects.toThrow(/could not be found/);
    await expect(withdrawCase("tom", caseId)).rejects.toThrow(/could not be found/);
  });

  it("lets the technician follow and answer a disagreement about their own job only", async () => {
    const { alice, bookingId, caseId } = await disputedJob();
    expect(await getCase({ uid: "tom", role: "technician" }, caseId)).toMatchObject({ kind: "completion_dispute", allowed: { reply: true, withdraw: false } });
    expect(await getCase({ uid: "tina", role: "technician" }, caseId)).toBeNull();
    await replyToCase({ uid: "tom", role: "technician" }, reply(caseId, "I can come back tomorrow morning."));
    expect((await listNotifications(alice))[0]).toMatchObject({ type: "support", link: `/customer/support/${caseId}` });
    await expect(withdrawCase(alice, caseId)).rejects.toThrow(/Confirm the job/);
    // A separate report about the same job stays hidden from them.
    const { id: privateId } = await openCase(alice, caseInput(bookingId, { category: "technician" }));
    expect(await getCase({ uid: "tom", role: "technician" }, privateId)).toBeNull();
  });

  it("never gives internal notes to the customer or the technician", async () => {
    const { alice, caseId } = await disputedJob();
    await takeCase(root, caseId);
    const note = { caseId, body: NOTE, submissionKey: key() };
    await Promise.all([addNote(root, note), addNote(root, note)]);
    const before = [await listNotifications(alice), await listNotifications("tom")];
    for (const viewer of [{ uid: alice, role: "customer" as const }, { uid: "tom", role: "technician" as const }]) {
      const view = await getCase(viewer, caseId);
      expect(JSON.stringify(view)).not.toMatch(/PRIVATE|internal|Took the case/);
      expect(JSON.stringify(view)).not.toContain("root"); // nor who is on it
    }
    expect(JSON.stringify(before)).not.toContain("PRIVATE");
    expect(JSON.stringify(await read(`supportCases/${caseId}`))).not.toContain("PRIVATE");
    const admin = (await getAdminCase(root, caseId))!;
    expect(admin.internal.map((x) => [x.type, x.adminName, x.body])).toEqual([
      ["note", "root", NOTE], // once, though it was sent twice
      ["assigned", "root", "Took the case"],
    ]);
    expect(admin.internal[0].at).toMatch(/^\d{4}-/);
  });

  it("gives every administrator tool to administrators only", async () => {
    const { bookingId, customer, tom, caseId } = await reportedJob();
    for (const actor of [customer, tom]) {
      const attempts = [
        takeCase(actor, caseId),
        replyAsAdmin(actor, { caseId, body: "Hello", next: "investigating", submissionKey: key() }),
        addNote(actor, { caseId, body: "Hello", submissionKey: key() }),
        resolveCase(actor, resolution(caseId, "no_action")),
        reopenCase(actor, { caseId, reason: "Not happy" }),
        getAdminCase(actor, caseId),
        listCasesPage(actor, { group: "open", category: null }, first),
        listBookingCases(actor, bookingId),
        countOpenCases(actor),
        reducePrice(actor, { bookingId, caseId, amountLkr: 100, reason: "Because I say so", submissionKey: key() }),
      ];
      for (const attempt of attempts) await expect(attempt).rejects.toThrow(/Only administrators/);
    }
    expect(await read(`supportCases/${caseId}`)).toMatchObject({ status: "open", assignedTo: null });
  });
});

describe("support files", () => {
  it("open only for people in the case, and never from a guessed or borrowed upload", async () => {
    const { alice, bookingId } = await completedJob();
    const bob = await createCustomer("bob@example.com", "0777654321");
    const submissionKey = key();
    const storagePath = `evidenceDrafts/${alice}/${submissionKey}/1-bill.pdf`;
    await uploadAs(storagePath, "application/pdf", PDF);
    await expect(openCase(bob, caseInput(bookingId, { attachments: [{ storagePath, name: "bill.pdf" }], submissionKey }))).rejects.toThrow();
    const { id: caseId } = await openCase(alice, caseInput(bookingId, { attachments: [{ storagePath, name: "bill.pdf" }], submissionKey }));
    const view = (await getCase({ uid: alice, role: "customer" }, caseId))!;
    const [opened] = view.events;
    expect(opened.attachments).toMatchObject([{ name: "bill.pdf", contentType: "application/pdf", href: `/api/support/${caseId}/${opened.id}/0` }]);
    expect(JSON.stringify(view)).not.toContain("supportMedia");
    expect((await adminStorage().bucket().getFiles({ prefix: "evidenceDrafts/" }))[0]).toHaveLength(0);

    const open = (uid: string, role: CurrentUser["role"]) => openCaseFile({ uid, role }, caseId, opened.id, 0);
    expect(await open(alice, "customer")).not.toBeNull();
    expect(await open("root", "admin")).not.toBeNull();
    expect(await open("tom", "technician")).toBeNull();
    expect(await open(bob, "customer")).toBeNull();

    const get = async (user: { uid: string; role: string } | null, index = "0") => {
      vi.mocked(getCurrentUser).mockResolvedValue(user as CurrentUser | null);
      return getFile(new Request("http://localhost/"), { params: Promise.resolve({ caseId, eventId: opened.id, index }) });
    };
    expect((await get(null)).status).toBe(401);
    expect((await get({ uid: bob, role: "customer" })).status).toBe(404);
    expect((await get({ uid: alice, role: "customer" }, "../0")).status).toBe(404);
    const ok = await get({ uid: alice, role: "customer" });
    expect(ok.status).toBe(200);
    expect(Buffer.from(await ok.arrayBuffer())).toEqual(PDF);
  });
});

describe("working a case", () => {
  it("records who did what and when, through to a reopened case", async () => {
    const { alice, caseId } = await reportedJob();
    expect(await countOpenCases(root)).toBe(1);
    await takeCase(root, caseId);
    await takeCase(root, caseId);
    expect((await listCasesPage(root, { group: "mine", category: null }, first)).items).toMatchObject([{ id: caseId, status: "investigating", assignedToName: "root" }]);
    expect((await listCasesPage(sam, { group: "mine", category: null }, first)).items).toEqual([]);
    expect((await listCasesPage(sam, { group: "open", category: "payment" }, first)).items).toEqual([]);

    const question = { caseId, body: "Can you send a photo of the leak?", next: "waiting_for_customer" as const, submissionKey: key() };
    await Promise.all([replyAsAdmin(root, question), replyAsAdmin(root, question)]);
    expect(await countOpenCases(root)).toBe(0); // the customer's turn
    const answer = reply(caseId, "It only leaks at night.");
    await Promise.all([1, 2].map(() => replyToCase({ uid: alice, role: "customer" }, answer)));
    expect((await read(`supportCases/${caseId}`)).status).toBe("investigating");
    expect((await listNotifications("root")).filter((x) => x.title.startsWith("New reply"))).toHaveLength(1);

    await resolveCase(root, resolution(caseId, "advice"));
    await resolveCase(root, resolution(caseId, "advice")); // a retry
    const resolved = await read(`supportCases/${caseId}`);
    expect(resolved).toMatchObject({ status: "resolved", resolution: "advice", resolvedBy: "root" });
    expect(resolved.resolvedAt.toMillis()).toBeGreaterThan(resolved.createdAt.toMillis());
    await expect(resolveCase(sam, resolution(caseId, "no_action"))).rejects.toThrow(/already resolved/);
    await expect(replyToCase({ uid: alice, role: "customer" }, reply(caseId))).rejects.toThrow(/resolved/);
    await expect(replyAsAdmin(root, { ...question, submissionKey: key() })).rejects.toThrow(/Reopen/);

    await reopenCase(sam, { caseId, reason: "The customer sent new photos" });
    expect(await read(`supportCases/${caseId}`)).toMatchObject({ status: "investigating", resolution: null, resolvedAt: null, assignedTo: "sam" });
    const events = (await adminDb().collection(`supportCases/${caseId}/events`).orderBy("at").get()).docs.map((d) => d.data());
    expect(events.map((e) => [e.type, e.actorRole, e.from, e.to])).toEqual([
      ["opened", "customer", null, "open"],
      ["status", "admin", "open", "investigating"],
      ["message", "admin", "investigating", "waiting_for_customer"],
      ["message", "customer", "waiting_for_customer", "investigating"],
      ["resolved", "admin", "investigating", "resolved"], // still there after reopening
      ["reopened", "admin", "resolved", "investigating"],
    ]);
    expect(events.every((e) => e.actorId && e.at)).toBe(true);
  });

  it("lets the customer withdraw a report", async () => {
    const { alice, caseId } = await reportedJob();
    await withdrawCase(alice, caseId);
    await withdrawCase(alice, caseId);
    expect(await read(`supportCases/${caseId}`)).toMatchObject({ status: "resolved", resolution: "withdrawn", resolvedBy: alice });
  });

  it("can't close a disagreement while the job itself is undecided", async () => {
    const { caseId } = await disputedJob();
    await expect(resolveCase(root, resolution(caseId, "put_right"))).rejects.toThrow(/Decide what happens to the job/);
  });
});

describe("refunds from a case", () => {
  it("need an administrator's decision and a confirmed refund before a case can say so", async () => {
    const { alice, customer, bookingId, caseId, ...job } = await reportedJob();
    const { orderId } = await payOnline({ alice, bookingId }, TOTAL);
    await expect(resolveCase(root, resolution(caseId, "refunded"))).rejects.toThrow(/No confirmed refund/);
    await expect(issueRefund(customer, refundInput(orderId, 5000, caseId))).rejects.toThrow(/Only administrators/);
    await expect(issueRefund(job.tom, refundInput(orderId, 5000, caseId))).rejects.toThrow(/Only administrators/);

    // Without API keys the refund is made in PayHere's dashboard, so it's only pending here.
    const { id, status } = await issueRefund(root, refundInput(orderId, 5000, caseId));
    expect(status).toBe("processing");
    expect(await read(`refunds/${id}`)).toMatchObject({ caseId, status: "processing", decidedBy: "root" });
    for (const outcome of ["refunded", "no_action"] as const) {
      await expect(resolveCase(root, resolution(caseId, outcome))).rejects.toThrow(/isn't confirmed yet/);
    }
    const told = async () => (await getCase({ uid: alice, role: "customer" }, caseId))!.events.filter((e) => e.type === "refund").map((e) => e.body);
    expect(await told()).toEqual([]); // nothing claimed before it's confirmed

    await resolveRefund(root, { refundId: id, outcome: "completed", reference: "PH-77", note: null });
    expect(await told()).toEqual([expect.stringMatching(/^\[Test\].*5,000.*refunded to the customer/)]);
    await resolveCase(root, resolution(caseId, "refunded"));
    expect(await read(`supportCases/${caseId}`)).toMatchObject({ status: "resolved", resolution: "refunded" });
    expect((await getAdminCase(root, caseId))!.internal.map((x) => x.type)).toEqual(["refund", "refund"]);
  });

  it("don't count when PayHere refuses, and stay open while its answer is unclear", async () => {
    sandbox({ PAYHERE_APP_ID: "app", PAYHERE_APP_SECRET: "secret" });
    const { alice, bookingId, caseId } = await reportedJob();
    const { orderId } = await payOnline({ alice, bookingId }, TOTAL);
    stubPayHere(() => Response.json({ status: -1, msg: "Insufficient balance" }));
    expect((await issueRefund(root, refundInput(orderId, 5000, caseId))).status).toBe("failed");
    await expect(resolveCase(root, resolution(caseId, "refunded"))).rejects.toThrow(/No confirmed refund/);
    stubPayHere(() => new Response("Bad gateway", { status: 502 }));
    expect((await issueRefund(root, refundInput(orderId, 5000, caseId))).status).toBe("needs_review");
    await expect(resolveCase(root, resolution(caseId, "no_action"))).rejects.toThrow(/isn't confirmed yet/);
    expect((await getCase({ uid: alice, role: "customer" }, caseId))!.events.some((e) => e.type === "refund")).toBe(false);
  });

  it("only link to an open case about the same job", async () => {
    const { alice, bookingId, caseId } = await reportedJob();
    const { orderId } = await payOnline({ alice, bookingId }, TOTAL);
    await adminDb().doc("supportCases/other-case").set({ ...(await read(`supportCases/${caseId}`)), bookingId: "another-job" });
    await expect(issueRefund(root, refundInput(orderId, 100, "other-case"))).rejects.toThrow(/isn't about this job/);
    await resolveCase(root, resolution(caseId, "no_action"));
    await expect(issueRefund(root, refundInput(orderId, 100, caseId))).rejects.toThrow(/Reopen it first/);
    expect(await read(`paymentAttempts/${orderId}`)).toMatchObject({ refundedLkr: 0, refundReservedLkr: 0 });
  });
});

describe("price reductions from a case", () => {
  const reduce = (bookingId: string, caseId: string, amountLkr: number) => ({ bookingId, caseId, amountLkr, reason: "Half the tiling was left undone", submissionKey: key() });

  it("lower an unpaid balance once, and leave the quotation as agreed", async () => {
    const { alice, customer, bookingId, caseId, quotationId } = await reportedJob();
    const quotation = await read(`quotations/${quotationId}`);
    await expect(resolveCase(root, resolution(caseId, "price_reduced"))).rejects.toThrow(/hasn't been reduced/);
    const input = reduce(bookingId, caseId, 7500);
    await Promise.all([reducePrice(root, input), reducePrice(root, input)]);
    expect((await getPaymentView(customer, bookingId))!).toMatchObject({ balanceLkr: TOTAL - 7500 });
    expect((await ledger(bookingId)).filter((e) => e.type === "adjustment")).toMatchObject([{ amountLkr: 7500, effectLkr: 0, actorId: "root", actorRole: "admin" }]);
    expect(await read(`quotations/${quotationId}`)).toEqual(quotation);
    expect((await read(`bookings/${bookingId}`)).agreedTotalLkr).toBe(TOTAL);
    await payOnline({ alice, bookingId }, TOTAL - 7500);
    expect((await account(bookingId)).status).toBe("paid");
    await resolveCase(root, resolution(caseId, "price_reduced"));
  });

  it("can't take off more than is owed, touch money already paid, or skip the case", async () => {
    const { alice, bookingId, caseId, tom } = await reportedJob();
    await expect(reducePrice(root, reduce(bookingId, caseId, TOTAL + 1))).rejects.toThrow(/still owed/);
    await expect(reducePrice(root, reduce(bookingId, "no-case", 100))).rejects.toThrow(/isn't about this job/);
    await reportCash("tom", { bookingId, amountLkr: TOTAL });
    await expect(reducePrice(root, reduce(bookingId, caseId, 100))).rejects.toThrow(/cash payment is waiting/);
    await answerCash(tom, { bookingId, decision: "withdraw", note: null });
    await payOnline({ alice, bookingId }, TOTAL);
    await expect(reducePrice(root, reduce(bookingId, caseId, 100))).rejects.toThrow(/Nothing is owed/);
  });

  it("wait until the job is finished", async () => {
    const { bookingId, caseId } = await disputedJob();
    await expect(reducePrice(root, reduce(bookingId, caseId, 100))).rejects.toThrow(/once the job is finished/);
  });
});

describe("paying the technician", () => {
  it("waits until every case about the job is resolved", async () => {
    const { alice, bookingId, caseId } = await reportedJob();
    await payOnline({ alice, bookingId }, TOTAL);
    const input = { bookingId, expectedPayoutLkr: 24_750, reference: "BANK-1", note: null };
    await expect(recordSettlement(root, input)).rejects.toThrow(/open support case/);
    await resolveCase(root, resolution(caseId, "put_right"));
    await recordSettlement(root, input);
    expect((await read(`settlements/${bookingId}`)).payoutLkr).toBe(24_750);
  });
});

it("a report can be about a job that isn't finished yet", async () => {
  const { alice, bookingId } = await inspectedJob();
  const { id } = await openCase(alice, caseInput(bookingId, { category: "booking", description: "The technician arrived three hours late." }));
  expect(await read(`supportCases/${id}`)).toMatchObject({ category: "booking", status: "open" });
  expect((await read(`bookings/${bookingId}`)).status).toBe("awaiting_customer_approval");
});
