import { beforeEach, describe, expect, it } from "vitest";

import { parseAdminJobFilters, parseAdminRequestFilters } from "@/features/admin/filters";
import { countAdminJobs, countAdminRequests, getAdminRequestDetail, listAdminJobs, listAdminRequests } from "@/features/admin/server/operations";
import { listCustomersPage, listTechniciansPage } from "@/features/admin/server/queries";
import { submitVisitOfferSchema } from "@/features/bookings/schemas";
import { acceptUrgentRequest, cancelBooking } from "@/features/bookings/server/repository";
import { submitVisitOffer } from "@/features/bookings/server/quotes";
import { addDays, colomboToday, createServiceRequestSchema } from "@/features/requests/schemas";
import { createServiceRequest } from "@/features/requests/server/repository";
import { parseDirectoryFilters } from "@/features/technicians/directory";
import {
  getDirectoryTechnician,
  getDirectoryTechnicians,
  listDirectory,
  listTechnicianReviews,
} from "@/features/technicians/server/directory";
import { adminDb } from "@/lib/firebase/admin";

import { createCustomerWithAddress, resetEmulators, seedCatalogue, seedTechnician } from "./helpers";

beforeEach(async () => {
  await resetEmulators();
  await seedCatalogue();
});

const first = { after: null, trail: [] };
const day = (d: number) => addDays(colomboToday(), d);
const admin = { uid: "root", role: "admin" as const };
let n = 0;
const key = () => `dir-admin-${Date.now()}-${++n}-abcdef`;

async function newRequest(customerUid: string, addressId: string, mode: "urgent" | "quote_visit", title: string) {
  const { id } = await createServiceRequest(
    customerUid,
    createServiceRequestSchema.parse({
      submissionKey: key(),
      mode,
      categoryId: "plumbing",
      serviceId: "leak-repair",
      addressId,
      title,
      description: "Water is leaking steadily from the fitting and the floor around it is wet all day.",
      urgency: mode === "urgent" ? "emergency" : "normal",
      timing: mode === "urgent" ? "asap" : "scheduled",
      preferredDate: mode === "urgent" ? "" : day(5),
      preferredTimeSlot: mode === "urgent" ? "" : "morning",
      accessInstructions: "Side gate",
      measurements: "",
      siteConditions: "",
      attachments: [],
    }),
  );
  return id;
}

describe("Technician directory", () => {
  async function seedDirectory() {
    await seedTechnician("anil", {
      displayName: "Anil Silva",
      categoryIds: ["plumbing"],
      servicesByCategory: { plumbing: ["leak-repair"] },
      serviceDistricts: ["Kandy", "Matale"],
      availability: "online",
      workingDays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
      baseVisitFeeLkr: 1500,
      ratingAverage: 4.8,
      ratingCount: 3,
    });
    await seedTechnician("bimal", { displayName: "Bimal Fernando", categoryIds: ["electrical"], serviceDistricts: ["Colombo"], district: "Colombo", city: "Colombo", availability: "offline" });
    await seedTechnician("chamari", { displayName: "Chamari Perera", availability: "offline" });
    await seedTechnician("pending", { displayName: "Pending Person", verificationStatus: "pending" });
    await seedTechnician("suspended", { displayName: "Suspended Person", verificationStatus: "suspended" });
    await seedTechnician("disabled", { displayName: "Disabled Person", accountStatus: "disabled" });
  }

  it("lists only approved, active technicians, alphabetically, with public details only", async () => {
    await seedDirectory();
    const page = await listDirectory(parseDirectoryFilters({}), first);
    expect(page.items.map((t) => t.uid)).toEqual(["anil", "bimal", "chamari"]);
    const anil = page.items[0];
    expect(anil).toMatchObject({ online: true, ratingAverage: 4.8, ratingCount: 3, baseVisitFeeLkr: 1500, completedJobs: 0 });
    for (const field of ["email", "phoneNumber", "documents", "suspension", "photoPath", "approvedBy"]) {
      expect(anil).not.toHaveProperty(field);
    }
    expect(await getDirectoryTechnician("suspended")).toBeNull();
    expect(await getDirectoryTechnician("pending")).toBeNull();
    expect(await getDirectoryTechnician("nobody")).toBeNull();
    expect((await getDirectoryTechnicians(["chamari", "suspended", "anil"])).map((t) => t.uid)).toEqual(["chamari", "anil"]);
  });

  it("filters by service, service area, base, availability and working day", async () => {
    await seedDirectory();
    const uids = async (params: Record<string, string>) => (await listDirectory(parseDirectoryFilters(params), first)).items.map((t) => t.uid);
    expect(await uids({ category: "plumbing" })).toEqual(["anil", "chamari"]);
    expect(await uids({ category: "plumbing", service: "leak-repair" })).toEqual(["anil", "chamari"]);
    expect(await uids({ category: "plumbing", service: "other-service" })).toEqual(["chamari"]); // chamari offers all plumbing
    expect(await uids({ area: "Matale" })).toEqual(["anil"]);
    expect(await uids({ base: "Colombo" })).toEqual(["bimal"]);
    expect(await uids({ availability: "online" })).toEqual(["anil"]);
    // Only anil has working days set; unknown schedules aren't shown as available.
    expect(await uids({ date: day(3) })).toEqual(["anil"]);
  });

  it("pages through the directory", async () => {
    await seedDirectory();
    const one = await listDirectory(parseDirectoryFilters({}), first, 2);
    const two = await listDirectory(parseDirectoryFilters({}), { after: one.nextAfter, trail: [] }, 2);
    expect(one.items.map((t) => t.uid)).toEqual(["anil", "bimal"]);
    expect(two.items.map((t) => t.uid)).toEqual(["chamari"]);
    expect(two.nextAfter).toBeNull();
  });

  it("shows stored reviews with the customer's first name only", async () => {
    await seedDirectory();
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    expect(await listTechnicianReviews("anil")).toEqual([]);
    await adminDb().doc("reviews/r1").set({ bookingId: "b1", customerId: alice.uid, technicianId: "anil", categoryId: "plumbing", rating: 5, comment: "Quick and tidy", createdAt: new Date() });
    expect(await listTechnicianReviews("anil")).toEqual([
      expect.objectContaining({ rating: 5, comment: "Quick and tidy", customerFirstName: "Nimal" }),
    ]);
  });
});

