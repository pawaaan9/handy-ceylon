"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireActionUser } from "@/features/auth/server/dal";
import { runAction, type ActionResult } from "@/lib/action-result";

import { markNotificationsRead } from "./notify";

const markReadSchema = z.object({
  ids: z.union([z.literal("all"), z.array(z.string().regex(/^[A-Za-z0-9]{1,64}$/)).min(1).max(100)]),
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
