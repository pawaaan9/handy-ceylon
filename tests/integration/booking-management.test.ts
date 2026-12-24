import { beforeEach, describe, expect, it } from "vitest";

import { requestRescheduleSchema, respondRescheduleSchema, submitVisitOfferSchema } from "@/features/bookings/schemas";
import {
  acceptUrgentRequest,
  browseAvailableRequests,
  cancelBooking,
  getBookingView,
  listBookingsPage,
  runBookingStep,
  type Actor,
} from "@/features/bookings/server/repository";
import { requestReschedule, respondToReschedule, withdrawReschedule } from "@/features/bookings/server/reschedule";
import { selectVisitOffer, submitVisitOffer } from "@/features/bookings/server/quotes";
import type { QueueFilters } from "@/features/bookings/queue";
import { listNotifications, listRequestNotifications } from "@/features/notifications/server/notify";
import { addDays, colomboToday, createServiceRequestSchema } from "@/features/requests/schemas";
import { createServiceRequest, listCustomerRequestsPage } from "@/features/requests/server/repository";
import { adminDb } from "@/lib/firebase/admin";

import { createCustomerWithAddress, resetEmulators, seedCatalogue, seedTechnician } from "./helpers";

beforeEach(async () => {
  await resetEmulators();
  await seedCatalogue();
});

let n = 0;
const key = () => `booking-mgmt-${Date.now()}-${++n}-abcdef`;
const day = (d: number) => addDays(colomboToday(), d);
const doc = async (path: string) => (await adminDb().doc(path).get()).data();
const first = { after: null, trail: [] };

type Customer = { uid: string; addressId: string };

async function newRequest(customer: Customer, mode: "urgent" | "quote_visit", overrides: Record<string, unknown> = {}) {
  const { id } = await createServiceRequest(
    customer.uid,
    createServiceRequestSchema.parse({
      submissionKey: key(),
      mode,
      categoryId: "plumbing",
      serviceId: "leak-repair",
      addressId: customer.addressId,
      title: mode === "urgent" ? "Burst pipe under sink" : "Dripping bathroom tap",
      description: "Water is leaking steadily from the fitting and the floor around it is wet all day.",
      urgency: mode === "urgent" ? "emergency" : "normal",
      timing: mode === "urgent" ? "asap" : "scheduled",
      preferredDate: mode === "urgent" ? "" : day(5),
      preferredTimeSlot: mode === "urgent" ? "" : "morning",
      accessInstructions: "Side gate",
      measurements: "",
      siteConditions: "",
      attachments: [],
      ...overrides,
    }),
  );
  return id;
}

/** A Technician Visit booked with tom for day 2, morning. */
async function visitBooking() {
  const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
  await seedTechnician("tom");
  const requestId = await newRequest(alice, "quote_visit");
  await submitVisitOffer(
    "tom",
    submitVisitOfferSchema.parse({
      requestId,
      inspectionFeeLkr: 1000,
      proposedVisits: [{ date: day(2), timeSlot: "morning" }],
      message: "",
    }),
  );
  const { bookingId } = await selectVisitOffer(alice.uid, { requestId, technicianId: "tom", visitIndex: 0 });
  return {
    alice,
    requestId,
    bookingId,
    customer: { uid: alice.uid, role: "customer" } as Actor,
    tom: { uid: "tom", role: "technician" } as Actor,
  };
}

const ask = (bookingId: string, d: number, timeSlot: "morning" | "afternoon" | "evening" = "afternoon") =>
  requestRescheduleSchema.parse({ bookingId, to: { date: day(d), timeSlot }, reason: "Away from home that morning" });
const answer = (bookingId: string, rescheduleId: string, decision: "approve" | "decline", note = "") =>
  respondRescheduleSchema.parse({ bookingId, rescheduleId, decision, note });
const slotPath = (d: number, timeSlot: string) => `technicians/tom/calendar/${day(d)}_${timeSlot}`;

