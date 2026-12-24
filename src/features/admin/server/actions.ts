"use server";

import { requireActionUser } from "@/features/auth/server/dal";
import { runAction, type ActionResult } from "@/lib/action-result";

import { revealContactSchema } from "../schemas";
import { revealContact, type RevealedContact } from "./people";

/** Sends one person's contact details after recording who asked and why. */
export async function revealContactAction(values: unknown): Promise<ActionResult<RevealedContact>> {
  return runAction(async () => {
    const admin = await requireActionUser(["admin"]);
    return revealContact(admin, revealContactSchema.parse(values));
  });
}
