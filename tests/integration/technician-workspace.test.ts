import { beforeEach, describe, expect, it } from "vitest";

import type { CurrentUser } from "@/features/auth/server/dal";
import { submitQuotationSchema, submitRemoteQuotationSchema } from "@/features/bookings/schemas";
import {
  BUSY_WITH_URGENT_JOB,
  acceptUrgentRequest,
  cancelBooking,
  countAvailableTechnicians,
  listAvailableRequests,
  runBookingStep,
  setAvailability,
  submitQuotation,
  type Actor,
} from "@/features/bookings/server/repository";
import { selectVisitOffer, submitRemoteQuotation, submitVisitOffer } from "@/features/bookings/server/quotes";
import { listNotifications, markNotificationsRead, countUnreadNotifications } from "@/features/notifications/server/notify";
import { addDays, colomboToday, createServiceRequestSchema } from "@/features/requests/schemas";
import { createServiceRequest } from "@/features/requests/server/repository";
import { weekdayOf } from "@/features/technicians/availability";
import {
  technicianAboutSchema,
  technicianApplicationSchema,
  technicianScheduleSchema,
  technicianServicesSchema,
} from "@/features/technicians/schemas";
import { reinstateTechnician, suspendTechnician } from "@/features/technicians/server/account-control";
import { reviewApplication, submitApplication } from "@/features/technicians/server/applications";
import { getWorkspaceOverview } from "@/features/technicians/server/overview";
import {
  getTechnicianProfileView,
  listUpcomingVisits,
  updateTechnicianAbout,
  updateTechnicianSchedule,
  updateTechnicianServices,
} from "@/features/technicians/server/workspace";
import { weekdays } from "@/features/technicians/types";
import { adminAuth, adminDb } from "@/lib/firebase/admin";

import { createCustomer, createCustomerWithAddress, resetEmulators, seedCatalogue, seedTechnician, uploadAs } from "./helpers";

/*
 * Phase 7: what pending, rejected, document-requested, approved and
 * suspended technicians can and can't do, checked on the server.
 */

beforeEach(async () => {
  await resetEmulators();
  await seedCatalogue();
});

let n = 0;
const key = () => `workspace-test-${Date.now()}-${++n}-abcdef`;
const day = (d: number) => addDays(colomboToday(), d);
const data = async (path: string) => (await adminDb().doc(path).get()).data();

const user = (uid: string, role: CurrentUser["role"]): CurrentUser => ({
  uid,
  role,
  email: `${uid}@example.com`,
  emailVerified: true,
  accountStatus: "active",
  displayName: uid,
  phoneNumber: null,
  photoURL: null,
});
const admin = user("root", "admin");

type Customer = { uid: string; addressId: string };

async function request(
  customer: Customer,
  mode: "urgent" | "quote_visit" | "quote_online",
  overrides: Record<string, unknown> = {},
) {
  const submissionKey = key();
  const attachments = [];
  if (mode === "quote_online") {
    const path = `requestMedia/${customer.uid}/${submissionKey}/1-sink.jpg`;
    await uploadAs(path, "image/jpeg");
    attachments.push({ storagePath: path, contentType: "image/jpeg", sizeBytes: 4, name: "sink.jpg" });
  }
  const { id } = await createServiceRequest(
    customer.uid,
    createServiceRequestSchema.parse({
      submissionKey,
      mode,
      categoryId: "plumbing",
      serviceId: "leak-repair",
      addressId: customer.addressId,
      title: "Leaking pipe under sink",
      description: "Water drips from the pipe under the kitchen sink whenever the tap is used.",
      urgency: mode === "urgent" ? "emergency" : "normal",
      timing: mode === "urgent" ? "asap" : "scheduled",
      preferredDate: mode === "urgent" ? "" : day(5),
      preferredTimeSlot: mode === "urgent" ? "" : "morning",
      accessInstructions: "",
      measurements: mode === "quote_online" ? "Half-inch pipe" : "",
      attachments,
      ...overrides,
    }),
  );
  return id;
}

const visitOffer = (requestId: string, slots: { date: string; timeSlot: "morning" | "afternoon" | "evening" }[]) => ({
  requestId,
  inspectionFeeLkr: 1500,
  proposedVisits: slots,
  message: null,
});
const accept = (uid: string, requestId: string) =>
  acceptUrgentRequest(uid, { requestId, inspectionFeeLkr: 1000, etaMinutes: 30, message: null });

