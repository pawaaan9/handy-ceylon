import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getPhoto } from "@/app/api/bookings/[bookingId]/completions/[completionId]/[index]/route";
import { getCurrentUser, type CurrentUser } from "@/features/auth/server/dal";
import { decideCompletionSchema, disputeCompletionSchema } from "@/features/bookings/schemas";
import {
  confirmCompletion,
  decideCompletion,
  disputeCompletion,
  openCompletionPhoto,
  requestCompletion,
  withdrawCompletion,
} from "@/features/bookings/server/completion";
import { remindUnansweredCompletions } from "@/features/bookings/server/reminders";
import { cancelBooking, getBookingView, runBookingStep, submitQuotation } from "@/features/bookings/server/repository";
import { listNotifications } from "@/features/notifications/server/notify";
import { getCase } from "@/features/support/server/repository";
import { adminDb, adminStorage } from "@/lib/firebase/admin";

import { completionInput, createCustomer, resetEmulators, seedCatalogue, seedTechnician, uploadAs } from "./helpers";
import { REPAIRS, VISIT_FEE, inspectedJob, read, root, workingJob } from "./payment-helpers";

vi.mock("@/features/auth/server/dal", async (original) => ({ ...(await original<object>()), getCurrentUser: vi.fn() }));

beforeEach(async () => {
  await resetEmulators();
  await seedCatalogue();
  await adminDb().doc("admins/root").set({ uid: "root", accountStatus: "active", displayName: "Root", email: "root@example.com" });
});

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1]);
const DAY = 86_400_000;
let n = 0;
const key = () => `completion-key-${Date.now()}-${++n}`;
const booking = (id: string) => read(`bookings/${id}`);
const stored = async (prefix: string) => (await adminStorage().bucket().getFiles({ prefix }))[0].map((f) => f.name);
const problem = (bookingId: string, completionId: string, overrides: Record<string, unknown> = {}) =>
  disputeCompletionSchema.parse({ bookingId, completionId, submissionKey: key(), description: "The new pipe still drips under the sink.", attachments: [], ...overrides });
const decision = (bookingId: string, outcome: string) => decideCompletionSchema.parse({ bookingId, outcome, note: "Checked the photos from both sides." });

/** A working job whose completion tom has just asked for. */
async function askedJob() {
  const job = await workingJob();
  const { id: completionId } = await requestCompletion("tom", completionInput(job.bookingId));
  return { ...job, completionId };
}

