import { beforeEach, describe, expect, it } from "vitest";

import { cancelBooking, runBookingStep } from "@/features/bookings/server/repository";
import { selectVisitOffer, submitVisitOffer } from "@/features/bookings/server/quotes";
import { reportConversationSchema, sendMessageSchema } from "@/features/messages/schemas";
import { openMessageAttachment } from "@/features/messages/server/attachments";
import {
  countOpenReports,
  decideReport,
  listReportsPage,
  openReport,
  reportConversation,
  setBlock,
} from "@/features/messages/server/moderation";
import { getConversation, markConversationRead, sendMessage } from "@/features/messages/server/repository";
import { messageLimits } from "@/features/messages/types";
import { countUnreadNotifications, listNotifications } from "@/features/notifications/server/notify";
import { addDays, colomboToday, createServiceRequestSchema } from "@/features/requests/schemas";
import { createServiceRequest } from "@/features/requests/server/repository";
import { adminDb, adminStorage } from "@/lib/firebase/admin";

import { createCustomerWithAddress, resetEmulators, seedCatalogue, seedTechnician, uploadAs } from "./helpers";

beforeEach(async () => {
  await resetEmulators();
  await seedCatalogue();
});

const root = { uid: "root", role: "admin" } as const;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1]);
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n");
let n = 0;
const key = () => `message-test-${Date.now()}-${++n}-abcdef`;
const day = (d: number) => addDays(colomboToday(), d);

/** Alice's request with offers from tom and tina; tom's is chosen unless `choose` is false. */
async function setup({ choose = true } = {}) {
  const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
  await seedTechnician("tom");
  await seedTechnician("tina");
  const { id: requestId } = await createServiceRequest(
    alice.uid,
    createServiceRequestSchema.parse({
      submissionKey: key(),
      mode: "quote_visit",
      categoryId: "plumbing",
      serviceId: "leak-repair",
      addressId: alice.addressId,
      title: "Dripping bathroom tap",
      description: "Water is leaking steadily from the fitting and the floor around it is wet all day.",
      urgency: "normal",
      timing: "scheduled",
      preferredDate: day(5),
      preferredTimeSlot: "morning",
      accessInstructions: "",
      measurements: "",
      siteConditions: "",
      attachments: [],
    }),
  );
  for (const uid of ["tom", "tina"]) {
    await submitVisitOffer(uid, { requestId, inspectionFeeLkr: 1000, proposedVisits: [{ date: day(2), timeSlot: "morning" }], message: null });
  }
  const bookingId = choose ? (await selectVisitOffer(alice.uid, { requestId, technicianId: "tom", visitIndex: 0 })).bookingId : null;
  return { alice: alice.uid, requestId, bookingId: bookingId!, withTom: `${requestId}_tom`, withTina: `${requestId}_tina` };
}

const text = (conversationId: string, body: string, clientKey = key()) => sendMessageSchema.parse({ conversationId, clientKey, body });
const say = (uid: string, conversationId: string, body = "Hello") => sendMessage(uid, text(conversationId, body));
const bodies = async (uid: string, conversationId: string) => (await getConversation(uid, conversationId))!.messages.map((m) => m.body);
const posting = async (uid: string, conversationId: string) => (await getConversation(uid, conversationId))!.posting;
const stored = async (prefix: string) => (await adminStorage().bucket().getFiles({ prefix }))[0].map((f) => f.name);

async function withFile(uid: string, conversationId: string, bytes: Buffer, contentType: string, name = "photo.jpg") {
  const clientKey = key();
  const storagePath = `messageDrafts/${uid}/${clientKey}/1-${name.replace(/[^\w.-]/g, "-")}`;
  await uploadAs(storagePath, contentType, bytes);
  return sendMessageSchema.parse({ conversationId, clientKey, body: "", attachments: [{ storagePath, name }] });
}