const onSiteQuote = (bookingId: string) =>
  submitQuotationSchema.parse({
    bookingId,
    submissionKey: key(),
    inspectionFindings: "Corroded compression fitting on the cold supply line; needs replacing.",
    lineItems: [{ kind: "labour", description: "Replace fitting", quantity: 1, unitPriceLkr: 3000 }],
    estimatedDurationHours: "2",
    notes: "",
  });

const remoteQuote = (requestId: string) =>
  submitRemoteQuotationSchema.parse({
    requestId,
    submissionKey: key(),
    lineItems: [{ kind: "labour", description: "Replace trap", quantity: 1, unitPriceLkr: 4000 }],
    estimatedDurationHours: 2,
    exclusions: "",
    assumptions: "",
    notes: "",
    validForDays: 7,
  });

const applicationInput = () =>
  technicianApplicationSchema.parse({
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
    qualificationDocumentPaths: [],
  });

const aboutInput = (overrides: Record<string, unknown> = {}) =>
  technicianAboutSchema.parse({
    bio: "Licensed plumber with ten years fixing leaks and fitting water heaters in Kandy.",
    yearsOfExperience: "10",
    district: "Kandy",
    city: "Peradeniya",
    languages: ["sinhala", "english"],
    skills: "PPR pipes",
    ...overrides,
  });

async function applicant() {
  const uid = await createCustomer("pat@example.com", "0771112222");
  await adminAuth().updateUser(uid, { emailVerified: true });
  await adminDb().doc(`customers/${uid}`).update({ photoURL: "https://example.test/pat.jpg" });
  return { uid, user: user(uid, "customer") };
}

describe("applicants who aren't approved", () => {
  it("have no technician access while pending, documents-requested or rejected, then start clean when approved", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    const visitRequest = await request(alice, "quote_visit");
    const pat = await applicant();
    await submitApplication(pat.user, applicationInput());

    const expectNoTechnicianAccess = async () => {
      expect(await data(`technicians/${pat.uid}`)).toBeUndefined();
      expect(await listAvailableRequests(pat.uid)).toEqual({ technician: null, requests: [] });
      await expect(submitVisitOffer(pat.uid, visitOffer(visitRequest, [{ date: day(2), timeSlot: "morning" }]))).rejects.toThrow(
        /profile could not be found/,
      );
      await expect(setAvailability(pat.uid, "online")).rejects.toThrow(/profile could not be found/);
      await expect(updateTechnicianAbout(pat.uid, aboutInput())).rejects.toThrow(/profile could not be found/);
      expect(await getTechnicianProfileView(pat.uid)).toBeNull();
    };

    // Pending.
    await expectNoTechnicianAccess();

    // The admin asks for more documents; the applicant is told what and can resubmit.
    await reviewApplication(admin, {
      applicantUid: pat.uid,
      decision: "info_requested",
      requestedInformation: "Upload a clear copy of your NVQ certificate.",
    });
    expect(await data(`technicianApplications/${pat.uid}`)).toMatchObject({
      applicationStatus: "info_requested",
      requestedInformation: "Upload a clear copy of your NVQ certificate.",
    });
    expect((await listNotifications(pat.uid))[0]).toMatchObject({
      title: "Your technician application needs more documents",
      body: "Upload a clear copy of your NVQ certificate.",
      link: "/technician/application",
    });
    await expectNoTechnicianAccess();
    // Only an admin decides: the applicant can't approve, and a document request can't jump to approved.
    await expect(
      reviewApplication(pat.user, { applicantUid: pat.uid, decision: "approved" }),
    ).rejects.toThrow(/Only administrators/);
    await expect(reviewApplication(admin, { applicantUid: pat.uid, decision: "approved" })).rejects.toThrow(/Cannot move/);

    await submitApplication(pat.user, applicationInput());
    expect(await data(`technicianApplications/${pat.uid}`)).toMatchObject({
      applicationStatus: "pending",
      requestedInformation: null,
      submissionCount: 2,
    });

    // Rejected.
    await reviewApplication(admin, {
      applicantUid: pat.uid,
      decision: "rejected",
      rejectionReason: "The certificate copy is unreadable; please rescan it.",
    });
    await expectNoTechnicianAccess();
    await submitApplication(pat.user, applicationInput());

    // Approved: a real profile with nothing invented.
    await reviewApplication(admin, { applicantUid: pat.uid, decision: "approved" });
    expect(await data(`technicians/${pat.uid}`)).toMatchObject({
      verificationStatus: "approved",
      accountStatus: "active",
      availability: "offline",
      qualifications: "NVQ Level 4 Plumbing",
      ratingAverage: 0,
      ratingCount: 0,
      completedJobs: 0,
      languages: [],
      workingDays: [],
      workingHours: null,
      suspension: null,
    });
    expect((await adminAuth().getUser(pat.uid)).customClaims?.role).toBe("technician");
    const profile = (await getTechnicianProfileView(pat.uid))!;
    expect(profile.completion.percent).toBe(75);
    expect(profile.completion.items.filter((i) => !i.done).map((i) => i.key)).toEqual(["languages", "hours"]);
    expect((await listNotifications(pat.uid))[0].title).toBe("You're approved as a Handy Ceylon technician");

    const listing = await listAvailableRequests(pat.uid);
    expect(listing.technician).toMatchObject({ canQuote: true, canAcceptUrgent: false });
    expect(listing.requests.map((r) => r.id)).toEqual([visitRequest]);
  });
});

