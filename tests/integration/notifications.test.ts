import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as runDeliveries } from "@/app/api/notifications/deliver/route";
import { cancelBooking, decideQuotation, runBookingStep, submitQuotation } from "@/features/bookings/server/repository";
import { requestReschedule, respondToReschedule } from "@/features/bookings/server/reschedule";
import { selectVisitOffer, submitVisitOffer, withdrawVisitOffer } from "@/features/bookings/server/quotes";
import { submitQuotationSchema } from "@/features/bookings/schemas";
import { simulatePayment, startCheckout } from "@/features/payments/server/checkout";
import { requestRefund } from "@/features/payments/server/refunds";
import {
  LEASE_MS,
  MAX_ATTEMPTS,
  STALE_MS,
  deliver,
  deliverDue,
  listDeliveriesPage,
  retryDelivery,
  sendTestEmail,
} from "@/features/notifications/server/deliveries";
import {
  countUnreadNotifications,
  listNotifications,
  listNotificationsPage,
  markNotificationsRead,
  notify,
  notifyAdmins,
  notifyOnce,
  type NotificationInput,
} from "@/features/notifications/server/notify";
import { addDays, colomboToday, createServiceRequestSchema } from "@/features/requests/schemas";
import { cancelServiceRequest, createServiceRequest } from "@/features/requests/server/repository";
import { adminAuth, adminDb } from "@/lib/firebase/admin";

import { createCustomer, createCustomerWithAddress, resetEmulators, seedCatalogue, seedTechnician } from "./helpers";
import { REPAIRS, VISIT_FEE, completedJob, inspectedJob, root, sandbox } from "./payment-helpers";
import { mailText, startMailServer } from "./smtp-server";

const EMAIL_SETTINGS = [
  "EMAIL_PROVIDER",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASSWORD",
  "EMAIL_FROM",
  "APP_PUBLIC_URL",
  "CRON_SECRET",
  "SMS_PROVIDER",
  "WHATSAPP_PROVIDER",
  "PUSH_PROVIDER",
];

beforeEach(async () => {
  for (const name of EMAIL_SETTINGS) vi.stubEnv(name, "");
  await resetEmulators();
  await seedCatalogue();
});
afterEach(() => vi.unstubAllEnvs());

let n = 0;
const key = () => `notify-test-${Date.now()}-${++n}-abcdef`;
const day = (d: number) => addDays(colomboToday(), d);
const items = async (uid: string) =>
  (await adminDb().collection(`notifications/${uid}/items`).get()).docs.map((d) => ({ id: d.id, ...d.data() }) as Record<string, unknown>);
const typesOf = async (uid: string) => (await items(uid)).map((i) => i.type).sort();
const deliveries = async () =>
  (await adminDb().collection("notificationDeliveries").get()).docs.map((d) => ({ id: d.id, ...d.data() }) as Record<string, unknown> & { id: string });
const note = (overrides: Partial<NotificationInput> = {}): NotificationInput => ({
  type: "booking_status",
  title: "Your job is marked completed",
  body: "Dripping bathroom tap",
  link: "/customer/bookings/b1",
  entity: { type: "booking", id: "b1" },
  ...overrides,
});
const send = (uid: string, input = note()) => adminDb().runTransaction(async (tx) => notify(tx, uid, input));

const visitRequest = (addressId: string, submissionKey = key()) =>
  createServiceRequestSchema.parse({
    submissionKey,
    mode: "quote_visit",
    categoryId: "plumbing",
    serviceId: "leak-repair",
    addressId,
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
  });

