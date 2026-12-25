import "server-only";

import type { Timestamp } from "firebase-admin/firestore";

import { refs } from "@/features/bookings/server/shared";
import { notificationItems } from "@/features/notifications/server/notify";
import { adminDb } from "@/lib/firebase/admin";
import { collections } from "@/lib/firestore/collections";
import type { ConversationDoc, NotificationDoc } from "@/lib/firestore/models";

/** Who a conversation is with and what it's about, for the apps' list of messages. */
export type ConversationSummary = {
  id: string;
  requestId: string;
  bookingId: string | null;
  title: string;
  /** The technician. A technician doesn't see the customer's name here: null. */
  other: { name: string; photoURL: string | null } | null;
  preview: string;
  at: string;
  unread: boolean;
};

const SHOWN = 50;
/** Without the index there is no order to ask for, so this many are read and sorted here. */
const UNSORTED = 300;
const NO_INDEX = 9;

const conversations = () => adminDb().collection(collections.conversations);

export async function describeConversation(uid: string, id: string, c: ConversationDoc): Promise<Pick<ConversationSummary, "title" | "other" | "requestId" | "bookingId">> {
  const [request, technician] = await adminDb().getAll(refs.request(c.requestId), refs.technician(c.technicianId));
  return {
    requestId: c.requestId,
    bookingId: c.bookingId,
    title: (request.get("title") as string | undefined) ?? "",
    other: uid === c.customerId ? { name: (technician.get("displayName") as string | undefined) ?? "", photoURL: technician.get("photoURL") ?? null } : null,
  };
}

/** The person's conversations that have messages, latest first. */
export async function listConversations(uid: string): Promise<ConversationSummary[]> {
  const own = conversations().where("participantIds", "array-contains", uid);
  const [found, unread] = await Promise.all([
    own
      .orderBy("lastMessageAt", "desc")
      .limit(SHOWN)
      .get()
      .catch((error) => {
        if ((error as { code?: unknown }).code === NO_INDEX) return own.limit(UNSORTED).get();
        throw error;
      }),
    notificationItems(uid).where("read", "==", false).limit(UNSORTED).get(),
  ]);
  const waiting = new Set(unread.docs.map((d) => d.data() as NotificationDoc).filter((n) => n.type === "message").map((n) => n.entityId));
  const millis = (c: ConversationDoc) => (c.lastMessageAt as Timestamp | null)?.toMillis() ?? 0;
  const latest = found.docs
    .map((d) => ({ id: d.id, c: d.data() as ConversationDoc }))
    .filter(({ c }) => c.lastMessageAt)
    .sort((a, b) => millis(b.c) - millis(a.c))
    .slice(0, SHOWN);
  return Promise.all(
    latest.map(async ({ id, c }) => ({
      id,
      ...(await describeConversation(uid, id, c)),
      preview: c.lastMessagePreview ?? "",
      at: new Date(millis(c)).toISOString(),
      unread: waiting.has(id),
    })),
  );
}