describe("suspended technicians", () => {
  it("lose access to requests and responses until an admin reinstates them", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    const urgent = await request(alice, "urgent");
    const visit = await request(alice, "quote_visit");
    const online = await request(alice, "quote_online");
    await seedTechnician("tom");
    await suspendTechnician(admin, { technicianUid: "tom", reason: "Customer complaints are under review." });

    expect(await data("technicians/tom")).toMatchObject({
      verificationStatus: "suspended",
      availability: "offline",
      suspension: { reason: "Customer complaints are under review.", by: "root" },
    });
    const listing = await listAvailableRequests("tom");
    expect(listing.requests).toEqual([]);
    expect(listing.technician).toMatchObject({ canQuote: false, canAcceptUrgent: false });
    expect(listing.technician?.blockedReason).toMatch(/suspended/);
    await expect(setAvailability("tom", "online")).rejects.toThrow(/can't go online/);
    await expect(accept("tom", urgent)).rejects.toThrow(/suspended/);
    await expect(submitVisitOffer("tom", visitOffer(visit, [{ date: day(2), timeSlot: "morning" }]))).rejects.toThrow(
      /suspended/,
    );
    await expect(submitRemoteQuotation("tom", remoteQuote(online))).rejects.toThrow(/suspended/);
    expect(await countAvailableTechnicians("plumbing", "Kandy", { requireOnline: false })).toBe(0);
    expect((await listNotifications("tom"))[0].title).toBe("Your technician account is suspended");

    // Editing their own profile can't lift the suspension.
    await updateTechnicianAbout("tom", aboutInput({ verificationStatus: "approved" }));
    expect(await data("technicians/tom")).toMatchObject({ verificationStatus: "suspended", city: "Peradeniya" });

    await reinstateTechnician(admin, { technicianUid: "tom", reason: "The council confirmed the licence." });
    expect(await data("technicians/tom")).toMatchObject({ verificationStatus: "approved", suspension: null });
    expect((await listAvailableRequests("tom")).requests.map((r) => r.id).sort()).toEqual([urgent, visit, online].sort());
    await setAvailability("tom", "online");
    await accept("tom", urgent);
  });

  it("are stopped mid-job at the next step or quotation, but can still hand the job back", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    const customer: Actor = { uid: alice.uid, role: "customer" };
    const tom: Actor = { uid: "tom", role: "technician" };
    await seedTechnician("tom");
    const first = await accept("tom", await request(alice, "urgent"));
    await runBookingStep(customer, first.bookingId, "confirm_visit");
    await suspendTechnician(admin, { technicianUid: "tom", reason: "Licence check pending with the council." });
    await expect(runBookingStep(tom, first.bookingId, "start_travel")).rejects.toThrow(/suspended/);

    await reinstateTechnician(admin, { technicianUid: "tom", reason: "The council confirmed the licence." });
    await runBookingStep(tom, first.bookingId, "start_travel");
    await runBookingStep(tom, first.bookingId, "arrive");
    await suspendTechnician(admin, { technicianUid: "tom", reason: "Licence check pending with the council." });
    await expect(submitQuotation("tom", onSiteQuote(first.bookingId))).rejects.toThrow(/suspended/);

    // Pulling out stays possible, so the customer isn't left waiting on a suspended technician.
    await cancelBooking(tom, { bookingId: first.bookingId, reason: "Account suspended" });
    expect((await data(`bookings/${first.bookingId}`))?.status).toBe("cancelled");
  });

  it("can hand back a job booked before the suspension, reopening the request for others", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    const requestId = await request(alice, "urgent");
    await seedTechnician("tom");
    const { bookingId } = await accept("tom", requestId);
    await suspendTechnician(admin, { technicianUid: "tom", reason: "Licence check pending with the council." });
    const outcome = await cancelBooking({ uid: "tom", role: "technician" }, { bookingId, reason: "Account suspended" });
    expect(outcome.reopensRequest).toBe(true);
    expect((await data(`serviceRequests/${requestId}`))?.status).toBe("open");
  });

  it("can't be chosen by a customer, even for an offer made before the suspension", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    const visit = await request(alice, "quote_visit");
    await seedTechnician("tom");
    await submitVisitOffer("tom", visitOffer(visit, [{ date: day(2), timeSlot: "morning" }]));
    await suspendTechnician(admin, { technicianUid: "tom", reason: "Customer complaints are under review." });
    await expect(selectVisitOffer(alice.uid, { requestId: visit, technicianId: "tom", visitIndex: 0 })).rejects.toThrow(
      /can't take jobs right now/,
    );
  });

  it("are suspended and reinstated only by administrators", async () => {
    await seedTechnician("tom");
    await seedTechnician("tina");
    await expect(
      suspendTechnician(user("tina", "technician"), { technicianUid: "tom", reason: "I don't like their prices." }),
    ).rejects.toThrow(/Only administrators/);
    await expect(
      suspendTechnician(user("alice", "customer"), { technicianUid: "tom", reason: "Late for the visit today." }),
    ).rejects.toThrow(/Only administrators/);
    await expect(reinstateTechnician(user("tom", "technician"), { technicianUid: "tom", reason: "I would like to work again." })).rejects.toThrow(/Only administrators/);
    await expect(suspendTechnician(admin, { technicianUid: "root", reason: "Suspending myself for testing." })).rejects.toThrow(
      /your own/,
    );
    await expect(suspendTechnician(admin, { technicianUid: "ghost", reason: "No such technician here." })).rejects.toThrow(
      /not found/,
    );
    expect((await data("technicians/tom"))?.verificationStatus).toBe("approved");
  });
});

