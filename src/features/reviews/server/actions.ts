"use server";

import { revalidatePath } from "next/cache";

import { requireActionUser } from "@/features/auth/server/dal";
import { runAction, type ActionResult } from "@/lib/action-result";

import { moderateReviewSchema, reportReviewSchema, writeReviewSchema } from "../types";
import { moderateReview, reportReview } from "./moderation";
import { editReview, submitReview } from "./repository";

/* Only a customer can write or change a review. Technicians can report one, and administrators can moderate it. */

function refresh() {
  revalidatePath("/[lang]/customer", "layout");
  revalidatePath("/[lang]/technician", "layout");
  revalidatePath("/[lang]/admin", "layout");
}

export async function submitReviewAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["customer"]);
    await submitReview(user.uid, writeReviewSchema.parse(values));
    refresh();
    return undefined;
  });
}

export async function editReviewAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["customer"]);
    await editReview(user.uid, writeReviewSchema.parse(values));
    refresh();
    return undefined;
  });
}

export async function reportReviewAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["customer", "technician"]);
    await reportReview({ uid: user.uid, role: user.role as "customer" | "technician" }, reportReviewSchema.parse(values));
    refresh();
    return undefined;
  });
}

export async function moderateReviewAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["admin"]);
    await moderateReview(user, moderateReviewSchema.parse(values));
    refresh();
    return undefined;
  });
}
