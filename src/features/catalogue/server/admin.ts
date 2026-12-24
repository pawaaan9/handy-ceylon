import "server-only";

import { randomUUID } from "node:crypto";

import { FieldValue, type DocumentReference, type Query, type Transaction } from "firebase-admin/firestore";
import { getDownloadURL } from "firebase-admin/storage";

import { describeChanges, type AuditChange } from "@/features/admin/audit";
import { adminLinks } from "@/features/admin/links";
import { assertAdmin, type AdminActor } from "@/features/admin/server/actor";
import { recordAudit } from "@/features/admin/server/audit";
import { saveWithUploads } from "@/features/attachments/server/store";
import { bookingStatuses, finishedBookingStatuses } from "@/features/bookings/types";
import { adminDb, adminStorage } from "@/lib/firebase/admin";
import { collections, storagePaths } from "@/lib/firestore/collections";
import type { ServiceCategoryDoc, ServiceDoc } from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";
import { keyedId } from "@/lib/keyed-id";

import {
  slugify,
  type CategoryFieldsInput,
  type CreateServiceInput,
  type SaveSubcategoryInput,
  type SetCatalogueActiveInput,
  type SetCategoryImageInput,
  type UpdateServiceInput,
} from "../schemas";

/**
 * Catalogue changes by administrators. Nothing is ever deleted: a category or
 * service is hidden instead, so requests, jobs and profiles that name it keep
 * working (they also hold their own copy of the names). Hiding something that
 * open requests or running jobs use needs an explicit confirmation. New
 * entries start hidden. Every change is in the audit log.
 */
const db = () => adminDb();
const categoryRef = (id: string) => db().collection(collections.serviceCategories).doc(id);
const servicesRef = () => db().collection(collections.services);
const requestsRef = () => db().collection(collections.serviceRequests);

const NO_CATEGORY = "This category could not be found.";
const NO_SERVICE = "This service could not be found.";
const LATIN_NAME = "Use a name with English letters or digits: it becomes part of the page's address.";

const categoryTarget = (id: string, name: string) => ({ type: "category" as const, id, label: name, link: adminLinks.category(id) });
const serviceTarget = (id: string, s: Pick<ServiceDoc, "name" | "categoryId">) => ({
  type: "service" as const,
  id,
  label: s.name,
  link: adminLinks.category(s.categoryId),
});

const categoryLabels = { name: "Name", description: "Description", icon: "Icon", keywords: "Search words", sortOrder: "Display order" };
const serviceLabels = {
  name: "Name",
  description: "Description",
  requirements: "What customers should have ready",
  subcategoryId: "Subcategory",
  sortOrder: "Display order",
};

async function requireCategory(tx: Transaction, id: string): Promise<ServiceCategoryDoc> {
  const category = (await tx.get(categoryRef(id))).data() as ServiceCategoryDoc | undefined;
  if (!category) throw new UserFacingError(NO_CATEGORY);
  return category;
}

// ── Reads, hidden entries included ──────────────────────────────────────────

export type AdminService = {
  id: string;
  categoryId: string;
  subcategoryId: string | null;
  name: string;
  description: string;
  requirements: string[];
  active: boolean;
  sortOrder: number;
};
export type AdminCategory = {
  id: string;
  name: string;
  description: string;
  icon: string;
  imageURL: string | null;
  keywords: string[];
  active: boolean;
  sortOrder: number;
  subcategories: ServiceCategoryDoc["subcategories"];
  services: AdminService[];
};

const byOrder = (a: { sortOrder: number; name: string }, b: { sortOrder: number; name: string }) =>
  a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);

const toService = (id: string, s: ServiceDoc): AdminService => ({
  id,
  categoryId: s.categoryId,
  subcategoryId: s.subcategoryId ?? null,
  name: s.name,
  description: s.description,
  requirements: s.requirements ?? [],
  active: s.active,
  sortOrder: s.sortOrder ?? 0,
});

