import { beforeEach, describe, expect, it } from "vitest";

import { listAuditFor } from "@/features/admin/server/audit";
import { createCategorySchema, createServiceSchema, saveSubcategorySchema, setCatalogueActiveSchema, setCategoryImageSchema, updateCategorySchema, updateServiceSchema } from "@/features/catalogue/schemas";
import {
  createCategory,
  createService,
  getAdminCategory,
  loadFullCatalogue,
  removeCategoryImage,
  saveSubcategory,
  setCatalogueActive,
  setCategoryImage,
  updateCategory,
  updateService,
} from "@/features/catalogue/server/admin";
import { loadActiveCatalogue } from "@/features/catalogue/server/repository";
import { decideQuotation, runBookingStep } from "@/features/bookings/server/repository";
import { adminDb, adminStorage } from "@/lib/firebase/admin";

import { finishJob, resetEmulators, seedCatalogue, uploadAs } from "./helpers";
import { inspectedJob, read, root, sandbox } from "./payment-helpers";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

beforeEach(async () => {
  sandbox();
  await resetEmulators();
  await seedCatalogue();
});

const categoryInput = { name: "Garden & Landscaping", description: "Lawns, trees and garden walls.", icon: "wrench", keywords: "lawn, tree, lawn", sortOrder: "30" };
const serviceInput = { categoryId: "plumbing", name: "Tap fitting", description: "New taps fitted and tested.", requirements: "The new tap\nWater turned off\n", subcategoryId: "leaks", sortOrder: "5" };
const hide = (type: "category" | "subcategory" | "service", id: string, extra: object = {}) =>
  setCatalogueActive(root, setCatalogueActiveSchema.parse({ type, id, active: false, reason: "No technicians offer it any more.", ...extra }));
const show = (type: "category" | "service", id: string) => setCatalogueActive(root, setCatalogueActiveSchema.parse({ type, id, active: true }));
const publicNames = async () => {
  const { categories, services } = await loadActiveCatalogue();
  return { categories: categories.map((c) => c.id), services: services.map((s) => s.id) };
};

