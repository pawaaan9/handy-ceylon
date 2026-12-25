"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireActionUser } from "@/features/auth/server/dal";
import { runAction, type ActionResult } from "@/lib/action-result";

import { retryDelivery, sendTestEmail } from "./deliveries";
import { markNotificationsRead } from "./notify";

const markReadSchema = z.object({
  ids: z.union([z.literal("all"), z.array(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)).min(1).max(100)]),
});

/** Only the signed-in user's own notifications; the uid comes from the session. */
export async function markNotificationsReadAction(values: unknown): Promise<ActionResult<{ updated: number }>> {
  return runAction(async () => {
    const user = await requireActionUser();
    const { ids } = markReadSchema.parse(values);
    const updated = await markNotificationsRead(user.uid, ids);
    revalidatePath("/", "layout");
    return { updated };
  });
}

export async function retryDeliveryAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireActionUser(["admin"]);
    const { id } = z.object({ id: z.string().regex(/^[A-Za-z0-9]{1,64}$/) }).parse(values);
    await retryDelivery(admin, id);
    revalidatePath("/[lang]/admin/delivery");
    return undefined;
  });
}

/** Succeeds only if the email server accepted the message. */
export async function sendTestEmailAction(): Promise<ActionResult> {
  return runAction(async () => {
    await sendTestEmail(await requireActionUser(["admin"]));
    return undefined;
  });
}
