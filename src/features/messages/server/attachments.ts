import "server-only";

import type { CurrentUser } from "@/features/auth/server/dal";
import { isOwnedPath } from "@/features/users/server/profile-photo";
import { adminStorage } from "@/lib/firebase/admin";
import { storagePaths } from "@/lib/firestore/collections";
import type { ConversationDoc, MessageAttachment, MessageDoc } from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";

import type { SendMessageInput } from "../schemas";
import { attachmentExtensions, attachmentProblem, sniffAttachmentType } from "../types";
import { conversationRef, hasReport, messagesRef, participantOf } from "./access";

type StorageFile = ReturnType<ReturnType<ReturnType<typeof adminStorage>["bucket"]>["file"]>;

const NOT_APPROVED = "This isn't a JPG, PNG or WebP photo, or a PDF.";

/** A name that's safe to show and to offer as a download name. */
const cleanName = (name: string) => name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069/\\]+/g, " ").trim().slice(0, 120);

/**
 * Copies a message's uploads from the sender's draft folder to a folder only
 * the server can write, then checks the copies: size, and the type their
 * first bytes really show. Checking the copy means the sender can't swap the
 * file afterwards. The caller removes the copies if anything fails.
 */
export async function storeMessageAttachments(
  senderUid: string,
  messageId: string,
  input: Pick<SendMessageInput, "conversationId" | "clientKey" | "attachments">,
): Promise<MessageAttachment[]> {
  const bucket = adminStorage().bucket();
  const draftPrefix = storagePaths.messageDraftPrefix(senderUid, input.clientKey);
  const mediaPrefix = storagePaths.messageMediaPrefix(input.conversationId, messageId);
  const results = await Promise.allSettled(
    input.attachments.map(async (a, index): Promise<MessageAttachment> => {
      const name = cleanName(a.name) || "file";
      const draft = bucket.file(a.storagePath);
      if (!isOwnedPath(a.storagePath, draftPrefix) || !(await draft.exists())[0]) {
        throw new UserFacingError(`"${name}" is missing. Please attach it again.`, "attachments");
      }
      const copy = bucket.file(`${mediaPrefix}${index}`);
      await draft.copy(copy);
      const [metadata] = await copy.getMetadata();
      const sizeBytes = Number(metadata.size ?? 0);
      const contentType = sizeBytes > 0 ? sniffAttachmentType(await firstBytes(copy)) : null;
      const problem = contentType ? attachmentProblem({ type: contentType, size: sizeBytes }) : NOT_APPROVED;
      if (problem || !contentType) throw new UserFacingError(`"${name}": ${problem}`, "attachments");
      return { storagePath: copy.name, name, contentType, sizeBytes };
    }),
  );
  // Wait for every copy before reporting a problem, so none appears after the caller has tidied up.
  return results.map((r) => {
    if (r.status === "rejected") throw r.reason;
    return r.value;
  });
}

async function firstBytes(file: StorageFile): Promise<Uint8Array> {
  const [bytes] = await file.download({ start: 0, end: 15 });
  return bytes;
}

/** Best effort: a leftover file is never reachable without a message that names it. */
export const deleteFolder = (prefix: string) =>
  adminStorage()
    .bucket()
    .deleteFiles({ prefix })
    .catch((error) => console.error("[messages] could not clear", prefix, error));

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
): Promise<{ file: StorageFile; attachment: MessageAttachment } | null> {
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
  return allowed ? { file: adminStorage().bucket().file(attachment.storagePath), attachment } : null;
}

/** `photo.png` keeps its name; a PDF called `photo.png` is offered as `photo.png.pdf`. */
export function downloadName(a: Pick<MessageAttachment, "name" | "contentType">): string {
  const extension = attachmentExtensions[a.contentType];
  const matches = a.name.toLowerCase().endsWith(`.${extension}`) || (extension === "jpg" && /\.jpeg$/i.test(a.name));
  return matches ? a.name : `${a.name}.${extension}`;
}