const toCategory = (id: string, c: ServiceCategoryDoc, services: AdminService[]): AdminCategory => ({
  id,
  name: c.name,
  description: c.description,
  icon: c.icon,
  imageURL: c.imageURL ?? null,
  keywords: c.keywords ?? [],
  active: c.active,
  sortOrder: c.sortOrder ?? 0,
  subcategories: [...(c.subcategories ?? [])].sort(byOrder),
  services: services.sort(byOrder),
});

export async function loadFullCatalogue(actor: AdminActor): Promise<AdminCategory[]> {
  assertAdmin(actor);
  const [categories, services] = await Promise.all([db().collection(collections.serviceCategories).get(), servicesRef().get()]);
  const all = services.docs.map((d) => toService(d.id, d.data() as ServiceDoc));
  return categories.docs
    .map((d) => toCategory(d.id, d.data() as ServiceCategoryDoc, all.filter((s) => s.categoryId === d.id)))
    .sort(byOrder);
}

/** Requests waiting for a technician, and jobs under way. Finished ones never stop a change. */
export type Usage = { openRequests: number; activeJobs: number };
export const inUse = (u: Usage) => u.openRequests + u.activeJobs > 0;
const USAGE_LIMIT = 5_000;
const activeBookingStatuses = bookingStatuses.filter((s) => !finishedBookingStatuses.includes(s));
const waiting = (requests: Query) => requests.where("status", "==", "open");
/** By the job's own status: a request stays "assigned" after its job is finished. */
const underWay = (requests: Query) => requests.where("bookingStatus", "in", activeBookingStatuses);

export type AdminCategoryDetail = AdminCategory & {
  usage: Usage;
  serviceUsage: Record<string, Usage>;
  /** Technicians who offer this category, hidden or not. */
  technicians: number;
};

export async function getAdminCategory(actor: AdminActor, id: string): Promise<AdminCategoryDetail | null> {
  assertAdmin(actor);
  const requests = requestsRef().where("categoryId", "==", id);
  const [categorySnap, services, open, running, technicians] = await Promise.all([
    categoryRef(id).get(),
    servicesRef().where("categoryId", "==", id).get(),
    waiting(requests).select("serviceId").limit(USAGE_LIMIT).get(),
    underWay(requests).select("serviceId").limit(USAGE_LIMIT).get(),
    db().collection(collections.technicians).where("categoryIds", "array-contains", id).count().get(),
  ]);
  const category = categorySnap.data() as ServiceCategoryDoc | undefined;
  if (!category) return null;
  const serviceUsage: Record<string, Usage> = {};
  for (const [key, docs] of [["openRequests", open.docs], ["activeJobs", running.docs]] as const) {
    for (const d of docs) (serviceUsage[d.get("serviceId") as string] ??= { openRequests: 0, activeJobs: 0 })[key]++;
  }
  return {
    ...toCategory(id, category, services.docs.map((d) => toService(d.id, d.data() as ServiceDoc))),
    usage: { openRequests: open.size, activeJobs: running.size },
    serviceUsage,
    technicians: technicians.data().count,
  };
}

// ── Categories ──────────────────────────────────────────────────────────────

export async function createCategory(actor: AdminActor, input: CategoryFieldsInput): Promise<{ id: string }> {
  assertAdmin(actor);
  const id = slugify(input.name);
  if (!id) throw new UserFacingError(LATIN_NAME, "name");
  await db().runTransaction(async (tx) => {
    if ((await tx.get(categoryRef(id))).exists) throw new UserFacingError("There's already a category with this name. It may be hidden.", "name");
    const now = FieldValue.serverTimestamp();
    tx.create(categoryRef(id), {
      slug: id,
      ...input,
      imageURL: null,
      imagePath: null,
      active: false,
      subcategories: [],
      editedBy: actor.uid,
      createdAt: now,
      updatedAt: now,
    } satisfies Record<keyof ServiceCategoryDoc, unknown>);
    recordAudit(tx, actor, { action: "category_created", target: categoryTarget(id, input.name), changes: describeChanges(categoryLabels, null, input) });
  });
  return { id };
}

