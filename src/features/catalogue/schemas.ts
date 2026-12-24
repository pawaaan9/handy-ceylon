import { z } from "zod";

import { uploadsSchema } from "@/features/attachments/types";
import { submissionKeySchema } from "@/features/requests/schemas";

import { categoryIconNames } from "./icons";
import { catalogueSlugSchema } from "./types";

/** What administrators may change in the catalogue. Ids are fixed once created: requests and profiles refer to them. */
const name = z.string().trim().min(2, "Enter a name").max(60, "Keep the name under 60 characters");
const description = z.string().trim().min(10, "Describe it in at least 10 characters").max(300, "Keep it under 300 characters");
const sortOrder = z.coerce
  .number<string | number>({ error: "Enter a whole number" })
  .int("Enter a whole number")
  .min(0, "Use 0 or more")
  .max(9_999, "Use 9999 or less");

/** Text with one entry per line (or separated by `separator`) → unique, trimmed entries. */
const list = (separator: RegExp, maxItems: number, maxLength: number, what: string) =>
  z
    .string()
    .default("")
    .transform((v) => [...new Set(v.split(separator).map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean))])
    .pipe(z.array(z.string().max(maxLength, `Keep each ${what} under ${maxLength} characters`)).max(maxItems, `Add up to ${maxItems}`));

const categoryFields = {
  name,
  description,
  icon: z.enum(categoryIconNames as [string, ...string[]], { error: "Choose an icon" }),
  keywords: list(/[,\n]/, 30, 40, "word"),
  sortOrder,
};
export const createCategorySchema = z.object(categoryFields);
export const updateCategorySchema = z.object({ categoryId: catalogueSlugSchema, ...categoryFields });
export type CategoryFieldsInput = z.output<typeof createCategorySchema>;

export const MAX_REQUIREMENTS = 8;
const serviceFields = {
  name,
  description,
  requirements: list(/\n/, MAX_REQUIREMENTS, 120, "line"),
  subcategoryId: z.preprocess((v) => v || null, catalogueSlugSchema.nullable()),
  sortOrder,
};
export const createServiceSchema = z.object({ categoryId: catalogueSlugSchema, ...serviceFields });
export const updateServiceSchema = z.object({ serviceId: catalogueSlugSchema, ...serviceFields });
export type CreateServiceInput = z.output<typeof createServiceSchema>;
export type UpdateServiceInput = z.output<typeof updateServiceSchema>;

export const saveSubcategorySchema = z.object({
  categoryId: catalogueSlugSchema,
  /** Left out for a new one. */
  subcategoryId: catalogueSlugSchema.optional(),
  name,
  sortOrder,
});
export type SaveSubcategoryInput = z.output<typeof saveSubcategorySchema>;

export const setCatalogueActiveSchema = z
  .object({
    type: z.enum(["category", "subcategory", "service"]),
    id: catalogueSlugSchema,
    /** Needed for a subcategory, which is part of its category. */
    categoryId: catalogueSlugSchema.optional(),
    active: z.boolean(),
    reason: z.string().trim().max(500, "Keep the reason under 500 characters").default(""),
    /** The administrator has seen what still uses it. */
    acknowledged: z.literal("yes").optional(),
  })
  .refine((v) => v.active || v.reason.length >= 10, { message: "Explain why in at least 10 characters", path: ["reason"] })
  .refine((v) => v.type !== "subcategory" || v.categoryId, { message: "Choose a category", path: ["categoryId"] });
export type SetCatalogueActiveInput = z.output<typeof setCatalogueActiveSchema>;

export const setCategoryImageSchema = z.object({
  categoryId: catalogueSlugSchema,
  submissionKey: submissionKeySchema,
  attachments: uploadsSchema(1).refine((files) => files.length === 1, "Choose a picture"),
});
export type SetCategoryImageInput = z.output<typeof setCategoryImageSchema>;
export const removeCategoryImageSchema = z.object({ categoryId: catalogueSlugSchema });

/** "AC & Cooling" → "ac-cooling". Empty when the name has no Latin letters or digits. */
export const slugify = (text: string, max = 50): string =>
  text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, max)
    .replace(/^-+|-+$/g, "");