describe("who can read and write", () => {
  it("the customer and their technician, and nobody else", async () => {
    const { alice, withTom } = await setup();
    await say(alice, withTom, "Please ring the bell.");
    await say("tom", withTom, "Will do.");
    expect(await bodies(alice, withTom)).toEqual(["Please ring the bell.", "Will do."]);
    expect(await bodies("tom", withTom)).toEqual(["Please ring the bell.", "Will do."]);
    for (const outsider of ["tina", "bob", "root"]) {
      expect(await getConversation(outsider, withTom)).toBeNull();
      await expect(say(outsider, withTom)).rejects.toThrow(/could not be found/);
      await expect(setBlock(outsider, { conversationId: withTom, blocked: true })).rejects.toThrow(/could not be found/);
      await expect(
        reportConversation(outsider, reportConversationSchema.parse({ conversationId: withTom, reason: "spam" })),
      ).rejects.toThrow(/could not be found/);
      expect(await markConversationRead(outsider, withTom)).toBe(false);
    }
    await expect(say(alice, "no-such_conversation")).rejects.toThrow(/could not be found/);
  });

  it("closes for a technician who wasn't chosen, while history stays readable", async () => {
    const before = await setup({ choose: false });
    await say(before.alice, before.withTina, "Can you come earlier?");
    await selectVisitOffer(before.alice, { requestId: before.requestId, technicianId: "tom", visitIndex: 0 });
    expect(await posting("tina", before.withTina)).toMatchObject({ canPost: false, reason: expect.stringContaining("ended") });
    await expect(say("tina", before.withTina)).rejects.toThrow(/closed/);
    await expect(say(before.alice, before.withTina)).rejects.toThrow(/closed/);
    expect(await bodies("tina", before.withTina)).toEqual(["Can you come earlier?"]);
    expect(await posting("tom", before.withTom)).toEqual({ canPost: true });
  });

  it("stays open for two weeks after the job ends, and never for a suspended technician", async () => {
    const { alice, bookingId, withTom } = await setup();
    await cancelBooking({ uid: alice, role: "customer" }, { bookingId, reason: "Changed my mind" });
    await say(alice, withTom, "Sorry about that.");
    await adminDb().doc(`bookings/${bookingId}`).update({ "cancellation.at": new Date(Date.now() - 15 * 86_400_000) });
    await expect(say(alice, withTom)).rejects.toThrow(/more than 14 days ago/);

    await adminDb().doc(`bookings/${bookingId}`).update({ "cancellation.at": new Date() });
    await adminDb().doc("technicians/tom").update({ verificationStatus: "suspended" });
    await expect(say("tom", withTom)).rejects.toThrow(/isn't active/);
  });
});

describe("sending", () => {
  it("posts a retried or doubled send once", async () => {
    const { alice, withTom } = await setup();
    const message = text(withTom, "Only once");
    await Promise.all([sendMessage(alice, message), sendMessage(alice, message), sendMessage(alice, message)]);
    await sendMessage(alice, message);
    expect(await bodies("tom", withTom)).toEqual(["Only once"]);
    const [latest] = await listNotifications("tom");
    expect(latest).toMatchObject({ type: "message", title: "New message from the customer" });
  });

  it("keeps one notification per conversation until it's read", async () => {
    const { alice, bookingId, withTom } = await setup();
    const before = await countUnreadNotifications(alice);
    await say("tom", withTom, "On my way soon.");
    await say("tom", withTom, "Is parking OK?");
    await say("tom", withTom, "Outside the gate?");
    expect(await countUnreadNotifications(alice)).toBe(before + 1);
    expect((await listNotifications(alice))[0]).toMatchObject({
      title: "3 new messages from Tech tom",
      body: "Outside the gate?",
      link: `/customer/bookings/${bookingId}#messages-${withTom}`,
    });
    expect((await getConversation(alice, withTom))!.unread).toBe(true);
    expect(await markConversationRead(alice, withTom)).toBe(true);
    expect(await markConversationRead(alice, withTom)).toBe(false);
    expect(await countUnreadNotifications(alice)).toBe(before);
    await say("tom", withTom, "Here now.");
    expect((await listNotifications(alice))[0].title).toBe("New message from Tech tom");
  });

  it("limits how fast one person can write, even all at once", async () => {
    const { alice, withTom } = await setup();
    const limit = messageLimits.messages[0].limit;
    const results = await Promise.allSettled(Array.from({ length: limit + 4 }, (_, i) => say(alice, withTom, `Message ${i}`)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(limit);
    for (const r of results) if (r.status === "rejected") expect(String(r.reason)).toMatch(/too quickly/);
    expect(await bodies(alice, withTom)).toHaveLength(limit);
    await say("tom", withTom, "One at a time!"); // the other person isn't affected

    // A minute later it works again.
    const usage = adminDb().doc(`rateLimits/messages_${alice}`);
    const windows = (await usage.get()).get("windows");
    windows.minute.startedAt -= 61_000;
    await usage.update({ windows });
    await say(alice, withTom, "Sorry");
  });

  it("refuses empty and oversized messages", () => {
    const parse = (body: string) => sendMessageSchema.safeParse({ conversationId: "c", clientKey: key(), body }).success;
    expect([parse("   "), parse("x".repeat(2001)), parse("x".repeat(2000))]).toEqual([false, false, true]);
  });
});

describe("attachments", () => {
  it("are copied to a server-only folder and opened only by the two people", async () => {
    const { alice, withTom } = await setup();
    const message = await withFile(alice, withTom, JPEG, "image/jpeg", "Leak ‮gpj.exe.jpg");
    await sendMessage(alice, message);
    await sendMessage(alice, message); // retried after the draft is gone
    const [sent] = (await getConversation("tom", withTom))!.messages;
    expect(sent.attachments).toEqual([
      { name: "Leak  gpj.exe.jpg", contentType: "image/jpeg", sizeBytes: JPEG.length, href: `/api/messages/${withTom}/${sent.id}/0` },
    ]);
    expect(await stored("messageDrafts/")).toEqual([]);
    expect(await stored("conversations/")).toEqual([`conversations/${withTom}/${sent.id}/0`]);
    expect((await listNotifications("tom"))[0].body).toBe("Sent a file");

    const open = (uid: string, role: "customer" | "technician" | "admin", index = 0) => openMessageAttachment({ uid, role }, withTom, sent.id, index);
    const found = (await open("tom", "technician"))!;
    expect((await adminStorage().bucket().file(found.storagePath).download())[0]).toEqual(JPEG);
    expect(await open(alice, "customer")).not.toBeNull();
    expect(await open("tina", "technician")).toBeNull();
    expect(await open("bob", "customer")).toBeNull();
    expect(await open("root", "admin")).toBeNull(); // nobody reported it
    expect(await open(alice, "customer", 1)).toBeNull();
  });

  it("are refused when the contents aren't an approved type, whatever they claim", async () => {
    const { alice, withTom } = await setup();
    const html = Buffer.from("<!doctype html><script>alert(1)</script>");
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
    for (const [bytes, type] of [[html, "image/jpeg"], [svg, "image/png"], [html, "application/pdf"], [Buffer.from("MZ\x90\0"), "image/webp"]] as const) {
      await expect(sendMessage(alice, await withFile(alice, withTom, bytes, type))).rejects.toThrow(/isn't a JPG, PNG or WebP photo, or a PDF/);
    }
    // The real type wins over the declared one.
    await sendMessage(alice, await withFile(alice, withTom, PDF, "image/png", "quote.png"));
    const messages = (await getConversation(alice, withTom))!.messages;
    expect(messages).toHaveLength(1);
    expect(messages[0].attachments[0].contentType).toBe("application/pdf");
    expect(await stored("conversations/")).toHaveLength(1); // refused files left nothing behind
  });

  it("can't name someone else's upload or another folder", async () => {
    const { alice, withTom } = await setup();
    const tomsFile = await withFile("tom", withTom, JPEG, "image/jpeg");
    await uploadAs("technicianDocuments/tom/1-nvq.pdf", "application/pdf", PDF);
    for (const storagePath of [tomsFile.attachments[0].storagePath, "technicianDocuments/tom/1-nvq.pdf", `messageDrafts/${alice}/../tom/x.jpg`]) {
      const input = sendMessageSchema.parse({ conversationId: withTom, clientKey: key(), body: "", attachments: [{ storagePath, name: "x.jpg" }] });
      await expect(sendMessage(alice, input)).rejects.toThrow(/missing/);
    }
    expect(await bodies(alice, withTom)).toEqual([]);
    expect(await stored("conversations/")).toEqual([]);
  });
});

describe("blocking", () => {
  it("stops messages both ways but not the job", async () => {
    const { alice, bookingId, withTom } = await setup();
    await setBlock(alice, { conversationId: withTom, blocked: true });
    await expect(say(alice, withTom)).rejects.toThrow(/You've blocked/);
    await expect(say("tom", withTom)).rejects.toThrow(/can't be sent in this conversation right now/);
    expect(await getConversation("tom", withTom)).toMatchObject({ blockedByMe: false });
    await runBookingStep({ uid: "tom", role: "technician" }, bookingId, "start_travel");

    // The other person can't lift it.
    await setBlock("tom", { conversationId: withTom, blocked: false });
    await expect(say("tom", withTom)).rejects.toThrow(/can't be sent/);
    await setBlock(alice, { conversationId: withTom, blocked: false });
    await say("tom", withTom, "Thanks");
    expect(await bodies(alice, withTom)).toEqual(["Thanks"]);
  });
});

describe("reports", () => {
  const report = (conversationId: string, details = "") =>
    reportConversationSchema.parse({ conversationId, reason: "off_platform", details });

  it("open a conversation to administrators, on the record, and only then", async () => {
    const { alice, withTom, withTina } = await setup();
    await adminDb().doc("admins/root").set({ displayName: "Root", accountStatus: "active" });
    await sendMessage("tom", await withFile("tom", withTom, JPEG, "image/jpeg"));
    await say("tom", withTom, "Pay me directly, it's cheaper.");

    const results = await Promise.all([reportConversation(alice, report(withTom, "Wants cash")), reportConversation(alice, report(withTom))]);
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(await countOpenReports(root)).toBe(1);
    expect(await listNotifications("root")).toHaveLength(1);
    expect((await getConversation(alice, withTom))!.reported).toBe(true);
    expect((await getConversation("tom", withTom))!.reported).toBe(false); // the other person isn't told

    const tom = { uid: "tom", role: "technician" } as const;
    const [listed] = (await listReportsPage(root, "open", { after: null, trail: [] })).items;
    await expect(listReportsPage(tom, "open", { after: null, trail: [] })).rejects.toThrow(/administrators/);
    await expect(openReport(tom, listed.id)).rejects.toThrow(/administrators/);
    await expect(decideReport(tom, { reportId: listed.id, decision: "no_action", note: "Mine" })).rejects.toThrow(/administrators/);

    const log = async () => (await adminDb().collection("conversationAccessLog").get()).docs.map((d) => d.data());
    expect(await log()).toEqual([]);
    const opened = (await openReport(root, listed.id))!;
    expect(opened.messages.map((m) => m.body)).toEqual(["", "Pay me directly, it's cheaper."]);
    expect(opened.names).toEqual({ customer: "Nimal Perera", technician: "Tech tom" });
    expect(await log()).toEqual([expect.objectContaining({ adminId: "root", conversationId: withTom, reportId: listed.id })]);
    expect(await openMessageAttachment(root, withTom, opened.messages[0].id, 0)).not.toBeNull();
    expect(await getConversation("root", withTina)).toBeNull();
  });

  it("can stop a conversation, tell the reporter once, and be changed later", async () => {
    const { alice, withTom } = await setup();
    await reportConversation(alice, report(withTom));
    const [{ id }] = (await listReportsPage(root, "open", { after: null, trail: [] })).items;
    const before = (await listNotifications(alice)).length;
    const decision = { reportId: id, decision: "close_conversation" as const, note: "Asked for payment outside the app" };
    await decideReport(root, decision);
    await decideReport(root, decision);
    for (const uid of [alice, "tom"]) await expect(say(uid, withTom)).rejects.toThrow(/Handy Ceylon has stopped messages/);
    const told = await listNotifications(alice);
    expect(told).toHaveLength(before + 1);
    expect(told[0]).toMatchObject({ title: "We've reviewed your report", type: "account" });
    expect(told[0].body).not.toContain("outside the app"); // the note is for the team
    expect(await countOpenReports(root)).toBe(0);

    await decideReport(root, { ...decision, decision: "no_action", note: "Misunderstanding" });
    await say(alice, withTom, "All good");
    // Decided, so a new problem can be reported.
    expect(await reportConversation(alice, report(withTom))).toEqual({ created: true });
  });
});