describe("services and matching", () => {
  async function seedDrainService() {
    const now = new Date();
    await adminDb().doc("services/drain-cleaning").set({
      categoryId: "plumbing",
      subcategoryId: null,
      name: "Drain cleaning",
      description: "Drain cleaning",
      active: true,
      sortOrder: 1,
      createdAt: now,
      updatedAt: now,
    });
  }

  const services = (overrides: Record<string, unknown> = {}) =>
    technicianServicesSchema.parse({
      categoryIds: ["plumbing"],
      serviceIds: [],
      serviceDistricts: ["Kandy"],
      travelRadiusKm: "20",
      baseVisitFeeLkr: "1200",
      ...overrides,
    });

  it("only accepts active categories, and services from the chosen categories", async () => {
    await seedTechnician("tom");
    await expect(updateTechnicianServices("tom", services({ categoryIds: ["plumbing", "painting"] }))).rejects.toThrow(
      /no longer available/,
    );
    await expect(updateTechnicianServices("tom", services({ serviceIds: ["rewiring"] }))).rejects.toThrow(/selected categories/);
    await expect(updateTechnicianServices("tom", services({ serviceIds: ["retired-service"] }))).rejects.toThrow(
      /selected categories/,
    );
    await updateTechnicianServices("tom", services({ categoryIds: ["plumbing", "electrical"], serviceIds: ["leak-repair"] }));
    expect(await data("technicians/tom")).toMatchObject({
      categoryIds: ["plumbing", "electrical"],
      servicesByCategory: { plumbing: ["leak-repair"] },
      travelRadiusKm: 20,
      baseVisitFeeLkr: 1200,
      verificationStatus: "approved",
    });
    expect((await listAvailableRequests("tom")).technician?.baseVisitFeeLkr).toBe(1200);
  });

  it("shows a request only to technicians offering its specific service", async () => {
    await seedDrainService();
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    await seedTechnician("tom", { availability: "offline" });
    await seedTechnician("tina", { availability: "offline" });
    await updateTechnicianServices("tom", services({ serviceIds: ["leak-repair"] }));
    const drains = await request(alice, "quote_visit", { serviceId: "drain-cleaning" });

    expect((await listAvailableRequests("tom")).requests).toEqual([]);
    expect((await listAvailableRequests("tina")).requests.map((r) => r.id)).toEqual([drains]);
    await expect(submitVisitOffer("tom", visitOffer(drains, [{ date: day(2), timeSlot: "morning" }]))).rejects.toThrow(
      /service you don't offer/,
    );
    expect(
      await countAvailableTechnicians("plumbing", "Kandy", { requireOnline: false, serviceId: "drain-cleaning" }),
    ).toBe(1);
    expect(await countAvailableTechnicians("plumbing", "Kandy", { requireOnline: false, serviceId: "leak-repair" })).toBe(2);
  });
});

