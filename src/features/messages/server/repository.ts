import "server-only";

import { createHash } from "node:crypto";

import { FieldValue } from "firebase-admin/firestore";

import { customerLinks, refs, technicianLinks } from "@/features/bookings/server/shared";
import { markTopicRead, notifyTopic, topicNotificationRef } from "@/features/notifications/server/notify";
import { adminDb } from "@/lib/firebase/admin";
import { storagePaths } from "@/lib/firestore/collections";
import type { ConversationDoc, MessageAttachment, MessageDoc, NotificationDoc } from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";
import { countAgainstLimit, rateLimitRef } from "@/lib/rate-limit";

import { decidePosting } from "../posting";
import type { ConversationView, SendMessageInput } from "../schemas";
import { messageLimits } from "../types";
import {
  conversationRef,
  directReader,
  hasOpenReport,
  messagesRef,
  participantOf,
  readMessages,
  readThreadFacts,
  requireConversation,
  transactionReader,
} from "./access";
import { deleteFolder, storeMessageAttachments } from "./attachments";

/**
 * Customer ↔ technician conversations: one per request and responding
 * technician, carried on into the booking. The server writes every message,
 * so blocks, limits and file checks can't be bypassed; the browser can only
 * read (and watch) conversations it belongs to.
 */
const topicOf = (conversationId: string) => `messages:${conversationId}`;

/** A conversation as one of its two people sees it; null for anyone else (or before it exists). */
export async function getConversation(viewerUid: string, conversationId: string): Promise<ConversationView | null> {
  const conversation = (await conversationRef(conversationId).get()).data() as ConversationDoc | undefined;
  const participant = participantOf(conversation, viewerUid);
  if (!conversation || !participant) return null;
  const [messages, facts, topic, reported] = await Promise.all([
    readMessages(conversationId, conversation, viewerUid),
    readThreadFacts(directReader, conversation, participant, viewerUid),
    topicNotificationRef(viewerUid, topicOf(conversationId)).get(),
    hasOpenReport(conversationId, viewerUid),
  ]);
  return {
    id: conversationId,
    viewerUid,
    viewerRole: participant.role,
    messages,
    posting: decidePosting(facts),
    blockedByMe: facts.blockedByViewer,
    unread: topic.exists && topic.get("read") === false,
    reported,
  };
}

/** The viewer has seen the conversation: clears its notification. */
export async function markConversationRead(uid: string, conversationId: string): Promise<boolean> {
  return markTopicRead(uid, topicOf(conversationId));
}

/** Same sender, conversation and key → same message, so a retried send posts once. */
const messageIdFor = (input: Pick<SendMessageInput, "conversationId" | "clientKey">, senderUid: string) =>
  createHash("sha256").update(`${input.conversationId}:${senderUid}:${input.clientKey}`).digest("base64url").slice(0, 24);

const previewOf = (body: string, attachments: MessageAttachment[]) =>
  body ? body.slice(0, 120) : attachments.length > 1 ? `Sent ${attachments.length} files` : "Sent a file";

export async function sendMessage(senderUid: string, input: SendMessageInput): Promise<void> {
  const id = messageIdFor(input, senderUid);
  const messageRef = messagesRef(input.conversationId).doc(id);

  // Check before touching any file. The transaction below decides for real.
  const { conversation, ...participant } = requireConversation(await conversationRef(input.conversationId).get(), senderUid);
  if ((await messageRef.get()).exists) return;
  const before = decidePosting(await readThreadFacts(directReader, conversation, participant, senderUid));
  if (!before.canPost) throw new UserFacingError(before.reason);

  let attachments: MessageAttachment[] = [];
  try {
    if (input.attachments.length > 0) attachments = await storeMessageAttachments(senderUid, id, input);
    await postMessage(senderUid, id, input, attachments);
  } catch (error) {
    // A parallel copy of the same send may have finished (and tidied up) first.
    if ((await messageRef.get()).exists) return;
    if (input.attachments.length > 0) await deleteFolder(storagePaths.messageMediaPrefix(input.conversationId, id));
    throw error;
  }
  if (input.attachments.length > 0) await deleteFolder(storagePaths.messageDraftPrefix(senderUid, input.clientKey));
}

async function postMessage(senderUid: string, id: string, input: SendMessageInput, attachments: MessageAttachment[]): Promise<void> {
  const messageRef = messagesRef(input.conversationId).doc(id);
  await adminDb().runTransaction(async (tx) => {
    const [conversationSnap, existing, usage] = await tx.getAll(
      conversationRef(input.conversationId),
      messageRef,
      rateLimitRef("messages", senderUid),
    );
    const { conversation, ...participant } = requireConversation(conversationSnap, senderUid);
    if (existing.exists) return;
    const { role, otherUid } = participant;
    const topic = topicOf(input.conversationId);
    const [facts, unreadSnap, technician] = await Promise.all([
      readThreadFacts(transactionReader(tx), conversation, participant, senderUid),
      tx.get(topicNotificationRef(otherUid, topic)),
      tx.get(refs.technician(conversation.technicianId)),
    ]);
    const posting = decidePosting(facts);
    if (!posting.canPost) throw new UserFacingError(posting.reason);

    countAgainstLimit(tx, usage, messageLimits.messages, "You're sending messages too quickly. Wait a little and try again.");
    const now = FieldValue.serverTimestamp();
    tx.create(messageRef, {
      senderId: senderUid,
      body: input.body,
      attachments,
      createdAt: now,
    } satisfies Record<keyof MessageDoc, unknown>);
    const preview = previewOf(input.body, attachments);
    tx.update(conversationSnap.ref, { lastMessagePreview: preview, lastMessageAt: now });

    // One notification per conversation, however many messages are waiting.
    const waiting = unreadSnap.data() as NotificationDoc | undefined;
    const count = waiting && !waiting.read ? (waiting.count ?? 1) + 1 : 1;
    // Technicians see the customer's name only on their own job pages.
    const sender = role === "customer" ? "the customer" : ((technician.get("displayName") as string | undefined) ?? "the technician");
    const page =
      role === "customer"
        ? conversation.bookingId
          ? technicianLinks.job(conversation.bookingId)
          : technicianLinks.request(conversation.requestId)
        : conversation.bookingId
          ? customerLinks.booking(conversation.bookingId)
          : customerLinks.request(conversation.requestId);
    notifyTopic(
      tx,
      otherUid,
      topic,
      {
        type: "message",
        title: count > 1 ? `${count} new messages from ${sender}` : `New message from ${sender}`,
        body: preview,
        link: `${page}#messages-${input.conversationId}`,
        entity: { type: "conversation", id: input.conversationId },
        requestId: conversation.requestId,
      },
      count,
    );
  });
}