describe("Rescheduling a visit", () => {
  it("won't move a visit to a time that has passed since it was asked for", async () => {
    const { bookingId, customer, tom } = await visitBooking();
    const { id } = await requestReschedule(customer, ask(bookingId, 4));
    // The request sat unanswered until its day went by.
    await adminDb().doc(`bookings/${bookingId}/reschedules/${id}`).update({ to: { date: day(-1), timeSlot: "afternoon" } });
    await expect(respondToReschedule(tom, answer(bookingId, id, "approve"))).rejects.toThrow(/already passed/);
    expect((await getBookingView(customer, bookingId))!.scheduledVisit).toEqual({ date: day(2), timeSlot: "morning" });
    await respondToReschedule(tom, answer(bookingId, id, "decline", "That day has gone"));
  });

  it("moves the visit and the technician's calendar when the other party approves", async () => {
    const { bookingId, customer, tom, alice, requestId } = await visitBooking();
    expect(await doc(slotPath(2, "morning"))).toMatchObject({ bookingId });

    const { id } = await requestReschedule(customer, ask(bookingId, 4));
    let view = (await getBookingView(tom, bookingId))!;
    expect(view.allowed.respondRescheduleId).toBe(id);
    expect(view.allowed.requestReschedule).toBe(false);
    expect((await getBookingView(customer, bookingId))!.allowed.withdrawRescheduleId).toBe(id);
    expect((await listNotifications("tom"))[0].title).toBe("The customer asked to move the visit");

    await respondToReschedule(tom, answer(bookingId, id, "approve"));
    view = (await getBookingView(customer, bookingId))!;
    expect(view.scheduledVisit).toEqual({ date: day(4), timeSlot: "afternoon" });
    expect(view.reschedules[0]).toMatchObject({ id, status: "approved", requestedBy: "customer" });
    expect(view.allowed.requestReschedule).toBe(true);
    expect(await doc(slotPath(2, "morning"))).toBeUndefined();
    expect(await doc(slotPath(4, "afternoon"))).toMatchObject({ bookingId });
    expect((await listRequestNotifications(alice.uid, requestId))[0].title).toBe("The visit has been moved");
    // A retried approval changes nothing.
    await respondToReschedule(tom, answer(bookingId, id, "approve"));
    expect((await getBookingView(customer, bookingId))!.scheduledVisit).toEqual({ date: day(4), timeSlot: "afternoon" });
  });

  it("keeps the agreed time when declined, and lets the requester withdraw", async () => {
    const { bookingId, customer, tom } = await visitBooking();
    const asked = await requestReschedule(tom, ask(bookingId, 3));
    await respondToReschedule(customer, answer(bookingId, asked.id, "decline", "Mornings only"));
    let view = (await getBookingView(customer, bookingId))!;
    expect(view.scheduledVisit).toEqual({ date: day(2), timeSlot: "morning" });
    expect(view.reschedules[0]).toMatchObject({ status: "declined", responseNote: "Mornings only" });

    const again = await requestReschedule(customer, ask(bookingId, 5));
    await withdrawReschedule(customer, bookingId, again.id);
    view = (await getBookingView(tom, bookingId))!;
    expect(view.reschedules.map((r) => r.status)).toEqual(["withdrawn", "declined"]);
    expect(view.allowed.respondRescheduleId).toBeNull();
    expect(await doc(slotPath(5, "afternoon"))).toBeUndefined();
  });

  it("only lets the other party answer, and keeps everyone else out", async () => {
    const { bookingId, customer, tom } = await visitBooking();
    await seedTechnician("tina");
    const { id } = await requestReschedule(customer, ask(bookingId, 4));
    await expect(respondToReschedule(customer, answer(bookingId, id, "approve"))).rejects.toThrow(/other party/);
    await expect(respondToReschedule({ uid: "tina", role: "technician" }, answer(bookingId, id, "approve"))).rejects.toThrow(
      /could not be found/,
    );
    await expect(requestReschedule({ uid: "root", role: "admin" }, ask(bookingId, 5))).rejects.toThrow(/Only the customer or the technician/);
    await expect(requestReschedule(tom, ask(bookingId, 5))).rejects.toThrow(/already a request/);
    await expect(withdrawReschedule(tom, bookingId, id)).rejects.toThrow(/could not be found/);
  });

  it("refuses a time the technician is already booked for", async () => {
    const { bookingId, customer, tom } = await visitBooking();
    // Another booking holds day 4 afternoon.
    await adminDb().doc(slotPath(4, "afternoon")).set({ date: day(4), timeSlot: "afternoon", bookingId: "other", requestId: "r", createdAt: new Date() });
    await expect(requestReschedule(customer, ask(bookingId, 4))).rejects.toThrow(/already booked/);

    // Taken after the request was made: approval fails and nothing moves.
    const { id } = await requestReschedule(customer, ask(bookingId, 6));
    await adminDb().doc(slotPath(6, "afternoon")).set({ date: day(6), timeSlot: "afternoon", bookingId: "other", requestId: "r", createdAt: new Date() });
    await expect(respondToReschedule(tom, answer(bookingId, id, "approve"))).rejects.toThrow(/since been booked/);
    expect((await getBookingView(customer, bookingId))!.scheduledVisit).toEqual({ date: day(2), timeSlot: "morning" });
    expect(await doc(slotPath(2, "morning"))).toMatchObject({ bookingId });
  });

  it("lets only one of two bookings take the same new slot", async () => {
    const one = await visitBooking();
    const bob = await createCustomerWithAddress("bob@example.com", "0777654321");
    const otherRequest = await newRequest(bob, "quote_visit");
    await submitVisitOffer(
      "tom",
      submitVisitOfferSchema.parse({ requestId: otherRequest, inspectionFeeLkr: 0, proposedVisits: [{ date: day(3), timeSlot: "morning" }], message: "" }),
    );
    const two = await selectVisitOffer(bob.uid, { requestId: otherRequest, technicianId: "tom", visitIndex: 0 });
    const a = await requestReschedule(one.customer, ask(one.bookingId, 5));
    const b = await requestReschedule({ uid: bob.uid, role: "customer" }, ask(two.bookingId, 5));
    const results = await Promise.allSettled([
      respondToReschedule(one.tom, answer(one.bookingId, a.id, "approve")),
      respondToReschedule(one.tom, answer(two.bookingId, b.id, "approve")),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const holder = (await doc(slotPath(5, "afternoon")))!.bookingId;
    expect([one.bookingId, two.bookingId]).toContain(holder);
  });

  it("closes a pending request once the technician sets off, or the job is cancelled", async () => {
    const travelling = await visitBooking();
    const { id } = await requestReschedule(travelling.customer, ask(travelling.bookingId, 4));
    await runBookingStep(travelling.tom, travelling.bookingId, "start_travel");
    const view = (await getBookingView(travelling.customer, travelling.bookingId))!;
    expect(view.reschedules[0]).toMatchObject({ id, status: "closed" });
    expect(view.allowed.requestReschedule).toBe(false);
    await expect(respondToReschedule(travelling.tom, answer(travelling.bookingId, id, "approve"))).rejects.toThrow(/already been answered/);

    await resetEmulators();
    await seedCatalogue();
    const cancelled = await visitBooking();
    const pending = await requestReschedule(cancelled.tom, ask(cancelled.bookingId, 4));
    await cancelBooking(cancelled.customer, { bookingId: cancelled.bookingId, reason: "Fixed it myself" });
    expect((await doc(`bookings/${cancelled.bookingId}/reschedules/${pending.id}`))!.status).toBe("closed");
    expect((await doc(`bookings/${cancelled.bookingId}`))!.pendingRescheduleId).toBeNull();
  });

  it("doesn't apply to Get Help Now jobs", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    await seedTechnician("tom");
    const requestId = await newRequest(alice, "urgent");
    const { bookingId } = await acceptUrgentRequest("tom", { requestId, inspectionFeeLkr: 1500, etaMinutes: 30, message: null });
    await expect(requestReschedule({ uid: alice.uid, role: "customer" }, ask(bookingId, 2))).rejects.toThrow(/Get Help Now/);
  });
});

describe("Customer updates", () => {
  it("tells the customer about acceptance and each step, linked to the request", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    await seedTechnician("tom");
    const requestId = await newRequest(alice, "urgent");
    const { bookingId } = await acceptUrgentRequest("tom", { requestId, inspectionFeeLkr: 1500, etaMinutes: 30, message: null });
    await runBookingStep({ uid: alice.uid, role: "customer" }, bookingId, "confirm_visit");
    await runBookingStep({ uid: "tom", role: "technician" }, bookingId, "start_travel");
    const updates = await listRequestNotifications(alice.uid, requestId);
    expect(updates.map((u) => u.title)).toContain("A technician accepted your request");
    expect(updates.length).toBeGreaterThanOrEqual(2);
    expect(updates.every((u) => u.link?.startsWith("/customer/"))).toBe(true);
    // The technician hears that the customer confirmed.
    expect((await listRequestNotifications("tom", requestId)).length).toBeGreaterThan(0);
  });

  it("tells the customer when a visit offer arrives", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    await seedTechnician("tom");
    const requestId = await newRequest(alice, "quote_visit");
    await submitVisitOffer(
      "tom",
      submitVisitOfferSchema.parse({ requestId, inspectionFeeLkr: 500, proposedVisits: [{ date: day(2), timeSlot: "evening" }], message: "" }),
    );
    expect((await listRequestNotifications(alice.uid, requestId)).map((u) => u.title)).toContain("New visit offer");
  });
});