export async function updateCategory(actor: AdminActor, { categoryId, ...input }: CategoryFieldsInput & { categoryId: string }): Promise<void> {
  assertAdmin(actor);
  await db().runTransaction(async (tx) => {
    const category = await requireCategory(tx, categoryId);
    const changes = describeChanges(categoryLabels, category, input);
    if (changes.length === 0) return;
    saveEntry(tx, actor, categoryRef(categoryId), input);
    recordAudit(tx, actor, { action: "category_updated", target: categoryTarget(categoryId, input.name), changes });
  });
}

const saveEntry = (tx: Transaction, actor: AdminActor, ref: DocumentReference, changes: Record<string, unknown>) =>
  tx.update(ref, { ...changes, editedBy: actor.uid, updatedAt: FieldValue.serverTimestamp() });

/** Adds a subcategory, or renames or moves one. */
export async function saveSubcategory(actor: AdminActor, input: SaveSubcategoryInput): Promise<void> {
  assertAdmin(actor);
  const { categoryId, subcategoryId, name, sortOrder } = input;
  await db().runTransaction(async (tx) => {
    const category = await requireCategory(tx, categoryId);
    const current = category.subcategories ?? [];
    const existing = subcategoryId ? current.find((s) => s.id === subcategoryId) : undefined;
    if (subcategoryId && !existing) throw new UserFacingError("This subcategory could not be found.");
    const id = existing?.id ?? slugify(name);
    if (!id) throw new UserFacingError(LATIN_NAME, "name");
    if (!existing && current.some((s) => s.id === id)) throw new UserFacingError("This category already has that subcategory. It may be hidden.", "name");
    const changes = describeChanges({ name: "Subcategory name", sortOrder: "Subcategory order" }, existing ?? null, { name, sortOrder });
    if (changes.length === 0) return;
    const next = existing ? current.map((s) => (s.id === id ? { ...s, name, sortOrder } : s)) : [...current, { id, name, sortOrder, active: true }];
    saveEntry(tx, actor, categoryRef(categoryId), { subcategories: next });
    recordAudit(tx, actor, { action: "category_updated", target: categoryTarget(categoryId, category.name), changes });
  });
}

// ── Services ────────────────────────────────────────────────────────────────

const subcategoryName = (category: ServiceCategoryDoc, id: string | null) =>
  id ? ((category.subcategories ?? []).find((s) => s.id === id)?.name ?? null) : null;

function requireSubcategory(category: ServiceCategoryDoc, id: string | null) {
  if (id && !subcategoryName(category, id)) throw new UserFacingError("Choose one of this category's subcategories.", "subcategoryId");
}

export async function createService(actor: AdminActor, input: CreateServiceInput): Promise<{ id: string }> {
  assertAdmin(actor);
  const slug = slugify(input.name);
  if (!slug) throw new UserFacingError(LATIN_NAME, "name");
  return db().runTransaction(async (tx) => {
    const category = await requireCategory(tx, input.categoryId);
    requireSubcategory(category, input.subcategoryId);
    const siblings = await tx.get(servicesRef().where("categoryId", "==", input.categoryId));
    if (siblings.docs.some((d) => slugify(d.get("name") as string) === slug)) {
      throw new UserFacingError("This category already has a service with that name. It may be hidden.", "name");
    }
    // Ids are shared by all categories, so a name used elsewhere gets the category added.
    const candidates = [slug, slugify(`${slug.slice(0, 30)}-${input.categoryId}`, 60)].map((id) => servicesRef().doc(id));
    const free = (await tx.getAll(...candidates)).find((s) => !s.exists)?.ref;
    if (!free) throw new UserFacingError("Another service already uses this name. Choose a more specific one.", "name");
    const now = FieldValue.serverTimestamp();
    tx.create(free, { ...input, active: false, editedBy: actor.uid, createdAt: now, updatedAt: now } satisfies Record<keyof ServiceDoc, unknown>);
    recordAudit(tx, actor, {
      action: "service_created",
      target: serviceTarget(free.id, input),
      changes: describeChanges(serviceLabels, null, { ...input, subcategoryId: subcategoryName(category, input.subcategoryId) }),
    });
    return { id: free.id };
  });
}