describe("editing the catalogue", () => {
  it("creates entries hidden, and shows them when made live", async () => {
    const { id } = await createCategory(root, createCategorySchema.parse(categoryInput));
    expect(id).toBe("garden-landscaping");
    expect(await read(`serviceCategories/${id}`)).toMatchObject({ active: false, keywords: ["lawn", "tree"], sortOrder: 30, editedBy: "root" });
    const service = await createService(root, createServiceSchema.parse({ ...serviceInput, categoryId: id, name: "Tree cutting", subcategoryId: "" }));
    expect((await publicNames()).categories).not.toContain(id);
    await show("category", id);
    await show("service", service.id);
    expect(await publicNames()).toMatchObject({ categories: expect.arrayContaining([id]), services: expect.arrayContaining([service.id]) });
    await expect(createCategory(root, createCategorySchema.parse(categoryInput))).rejects.toThrow(/already a category/);
  });

  it("saves requirements and order, and records only what changed", async () => {
    const { id } = await createService(root, createServiceSchema.parse(serviceInput));
    await show("service", id);
    const service = (await loadActiveCatalogue()).services.find((s) => s.id === id);
    expect(service).toMatchObject({ requirements: ["The new tap", "Water turned off"], subcategoryId: "leaks" });
    const fields = { ...serviceInput, categoryId: undefined }; // a service stays in its category
    await updateService(root, updateServiceSchema.parse({ ...fields, serviceId: id })); // nothing changed
    await updateService(root, updateServiceSchema.parse({ ...fields, serviceId: id, sortOrder: "1" }));
    const history = await listAuditFor(root, id);
    expect(history.map((h) => h.action)).toEqual(["service_updated", "service_activated", "service_created"]);
    expect(history[0].changes).toEqual([{ field: "Display order", from: "5", to: "1" }]);
    await expect(updateService(root, updateServiceSchema.parse({ ...fields, serviceId: id, subcategoryId: "wiring" }))).rejects.toThrow(/this category's subcategories/);
  });

  it("adds, renames and hides subcategories", async () => {
    await saveSubcategory(root, saveSubcategorySchema.parse({ categoryId: "plumbing", name: "Water heaters", sortOrder: "2" }));
    await saveSubcategory(root, saveSubcategorySchema.parse({ categoryId: "plumbing", subcategoryId: "leaks", name: "Leaks and bursts", sortOrder: "0" }));
    expect((await read("serviceCategories/plumbing")).subcategories).toMatchObject([
      { id: "leaks", name: "Leaks and bursts", active: true },
      { id: "water-heaters", active: true },
    ]);
    await hide("subcategory", "leaks", { categoryId: "plumbing" });
    expect((await publicNames()).services).not.toContain("leak-repair");
  });

  it("belongs to administrators", async () => {
    for (const role of ["customer", "technician", null] as const) {
      const actor = { uid: "tom", role };
      await expect(loadFullCatalogue(actor)).rejects.toThrow(/Only administrators/);
      await expect(getAdminCategory(actor, "plumbing")).rejects.toThrow(/Only administrators/);
      await expect(createCategory(actor, createCategorySchema.parse(categoryInput))).rejects.toThrow(/Only administrators/);
      await expect(updateCategory(actor, updateCategorySchema.parse({ ...categoryInput, categoryId: "plumbing" }))).rejects.toThrow(/Only administrators/);
      await expect(createService(actor, createServiceSchema.parse(serviceInput))).rejects.toThrow(/Only administrators/);
      await expect(setCatalogueActive(actor, setCatalogueActiveSchema.parse({ type: "service", id: "rewiring", active: false, reason: "I don't like it here." }))).rejects.toThrow(/Only administrators/);
      await expect(removeCategoryImage(actor, "plumbing")).rejects.toThrow(/Only administrators/);
    }
    expect((await adminDb().collection("adminAuditLog").get()).size).toBe(0);
  });
});

describe("hiding something in use", () => {
  it("needs a reason, and a confirmation while requests or jobs use it", async () => {
    expect(setCatalogueActiveSchema.safeParse({ type: "service", id: "rewiring", active: false, reason: "" }).success).toBe(false);
    await hide("service", "rewiring"); // unused: no confirmation

    const job = await inspectedJob();
    expect(await getAdminCategory(root, "plumbing")).toMatchObject({ usage: { openRequests: 0, activeJobs: 1 }, serviceUsage: { "leak-repair": { openRequests: 0, activeJobs: 1 } }, technicians: 1 });
    for (const [type, id, extra] of [["service", "leak-repair", {}], ["subcategory", "leaks", { categoryId: "plumbing" }], ["category", "plumbing", {}]] as const) {
      await expect(hide(type, id, extra)).rejects.toThrow(/Still used by 0 open requests and 1 job in progress/);
    }
    await hide("service", "leak-repair", { acknowledged: "yes" });
    expect((await listAuditFor(root, "leak-repair"))[0]).toMatchObject({
      action: "service_deactivated",
      reason: "No technicians offer it any more.",
      changes: expect.arrayContaining([{ field: "Still used by", from: null, to: "0 open requests and 1 job in progress" }]),
    });

    // The job carries on, with the name it was booked under.
    await decideQuotation(job.alice, { quotationId: job.quotationId, decision: "approve", reason: null });
    await runBookingStep(job.tom, job.bookingId, "start_work");
    await finishJob(job.alice, "tom", job.bookingId);
    expect(await read(`bookings/${job.bookingId}`)).toMatchObject({ status: "completed", summary: { serviceName: "Leak repair" } });
  });

  it("isn't held up by finished jobs", async () => {
    const job = await inspectedJob();
    await decideQuotation(job.alice, { quotationId: job.quotationId, decision: "approve", reason: null });
    await runBookingStep(job.tom, job.bookingId, "start_work");
    await finishJob(job.alice, "tom", job.bookingId);
    expect((await getAdminCategory(root, "plumbing"))?.usage).toEqual({ openRequests: 0, activeJobs: 0 });
    await hide("service", "leak-repair");
    expect((await read("services/leak-repair")).active).toBe(false);
  });
});

describe("category pictures", () => {
  it("are checked, copied and replaced", async () => {
    const upload = async (key: string, bytes: Buffer, contentType = "image/png") => {
      const storagePath = `evidenceDrafts/root/${key}/1-garden.png`;
      await uploadAs(storagePath, contentType, bytes);
      return setCategoryImageSchema.parse({ categoryId: "plumbing", submissionKey: key, attachments: [{ storagePath, name: "garden.png" }] });
    };
    await setCategoryImage(root, await upload("picture-key-0000000001", PNG));
    const saved = await read("serviceCategories/plumbing");
    expect(saved.imagePath).toMatch(/^catalogueImages\/plumbing\//);
    expect((await fetch(saved.imageURL)).status).toBe(200);

    await expect(setCategoryImage(root, await upload("picture-key-0000000002", Buffer.from("<script>alert(1)</script>")))).rejects.toThrow();
    expect((await read("serviceCategories/plumbing")).imagePath).toBe(saved.imagePath);

    await setCategoryImage(root, await upload("picture-key-0000000003", PNG));
    expect((await adminStorage().bucket().file(saved.imagePath).exists())[0]).toBe(false);
    await removeCategoryImage(root, "plumbing");
    expect(await read("serviceCategories/plumbing")).toMatchObject({ imageURL: null, imagePath: null });
    expect((await adminStorage().bucket().getFiles({ prefix: "catalogueImages/" }))[0]).toEqual([]);
  });
});
