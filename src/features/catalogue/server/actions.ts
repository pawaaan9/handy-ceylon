"use server";

import { updateTag } from "next/cache";

import type { AdminActor } from "@/features/admin/server/actor";
import { requireActionUser } from "@/features/auth/server/dal";
import { runAction, type ActionResult } from "@/lib/action-result";

import {
  createCategorySchema,
  createServiceSchema,
  removeCategoryImageSchema,
  saveSubcategorySchema,
  setCatalogueActiveSchema,
  setCategoryImageSchema,
  updateCategorySchema,
  updateServiceSchema,
} from "../schemas";
import {
  createCategory,
  createService,
  removeCategoryImage,
  saveSubcategory,
  setCatalogueActive,
  setCategoryImage,
  updateCategory,
  updateService,
} from "./admin";
import { CATALOGUE_CACHE_TAG } from "./queries";

/** Every catalogue action is for administrators, and shows on the public pages straight away. */
function catalogueAction(change: (admin: AdminActor) => Promise<unknown>): Promise<ActionResult> {
  return runAction(async () => {
    await change(await requireActionUser(["admin"]));
    updateTag(CATALOGUE_CACHE_TAG);
    return undefined;
  });
}

/** Shows changes made outside the admin panel (e.g. by the seed script) immediately. */
export async function refreshCatalogueAction(): Promise<ActionResult> {
  return catalogueAction(async () => undefined);
}

export async function createCategoryAction(values: unknown): Promise<ActionResult> {
  return catalogueAction(async (admin) => createCategory(admin, createCategorySchema.parse(values)));
}

export async function updateCategoryAction(values: unknown): Promise<ActionResult> {
  return catalogueAction(async (admin) => updateCategory(admin, updateCategorySchema.parse(values)));
}

export async function saveSubcategoryAction(values: unknown): Promise<ActionResult> {
  return catalogueAction(async (admin) => saveSubcategory(admin, saveSubcategorySchema.parse(values)));
}

export async function createServiceAction(values: unknown): Promise<ActionResult> {
  return catalogueAction(async (admin) => createService(admin, createServiceSchema.parse(values)));
}

export async function updateServiceAction(values: unknown): Promise<ActionResult> {
  return catalogueAction(async (admin) => updateService(admin, updateServiceSchema.parse(values)));
}

export async function setCatalogueActiveAction(values: unknown): Promise<ActionResult> {
  return catalogueAction(async (admin) => setCatalogueActive(admin, setCatalogueActiveSchema.parse(values)));
}

export async function setCategoryImageAction(values: unknown): Promise<ActionResult> {
  return catalogueAction(async (admin) => setCategoryImage(admin, setCategoryImageSchema.parse(values)));
}

export async function removeCategoryImageAction(values: unknown): Promise<ActionResult> {
  return catalogueAction(async (admin) => removeCategoryImage(admin, removeCategoryImageSchema.parse(values).categoryId));
}