describe("events", () => {
  it("confirm a new request once, however often it is submitted", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    const input = visitRequest(alice.addressId);
    const results = await Promise.all([createServiceRequest(alice.uid, input), createServiceRequest(alice.uid, input)]);
    await createServiceRequest(alice.uid, input);
    const [only, ...rest] = await items(alice.uid);
    expect(rest).toEqual([]);
    expect(only).toMatchObject({
      recipientId: alice.uid,
      type: "request_submitted",
      entityType: "request",
      entityId: results[0].id,
      requestId: results[0].id,
      link: `/customer/requests/${results[0].id}`,
      read: false,
      readAt: null,
    });
    expect(only.createdAt).toBeTruthy();
    expect(only.updatedAt).toBeTruthy();
  });

  it("reach the right person at each step of a visit job", async () => {
    const { alice, customer, bookingId, quotationId } = await inspectedJob();
    expect(await typesOf(alice)).toEqual([
      "booking_status", // on the way
      "booking_status", // arrived
      "quotation_received",
      "request_offer",
      "request_submitted",
      "visit_confirmed",
    ]);
    expect(await typesOf("tom")).toEqual(["visit_confirmed"]);

    await decideQuotation(alice, { quotationId, decision: "request_revision", reason: "Please use PPR pipe." });
    await submitQuotation(
      "tom",
      submitQuotationSchema.parse({
        bookingId,
        submissionKey: key(),
        inspectionFindings: "The supply pipe behind the wall has corroded and must be replaced.",
        lineItems: [{ kind: "labour", description: "Replace pipe", quantity: 1, unitPriceLkr: 20_000 }],
        estimatedDurationHours: "",
        notes: "",
        revisionReason: "",
      }),
    );
    expect((await listNotifications(alice))[0]).toMatchObject({ type: "quotation_revised", title: "Your revised quotation is ready" });
    expect((await listNotifications("tom"))[0]).toMatchObject({ type: "quotation_decided", body: expect.stringContaining("PPR") });

    const before = (await items("tom")).length;
    await cancelBooking(customer, { bookingId, reason: "Found someone else" });
    await cancelBooking(customer, { bookingId, reason: "Found someone else" }); // retried
    expect((await items("tom")).length).toBe(before + 1);
    expect((await listNotifications("tom"))[0]).toMatchObject({ type: "booking_cancelled", link: `/technician/jobs/${bookingId}` });
    expect((await listNotifications(alice))[0]).toMatchObject({ type: "booking_cancelled", title: "Your job is cancelled" });
  });

  it("tell the technician when their quotation is rejected", async () => {
    const { alice, quotationId } = await inspectedJob();
    await decideQuotation(alice, { quotationId, decision: "reject", reason: "Too expensive." });
    expect((await listNotifications("tom"))[0]).toMatchObject({
      type: "quotation_decided",
      title: "The customer rejected your quotation",
      body: expect.stringContaining("Too expensive."),
    });
  });

  it("cover changed and withdrawn offers, moved visits and cancelled requests", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    await seedTechnician("tom");
    await seedTechnician("tina");
    const { id: requestId } = await createServiceRequest(alice.uid, visitRequest(alice.addressId));
    const offer = (fee: number) => ({ requestId, inspectionFeeLkr: fee, proposedVisits: [{ date: day(2), timeSlot: "morning" as const }], message: null });
    await submitVisitOffer("tom", offer(1500));
    for (const fee of [1400, 1300, 1200]) await submitVisitOffer("tom", offer(fee));
    const offers = (await items(alice.uid)).filter((i) => i.type === "request_offer");
    // The offer, plus one "updated" that always shows the latest.
    expect(offers.map((o) => o.title).sort()).toEqual(["A technician updated their visit offer", "New visit offer"]);
    expect(offers.find((o) => String(o.title).includes("updated"))!.body).toContain("1,200");

    await submitVisitOffer("tina", offer(1000));
    await withdrawVisitOffer("tina", requestId);
    expect((await listNotifications(alice.uid))[0].title).toBe("A technician withdrew their visit offer");

    await cancelServiceRequest(alice.uid, { requestId, reason: "other", note: null });
    expect((await listNotifications("tom"))[0]).toMatchObject({ type: "request_cancelled", link: `/technician/requests/${requestId}` });
    expect(await listNotifications("tina")).toEqual([]); // already out of it
  });

  it("send both people the new visit time", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    await seedTechnician("tom");
    const { id: requestId } = await createServiceRequest(alice.uid, visitRequest(alice.addressId));
    await submitVisitOffer("tom", { requestId, inspectionFeeLkr: 0, proposedVisits: [{ date: day(2), timeSlot: "morning" }], message: null });
    const { bookingId } = await selectVisitOffer(alice.uid, { requestId, technicianId: "tom", visitIndex: 0 });
    const customer = { uid: alice.uid, role: "customer" as const };
    const { id } = await requestReschedule(customer, { bookingId, to: { date: day(3), timeSlot: "afternoon" }, reason: "Working that morning" });
    expect((await listNotifications("tom"))[0]).toMatchObject({ type: "visit_rescheduled", title: "The customer asked to move the visit" });
    await respondToReschedule({ uid: "tom", role: "technician" }, { bookingId, rescheduleId: id, decision: "approve", note: null });
    for (const uid of [alice.uid, "tom"]) {
      expect((await listNotifications(uid))[0]).toMatchObject({ type: "visit_rescheduled", title: "The visit has been moved" });
    }
  });

  it("report a failed payment, and refunds to the team", async () => {
    sandbox({ PAYMENTS_MODE: "test" });
    await adminDb().doc("admins/root").set({ displayName: "Root", accountStatus: "active" });
    await adminDb().doc("admins/gone").set({ displayName: "Gone", accountStatus: "disabled" });
    const { alice, bookingId } = await completedJob();
    const first = await startCheckout(alice, { bookingId, expectedAmountLkr: VISIT_FEE + REPAIRS });
    await simulatePayment(alice, first.orderId, "failed");
    expect((await listNotifications(alice))[0]).toMatchObject({ type: "payment_failed" });
    expect(await typesOf("tom")).not.toContain("payment");

    const second = await startCheckout(alice, { bookingId, expectedAmountLkr: VISIT_FEE + REPAIRS });
    await simulatePayment(alice, second.orderId, "successful");
    await simulatePayment(alice, second.orderId, "successful").catch(() => {}); // the provider repeats itself
    expect((await typesOf(alice)).filter((t) => t === "payment")).toHaveLength(1);
    expect((await typesOf("tom")).filter((t) => t === "payment")).toHaveLength(1);

    await requestRefund(alice, { bookingId, reason: "The leak came back." });
    expect(await items("root")).toEqual([
      expect.objectContaining({ type: "admin_alert", link: `/admin/payments/${bookingId}`, recipientId: "root" }),
    ]);
    expect(await items("gone")).toEqual([]);
  });
});