describe("availability and existing assignments", () => {
  it("rejects visit times on days off, non-working days and outside working hours", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    const visit = await request(alice, "quote_visit");
    await seedTechnician("tom");
    const offDay = weekdayOf(day(3));
    await updateTechnicianSchedule(
      "tom",
      technicianScheduleSchema.parse({
        workingDays: weekdays.filter((d) => d !== offDay),
        workingHours: { start: "12:00", end: "18:00" },
        unavailableDates: [day(2)],
      }),
    );

    const offerAt = (date: string, timeSlot: "morning" | "afternoon" | "evening") =>
      submitVisitOffer("tom", visitOffer(visit, [{ date, timeSlot }]));
    await expect(offerAt(day(2), "afternoon")).rejects.toThrow(/day off/);
    await expect(offerAt(day(3), "afternoon")).rejects.toThrow(/isn't one of your working days/);
    await expect(offerAt(day(4), "morning")).rejects.toThrow(/outside your working hours/);
    await offerAt(day(4), "afternoon");

    // A day off added after the offer stops the customer booking that time.
    await updateTechnicianSchedule(
      "tom",
      technicianScheduleSchema.parse({
        workingDays: weekdays.filter((d) => d !== offDay),
        workingHours: { start: "12:00", end: "18:00" },
        unavailableDates: [day(4)],
      }),
    );
    await expect(selectVisitOffer(alice.uid, { requestId: visit, technicianId: "tom", visitIndex: 0 })).rejects.toThrow(
      /no longer available at that time/,
    );
  });

  it("books each technician time slot once, even when two customers pick it at the same moment", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    const bob = await createCustomerWithAddress("bob@example.com", "0779876543");
    await seedTechnician("tom");
    const slot = { date: day(2), timeSlot: "morning" as const };
    const aliceRequest = await request(alice, "quote_visit");
    const bobRequest = await request(bob, "quote_visit");
    await submitVisitOffer("tom", visitOffer(aliceRequest, [slot]));
    await submitVisitOffer("tom", visitOffer(bobRequest, [slot]));

    const results = await Promise.allSettled([
      selectVisitOffer(alice.uid, { requestId: aliceRequest, technicianId: "tom", visitIndex: 0 }),
      selectVisitOffer(bob.uid, { requestId: bobRequest, technicianId: "tom", visitIndex: 0 }),
    ]);
    const won = results.findIndex((r) => r.status === "fulfilled");
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results[1 - won];
    expect(lost.status === "rejected" && String(lost.reason)).toMatch(/since been booked/);

    const calendar = await adminDb().collection("technicians/tom/calendar").get();
    expect(calendar.docs.map((d) => d.id)).toEqual([`${slot.date}_morning`]);
    expect(await listUpcomingVisits("tom")).toHaveLength(1);

    // A new offer can't propose the booked time either.
    const third = await request(alice, "quote_visit");
    await expect(submitVisitOffer("tom", visitOffer(third, [slot]))).rejects.toThrow(/already have a visit booked/);

    // Cancelling frees the slot, and the other customer can now book it.
    const winner = won === 0 ? alice : bob;
    const loser = won === 0 ? { customer: bob, requestId: bobRequest } : { customer: alice, requestId: aliceRequest };
    const { bookingId } = (results[won] as PromiseFulfilledResult<{ bookingId: string }>).value;
    await cancelBooking({ uid: winner.uid, role: "customer" }, { bookingId, reason: "Plans changed" });
    expect((await adminDb().collection("technicians/tom/calendar").get()).empty).toBe(true);
    await selectVisitOffer(loser.customer.uid, { requestId: loser.requestId, technicianId: "tom", visitIndex: 0 });
    expect(await listUpcomingVisits("tom")).toHaveLength(1);
  });

  it("takes one urgent job at a time, even when accepting two at once", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    const bob = await createCustomerWithAddress("bob@example.com", "0779876543");
    await seedTechnician("tom");
    const [r1, r2] = [await request(alice, "urgent"), await request(bob, "urgent")];

    const results = await Promise.allSettled([accept("tom", r1), accept("tom", r2)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(String(lost.reason)).toContain(BUSY_WITH_URGENT_JOB);
    expect((await adminDb().collection("bookings").where("technicianId", "==", "tom").get()).size).toBe(1);

    const listing = await listAvailableRequests("tom");
    expect(listing.technician).toMatchObject({ canAcceptUrgent: false, blockedReason: BUSY_WITH_URGENT_JOB, canQuote: true });

    // Handing the first job back frees the technician for the other request.
    const { bookingId } = (results.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{ bookingId: string }>).value;
    await cancelBooking({ uid: "tom", role: "technician" }, { bookingId, reason: "Taking the closer job" });
    const other = results[0].status === "fulfilled" ? r2 : r1;
    await accept("tom", other);
  });
});