describe("asking for completion", () => {
  it("doesn't complete the job, count it or make the balance due", async () => {
    const { alice, bookingId, requestId, completionId, quotationId } = await askedJob();
    expect(await booking(bookingId)).toMatchObject({ status: "completion_requested", completedAt: null, currentCompletionId: completionId, completionCount: 1 });
    expect((await read(`serviceRequests/${requestId}`)).bookingStatus).toBe("completion_requested");
    expect((await read(`payments/${bookingId}`)).status).toBe("awaiting_completion");
    expect((await read("technicians/tom")).completedJobs).toBe(0);
    expect(await read(`bookings/${bookingId}/completions/${completionId}`)).toMatchObject({ status: "waiting", quotationId, agreedTotalLkr: VISIT_FEE + REPAIRS });
    expect((await listNotifications(alice))[0]).toMatchObject({ type: "completion_requested", link: `/customer/bookings/${bookingId}` });
  });

  it("is only for the job's own technician, on work in progress", async () => {
    const early = await inspectedJob();
    await seedTechnician("tina");
    await expect(requestCompletion("tom", completionInput(early.bookingId))).rejects.toThrow(/isn't available/);
    const bob = await createCustomer("bob@example.com", "0777654321");
    await resetJob(early.bookingId, "work_in_progress", { acceptedQuotationId: early.quotationId, agreedTotalLkr: 27_500 });
    await expect(requestCompletion("tina", completionInput(early.bookingId))).rejects.toThrow(/could not be found/);
    await expect(requestCompletion(early.alice, completionInput(early.bookingId))).rejects.toThrow(/could not be found/);
    await expect(requestCompletion(bob, completionInput("missing"))).rejects.toThrow(/could not be found/);
    await seedTechnician("tom", { accountStatus: "suspended", verificationStatus: "suspended" });
    await expect(requestCompletion("tom", completionInput(early.bookingId))).rejects.toThrow();
    expect((await booking(early.bookingId)).status).toBe("work_in_progress");
  });

  it("needs an approved quotation behind it", async () => {
    const { bookingId } = await workingJob();
    await resetJob(bookingId, "work_in_progress", { acceptedQuotationId: null });
    await expect(requestCompletion("tom", completionInput(bookingId))).rejects.toThrow(/approved quotation/);
  });

  it("saves a retried or doubled request once", async () => {
    const { bookingId } = await workingJob();
    const input = completionInput(bookingId);
    const results = await Promise.all([requestCompletion("tom", input), requestCompletion("tom", input)]);
    expect(results[0].id).toBe(results[1].id);
    await requestCompletion("tom", input);
    expect((await booking(bookingId)).completionCount).toBe(1);
    expect((await adminDb().collection(`bookings/${bookingId}/completions`).get()).size).toBe(1);
  });

  it("can be taken back to carry on, and a price change still needs that first", async () => {
    const { tom, bookingId, completionId, quotationId } = await askedJob();
    const revise = () =>
      submitQuotation("tom", {
        bookingId,
        submissionKey: key(),
        inspectionFindings: "A second section of pipe is corroded too.",
        lineItems: [{ kind: "labour", description: "More pipe", quantity: 1, unitPriceLkr: 30_000 }],
        estimatedDurationHours: null,
        notes: null,
        revisionReason: "More corrosion was found behind the wall",
      });
    await expect(revise()).rejects.toThrow(/isn't available/);
    // "Start work" can't leave the request hanging: it has to be taken back.
    await expect(runBookingStep(tom, bookingId, "start_work")).rejects.toThrow(/Take back your completion request/);
    expect((await booking(bookingId)).status).toBe("completion_requested");
    await withdrawCompletion("tom", { bookingId, completionId });
    await withdrawCompletion("tom", { bookingId, completionId }); // a retry
    expect((await booking(bookingId)).status).toBe("work_in_progress");
    expect((await read(`bookings/${bookingId}/completions/${completionId}`)).status).toBe("withdrawn");
    await revise();
    expect(await booking(bookingId)).toMatchObject({ status: "awaiting_customer_approval", acceptedQuotationId: quotationId, agreedTotalLkr: 27_500 });
  });
});

describe("the customer's answer", () => {
  it("completes the job once, at the accepted price", async () => {
    const { alice, bookingId, completionId, quotationId, requestId } = await askedJob();
    const before = await read(`quotations/${quotationId}`);
    await Promise.all([confirmCompletion(alice, { bookingId, completionId }), confirmCompletion(alice, { bookingId, completionId })]);
    await confirmCompletion(alice, { bookingId, completionId });
    const done = await booking(bookingId);
    expect(done).toMatchObject({ status: "completed", acceptedQuotationId: quotationId, agreedTotalLkr: 27_500 });
    expect(done.completedAt).not.toBeNull();
    expect(await read(`quotations/${quotationId}`)).toEqual(before); // never edited
    expect((await read("technicians/tom")).completedJobs).toBe(1);
    expect(await read(`payments/${bookingId}`)).toMatchObject({ status: "due", totalDueLkr: 27_500 });
    expect((await read(`serviceRequests/${requestId}`)).bookingStatus).toBe("completed");
    expect(await read(`bookings/${bookingId}/completions/${completionId}`)).toMatchObject({ status: "accepted", decidedBy: alice, decidedByRole: "customer" });
    const events = (await adminDb().collection(`bookings/${bookingId}/statusHistory`).where("to", "==", "completed").get()).docs;
    expect(events.map((e) => e.data())).toEqual([expect.objectContaining({ from: "completion_requested", actorId: alice, actorRole: "customer" })]);
  });

  it("can only come from that customer, about the latest request", async () => {
    const { alice, bookingId, completionId } = await askedJob();
    const bob = await createCustomer("bob@example.com", "0777654321");
    for (const uid of ["tom", bob]) {
      await expect(confirmCompletion(uid, { bookingId, completionId })).rejects.toThrow(/could not be found/);
      await expect(disputeCompletion(uid, problem(bookingId, completionId))).rejects.toThrow(/could not be found/);
    }
    await withdrawCompletion("tom", { bookingId, completionId });
    await expect(confirmCompletion(alice, { bookingId, completionId })).rejects.toThrow(/isn't available/);
    const second = await requestCompletion("tom", completionInput(bookingId));
    await expect(confirmCompletion(alice, { bookingId, completionId })).rejects.toThrow(/updated this/);
    await expect(disputeCompletion(alice, problem(bookingId, completionId))).rejects.toThrow(/updated this/);
    await confirmCompletion(alice, { bookingId, completionId: second.id });
    expect((await booking(bookingId)).status).toBe("completed");
  });

  it("shows each person only what they can do", async () => {
    const { alice, tom, bookingId, completionId } = await askedJob();
    const customer = (await getBookingView({ uid: alice, role: "customer" }, bookingId))!;
    expect(customer.allowed).toMatchObject({ answerCompletionId: completionId, withdrawCompletionId: null, requestCompletion: false, decideCompletion: false, cancel: null });
    const technician = (await getBookingView(tom, bookingId))!;
    expect(technician.allowed).toMatchObject({ steps: [], answerCompletionId: null, withdrawCompletionId: completionId, requestCompletion: false, decideCompletion: false, cancel: null });
    const admin = (await getBookingView(root, bookingId))!;
    expect(admin.allowed).toMatchObject({ answerCompletionId: null, withdrawCompletionId: null, decideCompletion: true, cancel: null });
  });
});

describe("a disagreement", () => {
  it("stops the job and opens a case both can follow, without completing or refunding anything", async () => {
    const { alice, bookingId, completionId } = await askedJob();
    const input = problem(bookingId, completionId);
    const [{ caseId }, again] = await Promise.all([disputeCompletion(alice, input), disputeCompletion(alice, input)]);
    expect(again.caseId).toBe(caseId);
    expect(await booking(bookingId)).toMatchObject({ status: "completion_disputed", disputeCaseId: caseId, completedAt: null });
    expect((await read(`payments/${bookingId}`)).status).toBe("awaiting_completion");
    expect((await adminDb().collection("refunds").get()).empty).toBe(true);
    expect((await adminDb().collection("supportCases").get()).size).toBe(1);
    expect(await read(`supportCases/${caseId}`)).toMatchObject({ kind: "completion_dispute", category: "work", bookingId, customerId: alice, technicianId: "tom", status: "open" });
    expect((await getCase({ uid: "tom", role: "technician" }, caseId))?.events[0]).toMatchObject({ by: "customer", body: input.description });
    expect((await listNotifications("tom"))[0]).toMatchObject({ type: "completion_disputed" });
    expect(await listNotifications("root")).toEqual([expect.objectContaining({ link: `/admin/support/${caseId}` })]);
  });

  it("goes back and forth in one case until the customer agrees, which closes it", async () => {
    const { alice, bookingId, completionId } = await askedJob();
    const { caseId } = await disputeCompletion(alice, problem(bookingId, completionId));
    const second = await requestCompletion("tom", completionInput(bookingId, { notes: "Fitted a new washer and tested it again." }));
    // The first request still says what the customer answered, and that it was the customer.
    expect(await read(`bookings/${bookingId}/completions/${completionId}`)).toMatchObject({
      status: "closed",
      decidedBy: alice,
      decidedByRole: "customer",
      decisionNote: "The new pipe still drips under the sink.",
    });
    const repeat = await disputeCompletion(alice, problem(bookingId, second.id, { description: "It is better, but there is still a slow drip." }));
    expect(repeat.caseId).toBe(caseId);
    const third = await requestCompletion("tom", completionInput(bookingId));
    await confirmCompletion(alice, { bookingId, completionId: third.id });
    expect(await booking(bookingId)).toMatchObject({ status: "completed", completionCount: 3 });
    const closed = await read(`supportCases/${caseId}`);
    expect(closed).toMatchObject({ status: "resolved", resolution: "customer_confirmed", resolvedBy: alice });
    expect(closed.resolvedAt).not.toBeNull();
    const view = (await getCase({ uid: alice, role: "customer" }, caseId))!;
    expect(view.events.map((e) => [e.type, e.by])).toEqual([
      ["opened", "you"],
      ["completion", "technician"],
      ["completion", "you"],
      ["completion", "technician"],
      ["resolved", "you"],
    ]);
  });

  it("can't be ended by the technician", async () => {
    const { alice, tom, bookingId, completionId } = await askedJob();
    await disputeCompletion(alice, problem(bookingId, completionId));
    await expect(confirmCompletion("tom", { bookingId, completionId })).rejects.toThrow();
    await expect(withdrawCompletion("tom", { bookingId, completionId })).rejects.toThrow(/isn't available/);
    await expect(cancelBooking(tom, { bookingId, reason: "Don't want to come back" })).rejects.toThrow(/can't cancel/);
    await expect(decideCompletion(tom, decision(bookingId, "completed"))).rejects.toThrow(/administrators/);
    expect((await booking(bookingId)).status).toBe("completion_disputed");
  });

  it("is decided by an administrator, and only while there's something to decide", async () => {
    const { alice, customer, bookingId, completionId } = await askedJob();
    await expect(decideCompletion(customer, decision(bookingId, "completed"))).rejects.toThrow(/administrators/);
    const { caseId } = await disputeCompletion(alice, problem(bookingId, completionId));

    await decideCompletion(root, decision(bookingId, "return_to_work"));
    expect((await booking(bookingId)).status).toBe("work_in_progress");
    expect((await read(`supportCases/${caseId}`)).status).toBe("investigating"); // stays open until it's settled
    await expect(decideCompletion(root, decision(bookingId, "completed"))).rejects.toThrow(/isn't available/);
    await expect(decideCompletion(root, decision(bookingId, "cancelled"))).rejects.toThrow(/isn't waiting/);

    await requestCompletion("tom", completionInput(bookingId));
    await decideCompletion(root, decision(bookingId, "completed"));
    expect((await booking(bookingId)).status).toBe("completed");
    expect(await read(`payments/${bookingId}`)).toMatchObject({ status: "due", totalDueLkr: 27_500 });
    expect(await read(`supportCases/${caseId}`)).toMatchObject({ status: "resolved", resolution: "job_completed", resolvedBy: "root" });
    expect((await listNotifications("tom")).some((x) => x.title === "Handy Ceylon decided the job is complete")).toBe(true);
    expect((await read("technicians/tom")).completedJobs).toBe(1);
  });

  it("can end in cancellation, which closes the request and the case and charges nothing", async () => {
    const { alice, bookingId, completionId, requestId } = await askedJob();
    const { caseId } = await disputeCompletion(alice, problem(bookingId, completionId));
    await decideCompletion(root, decision(bookingId, "cancelled"));
    expect((await booking(bookingId)).status).toBe("cancelled");
    expect((await read(`bookings/${bookingId}/completions/${completionId}`)).status).toBe("closed");
    expect(await read(`supportCases/${caseId}`)).toMatchObject({ status: "resolved", resolution: "job_cancelled" });
    expect((await read(`serviceRequests/${requestId}`)).status).toBe("cancelled");
    expect(await read(`payments/${bookingId}`)).toMatchObject({ status: "void", totalDueLkr: 0 });
  });
});

describe("an unanswered request", () => {
  it("reminds the customer, then tells administrators, once each — and never completes by itself", async () => {
    const { alice, bookingId } = await askedJob();
    const later = (days: number) => Date.now() + days * DAY;
    const sent = async (uid: string, title: RegExp) => (await listNotifications(uid)).filter((x) => title.test(x.title)).length;
    expect(await remindUnansweredCompletions(later(1))).toBe(0);
    expect(await remindUnansweredCompletions(later(3))).toBe(1);
    expect(await remindUnansweredCompletions(later(3))).toBe(0);
    expect(await sent("root", /hasn't answered/)).toBe(0);
    await remindUnansweredCompletions(later(6));
    await remindUnansweredCompletions(later(60));
    expect(await sent(alice, /^Is your job finished/)).toBe(2); // the request itself, and one reminder
    expect(await sent("root", /hasn't answered/)).toBe(1);
    expect((await booking(bookingId)).status).toBe("completion_requested");
  });
});

describe("before and after photos", () => {
  async function withPhotos(bytes: Buffer = JPEG, type = "image/jpeg") {
    const job = await workingJob();
    const submissionKey = key();
    const draft = (name: string) => `evidenceDrafts/tom/${submissionKey}/${name}`;
    await Promise.all([uploadAs(draft("1-a.jpg"), type, bytes), uploadAs(draft("2-b.jpg"), "image/jpeg", JPEG)]);
    return {
      ...job,
      input: completionInput(job.bookingId, {
        submissionKey,
        photos: [
          { storagePath: draft("1-a.jpg"), name: "sink before.jpg", kind: "before" },
          { storagePath: draft("2-b.jpg"), name: "sink after.jpg", kind: "after" },
        ],
      }),
    };
  }

  it("are copied somewhere no browser can reach, and opened only by the people on the job", async () => {
    const { alice, bookingId, input } = await withPhotos();
    const bob = await createCustomer("bob@example.com", "0777654321");
    await seedTechnician("tina");
    const { id } = await requestCompletion("tom", input);
    expect(await stored("evidenceDrafts/")).toEqual([]);
    expect(await stored("completionMedia/")).toEqual([`completionMedia/${bookingId}/${id}/0`, `completionMedia/${bookingId}/${id}/1`]);

    const view = (await getBookingView({ uid: alice, role: "customer" }, bookingId))!.completions[0];
    expect(view.photos.map((p) => [p.kind, p.name, p.href])).toEqual([
      ["before", "sink before.jpg", `/api/bookings/${bookingId}/completions/${id}/0`],
      ["after", "sink after.jpg", `/api/bookings/${bookingId}/completions/${id}/1`],
    ]);
    expect(JSON.stringify(view)).not.toContain("completionMedia");

    const open = (uid: string, role: "customer" | "technician" | "admin", index = 0) => openCompletionPhoto({ uid, role }, bookingId, id, index);
    expect(await open(alice, "customer")).toMatchObject({ contentType: "image/jpeg" });
    expect(await open("tom", "technician")).not.toBeNull();
    expect(await open("root", "admin")).not.toBeNull();
    expect(await open(bob, "customer")).toBeNull();
    expect(await open("tina", "technician")).toBeNull();
    expect(await open(alice, "customer", 2)).toBeNull();

    // The same through the page's own link.
    const status = async (user: { uid: string; role: string } | null) => {
      vi.mocked(getCurrentUser).mockResolvedValue(user as CurrentUser | null);
      const response = await getPhoto(new Request("http://localhost/"), { params: Promise.resolve({ bookingId, completionId: id, index: "0" }) });
      return [response.status, response.headers.get("cache-control")];
    };
    expect((await status(null))[0]).toBe(401);
    expect((await status({ uid: bob, role: "customer" }))[0]).toBe(404);
    expect(await status({ uid: alice, role: "customer" })).toEqual([200, expect.stringMatching(/private|no-store/)]);
  });

  it("must really be photos, uploaded by that technician", async () => {
    const { bookingId, input } = await withPhotos(Buffer.from("%PDF-1.7\n1 0 obj\n"), "image/jpeg");
    await expect(requestCompletion("tom", input)).rejects.toThrow(/JPG, PNG or WebP photos/);
    await uploadAs("evidenceDrafts/tina/0123456789abcdef/x.jpg", "image/jpeg", JPEG);
    const stolen = completionInput(bookingId, { photos: [{ storagePath: "evidenceDrafts/tina/0123456789abcdef/x.jpg", name: "x.jpg", kind: "after" }] });
    await expect(requestCompletion("tom", stolen)).rejects.toThrow(/missing/);
    expect(await stored("completionMedia/")).toEqual([]); // nothing left behind
    expect((await booking(bookingId)).status).toBe("work_in_progress");
  });
});

/** Puts a job straight into a state, to test what's refused from there. */
async function resetJob(bookingId: string, status: string, changes: Record<string, unknown> = {}) {
  await adminDb().doc(`bookings/${bookingId}`).update({ status, ...changes });
}