describe("Booking lists", () => {
  it("lists only the party's own bookings, by group, a page at a time", async () => {
    const { alice, bookingId, customer } = await visitBooking();
    const bob = await createCustomerWithAddress("bob@example.com", "0777654321");
    expect((await listBookingsPage({ role: "customer", uid: bob.uid }, "all", first)).items).toEqual([]);
    expect((await listBookingsPage({ role: "customer", uid: alice.uid }, "active", first)).items.map((b) => b.id)).toEqual([bookingId]);
    expect((await listBookingsPage({ role: "technician", uid: "tom" }, "completed", first)).items).toEqual([]);

    await cancelBooking(customer, { bookingId, reason: "Plans changed" });
    expect((await listBookingsPage({ role: "customer", uid: alice.uid }, "cancelled", first)).items.map((b) => b.id)).toEqual([bookingId]);
    // Another customer can't page from Alice's booking into anything.
    const foreign = await listBookingsPage({ role: "customer", uid: bob.uid }, "all", { after: bookingId, trail: [] });
    expect(foreign.items).toEqual([]);
  });

  it("pages through a customer's requests without overlap", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    const ids = [];
    for (let i = 0; i < 5; i++) ids.push(await newRequest(alice, "quote_visit", { title: `Job number ${i + 1}` }));
    const seen: string[] = [];
    let page = { after: null as string | null, trail: [] as string[] };
    for (;;) {
      const result = await listCustomerRequestsPage(alice.uid, page, 2);
      seen.push(...result.items.map((r) => r.id));
      if (!result.nextAfter) break;
      page = { after: result.nextAfter, trail: page.after ? [...page.trail, page.after] : [] };
    }
    expect(seen).toHaveLength(5);
    expect(new Set(seen)).toEqual(new Set(ids));
  });
});