describe("duplicate events and read status", () => {
  it("creates one notification per event key and person", async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => notifyOnce("tom", "event-1", note())));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await notifyOnce("tom", "event-2", note())).toBe(true);
    expect(await notifyOnce("tina", "event-1", note())).toBe(true);
    expect(await items("tom")).toHaveLength(2);
    // A repeat doesn't make a read one unread again.
    await markNotificationsRead("tom", "all");
    await notifyOnce("tom", "event-1", note());
    expect(await countUnreadNotifications("tom")).toBe(0);
  });

  it("marks only the caller's own as read, one or all", async () => {
    for (const uid of ["tom", "tom", "tom", "tina"]) await send(uid);
    const [first] = await listNotifications("tom");
    expect(await markNotificationsRead("tina", [first.id])).toBe(0); // someone else's id
    expect(await countUnreadNotifications("tom")).toBe(3);

    expect(await markNotificationsRead("tom", [first.id])).toBe(1);
    expect(await markNotificationsRead("tom", [first.id])).toBe(0); // again
    expect((await items("tom")).find((i) => i.id === first.id)).toMatchObject({ read: true, readAt: expect.anything() });
    expect(await countUnreadNotifications("tom")).toBe(2);

    expect(await markNotificationsRead("tom", "all")).toBe(2);
    expect(await countUnreadNotifications("tom")).toBe(0);
    expect(await countUnreadNotifications("tina")).toBe(1);
  });

  it("pages through older ones, including those saved before the new fields existed", async () => {
    const batch = adminDb().batch();
    for (let i = 0; i < 25; i++) {
      batch.set(adminDb().doc(`notifications/tom/items/old${i}`), {
        type: "booking_status", title: `Old ${i}`, body: "", link: null, read: true, createdAt: new Date(2025, 0, 1, 0, i),
      });
    }
    await batch.commit();
    const seen: string[] = [];
    let after: string | null = null;
    do {
      const page: Awaited<ReturnType<typeof listNotificationsPage>> = await listNotificationsPage("tom", { after, trail: [] });
      seen.push(...page.items.map((i) => i.title));
      after = page.nextAfter;
    } while (after);
    expect(seen).toEqual(Array.from({ length: 25 }, (_, i) => `Old ${24 - i}`));
  });
});

