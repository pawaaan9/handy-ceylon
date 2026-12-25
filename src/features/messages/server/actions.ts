"use server";

import { revalidatePath } from "next/cache";

import { requireActionUser } from "@/features/auth/server/dal";
import { runAction, type ActionResult } from "@/lib/action-result";

import {
  conversationOnlySchema,
  decideReportSchema,
  reportConversationSchema,
  sendMessageSchema,
  setBlockSchema,
} from "../schemas";
import { decideReport, reportConversation, setBlock } from "./moderation";
import { markConversationRead, sendMessage } from "./repository";

/** Every action takes the person from the session; the server checks they belong to the conversation. */
const participants = ["customer", "technician"] as const;

function refreshPages() {
  revalidatePath("/[lang]/customer", "layout");
  revalidatePath("/[lang]/technician", "layout");
}

export async function sendMessageAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser([...participants]);
    // No refresh here: the open conversation is live, and refreshes itself when it isn't.
    await sendMessage(user.uid, sendMessageSchema.parse(values));
    return undefined;
  });
}

export async function markConversationReadAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser([...participants]);
    await markConversationRead(user.uid, conversationOnlySchema.parse(values).conversationId);
    return undefined;
  });
}

export async function setBlockAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser([...participants]);
    await setBlock(user.uid, setBlockSchema.parse(values));
    refreshPages();
    return undefined;
  });
}

export async function reportConversationAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser([...participants]);
    await reportConversation(user.uid, reportConversationSchema.parse(values));
    refreshPages();
    return undefined;
  });
}

export async function decideReportAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireActionUser(["admin"]);
    await decideReport(admin, decideReportSchema.parse(values));
    revalidatePath("/[lang]/admin", "layout");
    return undefined;
  });
}
