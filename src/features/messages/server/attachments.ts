import "server-only";

import type { CurrentUser } from "@/features/auth/server/dal";
import type { ConversationDoc, MessageDoc, StoredFile } from "@/lib/firestore/models";

import { conversationRef, hasReport, messagesRef, participantOf } from "./access";

/**
 * One file of a message, for someone allowed to read that conversation: its
 * customer or technician, or an administrator when it has been reported.
 * Null for everyone else, exactly as if it didn't exist.
 */
export async function openMessageAttachment(
  viewer: Pick<CurrentUser, "uid" | "role">,
  conversationId: string,
  messageId: string,
  index: number,
): Promise<StoredFile | null> {
  const [conversation, message] = await Promise.all([
    conversationRef(conversationId).get(),
    messagesRef(conversationId).doc(messageId).get(),
  ]);
  const attachment = (message.data() as MessageDoc | undefined)?.attachments?.[index];
  if (!attachment) return null;
  const allowed =
    viewer.role === "admin"
      ? await hasReport(conversationId)
      : participantOf(conversation.data() as ConversationDoc | undefined, viewer.uid) !== null;
  return allowed ? attachment : null;
}
