"use server";

import { revalidatePath } from "next/cache";

import { requireActionUser } from "@/features/auth/server/dal";
import { runAction, type ActionResult } from "@/lib/action-result";

import { adminCancelRequestSchema, cancelServiceRequestSchema, createServiceRequestSchema } from "../schemas";
import { cancelRequestAsAdmin, cancelServiceRequest, createServiceRequest } from "./repository";

/*
 * Customers act only on their own requests: the owner is always the session's
 * uid. Administrators can only close an open request, with a reason. Every field is re-validated here regardless of the browser.
 */

export async function createServiceRequestAction(values: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requireActionUser(["customer"]);
    const { id } = await createServiceRequest(user.uid, createServiceRequestSchema.parse(values));
    revalidatePath("/[lang]/customer", "layout");
    return { id };
  });
}

export async function cancelServiceRequestAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["customer"]);
    await cancelServiceRequest(user.uid, cancelServiceRequestSchema.parse(values));
    revalidatePath("/[lang]/customer", "layout");
    return undefined;
  });
}

export async function adminCancelRequestAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireActionUser(["admin"]);
    await cancelRequestAsAdmin(admin, adminCancelRequestSchema.parse(values));
    for (const area of ["/customer", "/technician", "/admin"]) revalidatePath(`/[lang]${area}`, "layout");
    return undefined;
  });
}