describe("Admin oversight", () => {
  async function seedOperations() {
    const alice = await createCustomerWithAddress("alice@example.com", "0771234567");
    await seedTechnician("tom", { displayName: "Tom Jayasuriya" });
    const urgentId = await newRequest(alice.uid, alice.addressId, "urgent", "Burst pipe under sink");
    const visitId = await newRequest(alice.uid, alice.addressId, "quote_visit", "Dripping bathroom tap");
    const { bookingId } = await acceptUrgentRequest("tom", { requestId: urgentId, inspectionFeeLkr: 1500, etaMinutes: 30, message: null });
    await submitVisitOffer(
      "tom",
      submitVisitOfferSchema.parse({ requestId: visitId, inspectionFeeLkr: 800, proposedVisits: [{ date: day(2), timeSlot: "morning" }], message: "Can come early" }),
    );
    return { alice, urgentId, visitId, bookingId };
  }

  it("refuses anyone who isn't an administrator", async () => {
    const { visitId } = await seedOperations();
    for (const role of ["customer", "technician", null] as const) {
      const actor = { uid: "someone", role };
      await expect(listAdminRequests(actor, parseAdminRequestFilters({}), first)).rejects.toThrow(/Only administrators/);
      await expect(listAdminJobs(actor, parseAdminJobFilters({}), first)).rejects.toThrow(/Only administrators/);
      await expect(getAdminRequestDetail(actor, visitId)).rejects.toThrow(/Only administrators/);
      await expect(countAdminRequests(actor)).rejects.toThrow(/Only administrators/);
      await expect(listCustomersPage(actor, "all", first)).rejects.toThrow(/Only administrators/);
      await expect(listTechniciansPage(actor, "all", first)).rejects.toThrow(/Only administrators/);
    }
  });

  it("filters and searches requests", async () => {
    const { urgentId, visitId } = await seedOperations();
    const ids = async (params: Record<string, string>) =>
      (await listAdminRequests(admin, parseAdminRequestFilters(params), first)).items.map((r) => r.id);
    expect((await ids({})).sort()).toEqual([urgentId, visitId].sort());
    expect(await ids({ status: "assigned" })).toEqual([urgentId]);
    expect(await ids({ mode: "quote_visit" })).toEqual([visitId]);
    expect(await ids({ district: "Colombo" })).toEqual([]);
    expect(await ids({ q: "bathroom TAP" })).toEqual([visitId]);
    expect((await ids({ q: "nimal" })).length).toBe(2); // customer name
    expect(await ids({ q: urgentId })).toEqual([urgentId]); // exact id
    expect(await countAdminRequests(admin)).toMatchObject({ all: 2, open: 1, assigned: 1, cancelled: 0 });
  });

  it("filters and searches jobs", async () => {
    const { bookingId, alice } = await seedOperations();
    const ids = async (params: Record<string, string>) => (await listAdminJobs(admin, parseAdminJobFilters(params), first)).items.map((j) => j.id);
    expect(await ids({ status: "active" })).toEqual([bookingId]);
    expect(await ids({ q: "jayasuriya" })).toEqual([bookingId]); // technician name
    expect(await ids({ q: bookingId })).toEqual([bookingId]);
    await cancelBooking({ uid: alice.uid, role: "customer" }, { bookingId, reason: "Fixed it myself" });
    expect(await ids({ status: "active" })).toEqual([]);
    expect(await ids({ status: "cancelled" })).toEqual([bookingId]);
    expect(await countAdminJobs(admin)).toEqual({ all: 1, active: 0, completed: 0, cancelled: 1 });
  });

  it("shows a request's private details, history and every response", async () => {
    const { visitId, alice } = await seedOperations();
    const detail = (await getAdminRequestDetail(admin, visitId))!;
    expect(detail.request.address).toMatchObject({ city: "Kandy" });
    expect(detail.request.accessInstructions).toBe("Side gate");
    expect(detail.request.history[0]).toMatchObject({ from: null, to: "open" });
    expect(detail.customer).toMatchObject({ uid: alice.uid, name: "Nimal Perera", email: "alice@example.com" });
    expect(detail.offers).toEqual([
      expect.objectContaining({ technicianId: "tom", technicianName: "Tom Jayasuriya", status: "pending", inspectionFeeLkr: 800, message: "Can come early" }),
    ]);
    expect(await getAdminRequestDetail(admin, "missing-request-id")).toBeNull();
  });
});