/** Edits a service. Its category is fixed, because technicians' profiles list services by category. */
export async function updateService(actor: AdminActor, { serviceId, ...input }: UpdateServiceInput): Promise<void> {
  assertAdmin(actor);
  await db().runTransaction(async (tx) => {
    const ref = servicesRef().doc(serviceId);
    const service = (await tx.get(ref)).data() as ServiceDoc | undefined;
    if (!service) throw new UserFacingError(NO_SERVICE);
    const category = await requireCategory(tx, service.categoryId);
    requireSubcategory(category, input.subcategoryId);
    const changes = describeChanges(
      serviceLabels,
      { ...service, subcategoryId: subcategoryName(category, service.subcategoryId ?? null) },
      { ...input, subcategoryId: subcategoryName(category, input.subcategoryId) },
    );
    if (changes.length === 0) return;
    saveEntry(tx, actor, ref, input);
    recordAudit(tx, actor, { action: "service_updated", target: serviceTarget(serviceId, { ...service, name: input.name }), changes });
  });
}

// ── Showing and hiding ──────────────────────────────────────────────────────

/** Counts what still uses some services or a whole category, inside the transaction that hides them. */
async function countUsage(tx: Transaction, scope: { categoryId: string } | { serviceIds: string[] }): Promise<Usage> {
  const queries: Query[] =
    "categoryId" in scope
      ? [requestsRef().where("categoryId", "==", scope.categoryId)]
      : scope.serviceIds.map((id) => requestsRef().where("serviceId", "==", id));
  const total = async (narrow: (q: Query) => Query) => {
    const counts = await Promise.all(queries.map((q) => tx.get(narrow(q).count())));
    return counts.reduce((n, c) => n + c.data().count, 0);
  };
  const [openRequests, activeJobs] = await Promise.all([total(waiting), total(underWay)]);
  return { openRequests, activeJobs };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const describeUsage = (u: Usage) => `${plural(u.openRequests, "open request", "open requests")} and ${plural(u.activeJobs, "job in progress", "jobs in progress")}`;

export async function setCatalogueActive(actor: AdminActor, input: SetCatalogueActiveInput): Promise<void> {
  assertAdmin(actor);
  const { type, id, active, reason } = input;
  await db().runTransaction(async (tx) => {
    // Everything is read before anything is written.
    let service: ServiceDoc | undefined;
    if (type === "service") {
      service = (await tx.get(servicesRef().doc(id))).data() as ServiceDoc | undefined;
      if (!service) throw new UserFacingError(NO_SERVICE);
    }
    const categoryId = service?.categoryId ?? (type === "subcategory" ? input.categoryId! : id);
    const category = await requireCategory(tx, categoryId);
    const subcategory = type === "subcategory" ? (category.subcategories ?? []).find((s) => s.id === id) : undefined;
    if (type === "subcategory" && !subcategory) throw new UserFacingError("This subcategory could not be found.");
    const current = service ? service.active : subcategory ? subcategory.active : category.active;
    if (current === active) return; // a retry

    const changes: AuditChange[] = [{ field: subcategory ? `Subcategory ${subcategory.name}` : "Shown to customers", from: current ? "Live" : "Hidden", to: active ? "Live" : "Hidden" }];
    if (!active) {
      const usage = await countUsage(
        tx,
        type === "category"
          ? { categoryId }
          : {
              serviceIds: service
                ? [id]
                : (await tx.get(servicesRef().where("categoryId", "==", categoryId).where("subcategoryId", "==", id))).docs.map((d) => d.id),
            },
      );
      if (inUse(usage)) {
        if (!input.acknowledged) {
          throw new UserFacingError(`Still used by ${describeUsage(usage)}. They carry on as normal. Tick the box to hide it anyway.`, "acknowledged");
        }
        changes.push({ field: "Still used by", from: null, to: describeUsage(usage) });
      }
    }

    if (service) saveEntry(tx, actor, servicesRef().doc(id), { active });
    else if (subcategory) saveEntry(tx, actor, categoryRef(categoryId), { subcategories: category.subcategories.map((s) => (s.id === id ? { ...s, active } : s)) });
    else saveEntry(tx, actor, categoryRef(categoryId), { active });
    recordAudit(tx, actor, {
      action: service ? (active ? "service_activated" : "service_deactivated") : subcategory ? "category_updated" : active ? "category_activated" : "category_deactivated",
      target: service ? serviceTarget(id, service) : categoryTarget(categoryId, category.name),
      reason,
      changes,
    });
  });
}

// ── Pictures ────────────────────────────────────────────────────────────────

const removeFile = (path: string | null | undefined) =>
  path
    ? adminStorage()
        .bucket()
        .file(path)
        .delete()
        .catch((error) => console.error("[catalogue] could not remove", path, error))
    : undefined;

/** Uses an uploaded photo for the category. The server checks the file and keeps its own public copy. */
export async function setCategoryImage(actor: AdminActor, input: SetCategoryImageInput): Promise<void> {
  assertAdmin(actor);
  const { categoryId, submissionKey } = input;
  const imageId = keyedId(`category-image:${categoryId}`, submissionKey);
  const prefix = storagePaths.catalogueImagePrefix(categoryId, imageId);
  let replaced: string | null | undefined;
  await saveWithUploads({
    uploads: input.attachments,
    draftPrefix: storagePaths.evidenceDraftPrefix(actor.uid, submissionKey),
    mediaPrefix: prefix,
    photosOnly: true,
    isSaved: async () => String((await categoryRef(categoryId).get()).get("imagePath") ?? "").startsWith(prefix),
    save: async ([image]) => {
      const file = adminStorage().bucket().file(image.storagePath);
      // Its own link, not the uploader's; the path never changes content, so browsers may keep it.
      await file.setMetadata({ contentType: image.contentType, cacheControl: "public, max-age=31536000, immutable", metadata: { firebaseStorageDownloadTokens: randomUUID() } });
      const imageURL = await getDownloadURL(file);
      await db().runTransaction(async (tx) => {
        const category = await requireCategory(tx, categoryId);
        replaced = category.imagePath;
        saveEntry(tx, actor, categoryRef(categoryId), { imageURL, imagePath: image.storagePath });
        recordAudit(tx, actor, {
          action: "category_updated",
          target: categoryTarget(categoryId, category.name),
          changes: [{ field: "Picture", from: category.imageURL ? "Earlier picture" : null, to: image.name }],
        });
      });
    },
  });
  await removeFile(replaced);
}

export async function removeCategoryImage(actor: AdminActor, categoryId: string): Promise<void> {
  assertAdmin(actor);
  const removed = await db().runTransaction(async (tx) => {
    const category = await requireCategory(tx, categoryId);
    if (!category.imageURL) return null;
    saveEntry(tx, actor, categoryRef(categoryId), { imageURL: null, imagePath: null });
    recordAudit(tx, actor, {
      action: "category_updated",
      target: categoryTarget(categoryId, category.name),
      changes: [{ field: "Picture", from: "Earlier picture", to: null }],
    });
    return category.imagePath;
  });
  await removeFile(removed);
}