describe("email", () => {
  let mail: Awaited<ReturnType<typeof startMailServer>>;
  beforeEach(async () => {
    mail = await startMailServer();
  });
  afterEach(() => mail.close());

  function configure(overrides: Record<string, string> = {}) {
    const values = {
      EMAIL_PROVIDER: "smtp",
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: String(mail.port),
      EMAIL_FROM: "Handy Ceylon <no-reply@handy.example>",
      APP_PUBLIC_URL: "https://handy.example",
      ...overrides,
    };
    for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
  }
  async function verified(email = "alice@example.com", phone = "0771234567") {
    const uid = await createCustomer(email, phone);
    await adminAuth().updateUser(uid, { emailVerified: true });
    return uid;
  }
  const only = async () => {
    const all = await deliveries();
    expect(all).toHaveLength(1);
    return all[0];
  };

  it("queues nothing while email is off or incomplete, and never says it was sent", async () => {
    const uid = await verified();
    await send(uid);
    for (const missing of ["SMTP_HOST", "EMAIL_FROM", "APP_PUBLIC_URL", "EMAIL_PROVIDER"]) {
      configure({ [missing]: missing === "EMAIL_PROVIDER" ? "pigeon" : "" });
      await send(uid);
      await expect(sendTestEmail(root)).rejects.toThrow(/isn't set up, so nothing was sent/);
    }
    expect(await deliveries()).toEqual([]);
    expect(await deliverDue()).toMatchObject({ tried: 0, sent: 0 });
    expect(mail.received).toEqual([]);
    expect(await items(uid)).toHaveLength(5); // the app itself still told them
  });

  it("sends once the server accepts it, even with several workers", async () => {
    configure();
    const uid = await verified();
    await send(uid, note({ title: "Quotation <b>ready</b>", body: "Rs 5,000 & parts" }));
    const { id } = await only();
    const results = await Promise.all([deliver(id), deliver(id), deliver(id), deliverDue()]);
    expect(mail.received).toHaveLength(1);
    expect(results.slice(0, 3).filter((r) => r === "sent").length + (results[3] as { sent: number }).sent).toBe(1);
    expect(await only()).toMatchObject({ status: "sent", attempts: 1, provider: "smtp", lastError: null, recipientId: uid });

    const text = mailText(mail.received[0].raw);
    expect(mail.received[0].to).toBe("alice@example.com");
    expect(text).toContain("https://handy.example/customer/bookings/b1");
    expect(text).toContain("Quotation &lt;b&gt;ready&lt;/b&gt;");
    expect(text).toContain(`Message-ID: <${id}@handy.example>`);
    // The queue never stores the address.
    expect(JSON.stringify(await only())).not.toContain("alice@example.com");
  });

  it("isn't queued for in-app-only updates, chat, or an event that was rolled back", async () => {
    configure();
    const uid = await verified();
    await send(uid, note({ inAppOnly: true }));
    await send(uid, note({ type: "message" }));
    await adminDb()
      .runTransaction(async (tx) => {
        notify(tx, uid, note());
        throw new Error("the event failed");
      })
      .catch(() => {});
    await notifyOnce(uid, "same", note());
    await notifyOnce(uid, "same", note());
    expect(await deliveries()).toHaveLength(1); // only the first "same"
  });

  it("isn't sent to unverified, missing or disabled accounts, and says so", async () => {
    configure();
    const unverified = await createCustomer("bob@example.com", "0777777777");
    const disabled = await verified();
    await adminAuth().updateUser(disabled, { disabled: true });
    for (const uid of [unverified, disabled, "nobody"]) await send(uid);
    expect(await deliverDue()).toMatchObject({ tried: 3, skipped: 3, sent: 0 });
    expect(mail.received).toEqual([]);
    const reasons = (await deliveries()).map((d) => [d.recipientId, d.status, d.lastError]);
    expect(reasons).toEqual(
      expect.arrayContaining([
        [unverified, "skipped", "The email address isn't verified."],
        [disabled, "skipped", "The account is disabled."],
        ["nobody", "skipped", "The account no longer exists."],
      ]),
    );
  });

  it("keeps a temporary failure waiting, then sends it when the server recovers", async () => {
    configure();
    const uid = await verified();
    await send(uid);
    const { id } = await only();
    mail.answer((step) => (step === "RCPT" ? "451 4.7.1 alice@example.com try later" : null));
    expect(await deliver(id)).toBe("queued");
    const waiting = await only();
    expect(waiting).toMatchObject({ status: "queued", attempts: 1, sentAt: null, lastError: expect.stringContaining("try again later (SMTP 451)") });
    expect(String(waiting.lastError)).not.toContain("alice@");
    expect(await deliver(id)).toBeNull(); // not due yet

    mail.answer(() => null);
    expect(await deliverDue(50, Date.now() + 2 * 60_000)).toMatchObject({ sent: 1 });
    expect(await only()).toMatchObject({ status: "sent", attempts: 2, lastError: null });
    expect(mail.received).toHaveLength(1);
  });

  it("marks a refused message failed, and gives up after the last retry", async () => {
    configure();
    const uid = await verified();
    mail.answer((step) => (step === "DATA" ? "554 5.7.1 rejected" : null));
    await send(uid);
    const refused = await only();
    expect(await deliver(refused.id)).toBe("failed");
    expect(await only()).toMatchObject({ status: "failed", attempts: 1, sentAt: null, lastError: expect.stringContaining("SMTP 554") });
    expect((await listDeliveriesPage(root, "failed", { after: null, trail: [] })).items).toEqual([
      expect.objectContaining({ id: refused.id, status: "failed", recipientName: "Nimal Perera" }),
    ]);

    // An administrator can try again, and the real result is what's recorded.
    await expect(retryDelivery({ uid: "tom", role: "technician" }, refused.id)).rejects.toThrow(/administrators/);
    expect(await retryDelivery(root, refused.id)).toBe("failed");
    mail.answer(() => null);
    expect(await retryDelivery(root, refused.id)).toBe("sent");
    await expect(retryDelivery(root, refused.id)).rejects.toThrow(/Only messages that failed/);

    // Nobody listening at all.
    configure({ SMTP_PORT: "1" });
    await adminDb().doc(`notificationDeliveries/${refused.id}`).delete();
    await send(uid);
    const { id } = await only();
    let now = Date.now();
    const statuses: (string | null)[] = [];
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      statuses.push(await deliver(id, now));
      now += 9 * 3_600_000;
    }
    expect(statuses).toEqual([...Array(MAX_ATTEMPTS - 1).fill("queued"), "failed"]);
    expect(await only()).toMatchObject({ status: "failed", sentAt: null, lastError: expect.stringContaining("couldn't be reached") });
  });

  it("lets another worker take over only after a crash, and drops what waited too long", async () => {
    configure();
    const uid = await verified();
    await send(uid);
    const { id } = await only();
    const now = Date.now();
    // A worker claimed it and died.
    await adminDb().doc(`notificationDeliveries/${id}`).update({ status: "sending", attempts: 1, nextAttemptAt: new Date(now + LEASE_MS) });
    expect(await deliver(id, now)).toBeNull();
    expect(await deliver(id, now + LEASE_MS + 1)).toBe("sent");

    await send(uid);
    expect(await deliverDue(50, now + STALE_MS + 60_000)).toMatchObject({ skipped: 1, sent: 0 });
    expect(mail.received).toHaveLength(1);
  });

  it("test email reports the server's real answer", async () => {
    configure();
    const uid = await verified("root@example.com", "0770000001");
    const admin = { uid, role: "admin" as const };
    await sendTestEmail(admin);
    expect(mail.received).toHaveLength(1);
    mail.answer(() => "550 no such user");
    await expect(sendTestEmail(admin)).rejects.toThrow(/Nothing was sent.*SMTP 550/);
    await expect(sendTestEmail({ uid, role: "customer" })).rejects.toThrow(/administrators/);
  });

  it("scheduled endpoint needs its secret", async () => {
    configure();
    const call = (authorization?: string) =>
      runDeliveries(new Request("https://handy.example/api/notifications/deliver", { headers: authorization ? { authorization } : {} }));
    const uid = await verified();
    await send(uid);
    expect((await call("Bearer ")).status).toBe(503); // no secret set
    vi.stubEnv("CRON_SECRET", "short");
    expect((await call("Bearer short")).status).toBe(503); // too weak to count
    const secret = "s".repeat(40);
    vi.stubEnv("CRON_SECRET", secret);
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    expect(mail.received).toEqual([]);
    const ok = await call(`Bearer ${secret}`);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ tried: 1, sent: 1, failed: 0, retrying: 0, skipped: 0, reminders: 0 });
  });

  it("administrators get one alert each", async () => {
    await adminDb().doc("admins/root").set({ displayName: "Root", accountStatus: "active" });
    await adminDb().doc("admins/rita").set({ displayName: "Rita", accountStatus: "active" });
    const alert = note({ type: "admin_alert", link: "/admin/reports/x" });
    await Promise.all([notifyAdmins("report:x", alert), notifyAdmins("report:x", alert)]);
    expect([await items("root"), await items("rita")].map((i) => i.length)).toEqual([1, 1]);
  });

  it("steps the customer can see happening stay in the app", async () => {
    configure();
    const { tom, bookingId, alice, quotationId } = await inspectedJob();
    await decideQuotation(alice, { quotationId, decision: "approve", reason: null });
    await runBookingStep(tom, bookingId, "start_work");
    const titles = (await deliveries()).filter((d) => d.recipientId === alice).map((d) => d.title);
    expect(titles).toContain("Your technician is on the way");
    expect(titles).not.toContain("Your technician has arrived");
    expect(titles).not.toContain("Work has started");
  });
});
