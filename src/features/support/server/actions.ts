"use server";

import { revalidatePath } from "next/cache";

import { requireActionUser } from "@/features/auth/server/dal";
import { runAction, type ActionResult } from "@/lib/action-result";

import { adminReplySchema, caseOnlySchema, internalNoteSchema, openCaseSchema, reopenCaseSchema, replySchema, resolveCaseSchema } from "../schemas";
import { addNote, reopenCase, replyAsAdmin, resolveCase, takeCase } from "./admin";
import { openCase, replyToCase, withdrawCase } from "./repository";

/* The acting person and their role come from the session; the repositories check they belong to the case. */

function refresh() {
  revalidatePath("/[lang]/customer", "layout");
  revalidatePath("/[lang]/technician", "layout");
  revalidatePath("/[lang]/admin", "layout");
}

export async function openCaseAction(values: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requireActionUser(["customer"]);
    const { id } = await openCase(user.uid, openCaseSchema.parse(values));
    refresh();
    return { id };
  });
}

export async function replyToCaseAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["customer", "technician"]);
    await replyToCase({ uid: user.uid, role: user.role as "customer" | "technician" }, replySchema.parse(values));
    refresh();
    return undefined;
  });
}

export async function withdrawCaseAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["customer"]);
    await withdrawCase(user.uid, caseOnlySchema.parse(values).caseId);
    refresh();
    return undefined;
  });
}

export async function takeCaseAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["admin"]);
    await takeCase(user, caseOnlySchema.parse(values).caseId);
    refresh();
    return undefined;
  });
}

export async function replyAsAdminAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["admin"]);
    await replyAsAdmin(user, adminReplySchema.parse(values));
    refresh();
    return undefined;
  });
}

export async function addNoteAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["admin"]);
    await addNote(user, internalNoteSchema.parse(values));
    refresh();
    return undefined;
  });
}

export async function resolveCaseAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["admin"]);
    await resolveCase(user, resolveCaseSchema.parse(values));
    refresh();
    return undefined;
  });
}

export async function reopenCaseAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["admin"]);
    await reopenCase(user, reopenCaseSchema.parse(values));
    refresh();
    return undefined;
  });
}