describe("Technician work queue", () => {
  const none: QueueFilters = { mode: null, categoryId: null, serviceId: null, district: null, urgency: null, timing: null };

  it("filters by type, urgency and timing within the technician's coverage", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    await seedTechnician("tom", { serviceDistricts: ["Kandy"] });
    const urgent = await newRequest(alice, "urgent");
    const visit = await newRequest(alice, "quote_visit");

    const all = await browseAvailableRequests("tom", none, first);
    expect(all.page.items.map((r) => r.id).sort()).toEqual([urgent, visit].sort());
    expect((await browseAvailableRequests("tom", { ...none, mode: "urgent" }, first)).page.items.map((r) => r.id)).toEqual([urgent]);
    expect((await browseAvailableRequests("tom", { ...none, urgency: "normal" }, first)).page.items.map((r) => r.id)).toEqual([visit]);
    expect((await browseAvailableRequests("tom", { ...none, timing: "scheduled" }, first)).page.items.map((r) => r.id)).toEqual([visit]);
    // A district filter outside their coverage can't reveal other requests.
    expect((await browseAvailableRequests("tom", { ...none, district: "Colombo" }, first)).page.items).toEqual([]);
  });

  it("pages through eligible requests and shows nothing to ineligible technicians", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    await seedTechnician("tom");
    await seedTechnician("sam", { verificationStatus: "suspended" });
    await seedTechnician("eve", { categoryIds: ["electrical"] });
    for (let i = 0; i < 3; i++) await newRequest(alice, "quote_visit", { title: `Visit job ${i + 1}` });

    const one = await browseAvailableRequests("tom", none, first, 2);
    expect(one.page.items).toHaveLength(2);
    expect(one.page.nextAfter).not.toBeNull();
    const two = await browseAvailableRequests("tom", none, { after: one.page.nextAfter, trail: [] }, 2);
    expect(two.page.items).toHaveLength(1);
    expect(two.page.nextAfter).toBeNull();
    expect(new Set([...one.page.items, ...two.page.items].map((r) => r.id)).size).toBe(3);

    expect((await browseAvailableRequests("sam", none, first)).page.items).toEqual([]);
    expect((await browseAvailableRequests("eve", none, first)).page.items).toEqual([]);
  });
});
