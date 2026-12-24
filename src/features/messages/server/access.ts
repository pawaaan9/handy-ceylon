import "server-only";

import type {
  DocumentReference,
  DocumentSnapshot,
  Query,
  QuerySnapshot,
  Timestamp,
  Transaction,
} from "firebase-admin/firestore";

import { accountReadiness, isPastDeadline } from "@/features/bookings/eligibility";
import { refs } from "@/features/bookings/server/shared";
import { adminDb } from "@/lib/firebase/admin";
import { collections, subcollections } from "@/lib/firestore/collections";
import type { BookingDoc, ConversationDoc, MessageDoc, ServiceRequestDoc, TechnicianDoc } from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";

import { attachmentHref } from "../attachments";
import type { ThreadFacts } from "../posting";
import type { MessageView } from "../schemas";

/**
 * Who can see and write in a conversation. Only its customer and its
 * technician ever can; administrators go through moderation.ts, which needs a
 * report. "Not yours" and "doesn't exist" look the same.
 */
export const CONVERSATION_NOT_FOUND = "This conversation could not be found.";

export const conversationRef = (id: string) => refs.conversation(id);
export const messagesRef = (id: string) => conversationRef(id).collection(subcollections.messages);
export const blockRef = (blockerId: string, blockedId: string) =>
  adminDb().collection(collections.messageBlocks).doc(`${blockerId}_${blockedId}`);

export type Participant = { role: "customer" | "technician"; otherUid: string };

export function participantOf(conversation: ConversationDoc | undefined, uid: string): Participant | null {
  if (conversation?.customerId === uid) return { role: "customer", otherUid: conversation.technicianId };
  if (conversation?.technicianId === uid) return { role: "technician", otherUid: conversation.customerId };
  return null;
}

export function requireConversation(snap: DocumentSnapshot, uid: string): { conversation: ConversationDoc } & Participant {
  const conversation = snap.data() as ConversationDoc | undefined;
  const participant = participantOf(conversation, uid);
  if (!conversation || !participant) throw new UserFacingError(CONVERSATION_NOT_FOUND);
  return { conversation, ...participant };
}

/** Reads directly, or inside a transaction so a send can't race a block or cancellation. */
type Reader = { doc(ref: DocumentReference): Promise<DocumentSnapshot>; query(q: Query): Promise<QuerySnapshot> };
export const directReader: Reader = { doc: (ref) => ref.get(), query: (q) => q.get() };
export const transactionReader = (tx: Transaction): Reader => ({ doc: (ref) => tx.get(ref), query: (q) => tx.get(q) });

export async function readThreadFacts(
  read: Reader,
  conversation: ConversationDoc,
  { role, otherUid }: Participant,
  uid: string,
): Promise<ThreadFacts> {
  const [mine, theirs, technician, stage] = await Promise.all([
    read.doc(blockRef(uid, otherUid)),
    read.doc(blockRef(otherUid, uid)),
    read.doc(refs.technician(conversation.technicianId)),
    conversation.bookingId ? readBooking(read, conversation.bookingId) : readResponse(read, conversation),
  ]);
  const tech = technician.data() as TechnicianDoc | undefined;
  return {
    viewer: role,
    closedByAdmin: conversation.closedByAdmin === true,
    blockedByViewer: mine.exists,
    blockedByOther: theirs.exists,
    technicianActive: tech !== undefined && accountReadiness(tech).eligible,
    ...stage,
  };
}

async function readBooking(read: Reader, bookingId: string): Promise<Pick<ThreadFacts, "booking" | "liveResponse">> {
  const booking = (await read.doc(refs.booking(bookingId))).data() as BookingDoc | undefined;
  if (!booking) return { booking: null, liveResponse: false };
  const ended = booking.completedAt ?? booking.cancellation?.at ?? null;
  return { booking: { status: booking.status, endedAt: ended ? ended.toMillis() : null }, liveResponse: false };
}

async function readResponse(read: Reader, c: ConversationDoc): Promise<Pick<ThreadFacts, "booking" | "liveResponse">> {
  const [requestSnap, offer, quotations] = await Promise.all([
    read.doc(refs.request(c.requestId)),
    read.doc(refs.offer(c.requestId, c.technicianId)),
    read.query(refs.quotations().where("requestId", "==", c.requestId).where("technicianId", "==", c.technicianId)),
  ]);
  const request = requestSnap.data() as ServiceRequestDoc | undefined;
  const open = request?.status === "open" && !isPastDeadline(request.expiresAt);
  const stands = offer.get("status") === "pending" || quotations.docs.some((d) => d.get("status") === "submitted");
  return { booking: null, liveResponse: open && stands };
}

// ── Reading ─────────────────────────────────────────────────────────────────

function toMessageView(
  id: string,
  m: MessageDoc,
  c: ConversationDoc,
  conversationId: string,
  viewerUid: string | null,
): MessageView {
  return {
    id,
    mine: m.senderId === viewerUid,
    sender: m.senderId === c.customerId ? "customer" : "technician",
    body: m.body,
    attachments: (m.attachments ?? []).map((a, i) => ({
      name: a.name,
      contentType: a.contentType,
      sizeBytes: a.sizeBytes,
      href: attachmentHref(conversationId, id, i),
    })),
    at: (m.createdAt as Timestamp | null)?.toDate().toISOString() ?? new Date().toISOString(),
  };
}

/** The last messages, oldest first. Callers check access. */
export async function readMessages(
  conversationId: string,
  c: ConversationDoc,
  viewerUid: string | null,
  limit = 100,
): Promise<MessageView[]> {
  const snap = await messagesRef(conversationId).orderBy("createdAt", "desc").limit(limit).get();
  return snap.docs.map((d) => toMessageView(d.id, d.data() as MessageDoc, c, conversationId, viewerUid)).reverse();
}

// ── Reports ─────────────────────────────────────────────────────────────────

export const reportsRef = () => adminDb().collection(collections.messageReports);

export const openReportsBy = (conversationId: string, reporterId: string) =>
  reportsRef()
    .where("conversationId", "==", conversationId)
    .where("reporterId", "==", reporterId)
    .where("status", "==", "open")
    .limit(1);

export const hasOpenReport = async (conversationId: string, reporterId: string) =>
  !(await openReportsBy(conversationId, reporterId).get()).empty;

/** Whether anyone ever reported this conversation: the condition for an administrator to open it. */
export const hasReport = async (conversationId: string) =>
  !(await reportsRef().where("conversationId", "==", conversationId).limit(1).get()).empty;