describe("notifications and the dashboard", () => {
  it("tell technicians about customer decisions, and only their owner can mark them read", async () => {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    await seedTechnician("tom");
    await seedTechnician("tina");
    const visit = await request(alice, "quote_visit");
    await submitVisitOffer("tom", visitOffer(visit, [{ date: day(2), timeSlot: "morning" }]));
    await submitVisitOffer("tina", visitOffer(visit, [{ date: day(3), timeSlot: "afternoon" }]));

    const before = await getWorkspaceOverview("tom");
    expect(before.pendingOffers).toMatchObject({ ok: true, data: [{ requestId: visit, inspectionFeeLkr: 1500 }] });

    const { bookingId } = await selectVisitOffer(alice.uid, { requestId: visit, technicianId: "tom", visitIndex: 0 });
    const [tomInbox, tinaInbox] = [await listNotifications("tom"), await listNotifications("tina")];
    expect(tomInbox).toEqual([
      expect.objectContaining({ title: "Your visit offer was selected", link: `/technician/jobs/${bookingId}`, read: false }),
    ]);
    expect(tinaInbox).toEqual([expect.objectContaining({ title: "The customer chose another technician", read: false })]);

    // Someone else's notification id does nothing.
    expect(await markNotificationsRead("tina", [tomInbox[0].id])).toBe(0);
    expect(await countUnreadNotifications("tom")).toBe(1);
    expect(await markNotificationsRead("tom", "all")).toBe(1);
    expect(await countUnreadNotifications("tom")).toBe(0);
    expect(await countUnreadNotifications("tina")).toBe(1);

    const after = await getWorkspaceOverview("tom");
    expect(after.pendingOffers).toEqual({ ok: true, data: [] });
    expect(after.upcomingVisits).toMatchObject({ ok: true, data: [{ bookingId, date: day(2), timeSlot: "morning" }] });
    expect(after.jobs.ok && after.jobs.data.assigned.map((b) => b.id)).toEqual([bookingId]);

    // The customer cancelling tells the technician.
    await cancelBooking({ uid: alice.uid, role: "customer" }, { bookingId, reason: "Plans changed" });
    expect(await countUnreadNotifications("tom")).toBe(1);
  });
});
