import "server-only";

import { FieldValue } from "firebase-admin/firestore";

import { adminLinks } from "@/features/admin/links";
import { assertAdmin, type AdminActor } from "@/features/admin/server/actor";
import { recordAudit } from "@/features/admin/server/audit";
import { customerLinks, iso, technicianLinks } from "@/features/bookings/server/shared";
import { notify, notifyAdmins } from "@/features/notifications/server/notify";
import { adminDb } from "@/lib/firebase/admin";
import { collections } from "@/lib/firestore/collections";
import type {
  ConversationAccessDoc,
  ConversationDoc,
  MessageBlockDoc,
  MessageReportDoc,
} from "@/lib/firestore/models";
import { resolveCursor, scanPage } from "@/lib/firestore/paging";
import type { Page, PageRequest } from "@/lib/pagination";
import { UserFacingError } from "@/lib/errors";
import { countAgainstLimit, rateLimitRef } from "@/lib/rate-limit";

import type { DecideReportInput, MessageReportView, MessageView, ReportConversationInput } from "../schemas";
import { messageLimits, reportDecisionLabels, reportReasonLabels } from "../types";
import {
  blockRef,
  conversationRef,
  openReportsBy,
  readMessages,
  reportsRef,
  requireConversation,
} from "./access";

/**
 * Blocking, reporting, and the only way an administrator can read a
 * conversation: through a report about it, with every opening recorded.
 * Administrators can stop a conversation but never write in one.
 */
const REPORT_NOT_FOUND = "This report could not be found.";

// ── The two people in the conversation ──────────────────────────────────────

/** Stops (or allows again) messages both ways between two people, in every conversation they share. */
export async function setBlock(uid: string, input: { conversationId: string; blocked: boolean }): Promise<void> {
  const { otherUid } = requireConversation(await conversationRef(input.conversationId).get(), uid);
  const ref = blockRef(uid, otherUid);
  if (!input.blocked) {
    await ref.delete();
    return;
  }
  await ref.set({
    blockerId: uid,
    blockedId: otherUid,
    createdAt: FieldValue.serverTimestamp(),
  } satisfies Record<keyof MessageBlockDoc, unknown>);
}

/** Asks administrators to look at a conversation. One open report per person and conversation. */
export async function reportConversation(uid: string, input: ReportConversationInput): Promise<{ created: boolean }> {
  const ref = reportsRef().doc();
  const created = await adminDb().runTransaction(async (tx) => {
    const [conversationSnap, usage] = await tx.getAll(conversationRef(input.conversationId), rateLimitRef("reports", uid));
    const { conversation, role, otherUid } = requireConversation(conversationSnap, uid);
    if (!(await tx.get(openReportsBy(input.conversationId, uid))).empty) return false;
    countAgainstLimit(tx, usage, messageLimits.reports, "You've sent several reports today. We'll look at those first.");
    tx.create(ref, {
      conversationId: input.conversationId,
      requestId: conversation.requestId,
      bookingId: conversation.bookingId,
      reporterId: uid,
      reporterRole: role,
      reportedId: otherUid,
      reason: input.reason,
      details: input.details,
      status: "open",
      decision: null,
      decisionNote: null,
      decidedBy: null,
      decidedAt: null,
      createdAt: FieldValue.serverTimestamp(),
    } satisfies Record<keyof MessageReportDoc, unknown>);
    return true;
  });
  if (created) {
    await notifyAdmins(`message-report:${ref.id}`, {
      type: "admin_alert",
      title: "A conversation was reported",
      body: reportReasonLabels[input.reason],
      link: `/admin/reports/${ref.id}`,
      entity: { type: "message_report", id: ref.id },
    });
  }
  return { created };
}

// ── Administrators ──────────────────────────────────────────────────────────

function toReportView(id: string, r: MessageReportDoc): MessageReportView {
  return {
    id,
    conversationId: r.conversationId,
    requestId: r.requestId,
    bookingId: r.bookingId,
    reporterId: r.reporterId,
    reporterRole: r.reporterRole,
    reportedId: r.reportedId,
    reason: r.reason,
    details: r.details,
    status: r.status,
    decision: r.decision,
    decisionNote: r.decisionNote,
    decidedAt: iso(r.decidedAt),
    createdAt: iso(r.createdAt)!,
  };
}

export async function listReportsPage(actor: AdminActor, status: "open" | "resolved", page: PageRequest): Promise<Page<MessageReportView>> {
  assertAdmin(actor);
  return scanPage({
    query: reportsRef().where("status", "==", status).orderBy("createdAt", "desc"),
    after: await resolveCursor(reportsRef(), page.after),
    keep: (docs) => docs.map((d) => toReportView(d.id, d.data() as MessageReportDoc)),
  });
}

export async function countOpenReports(actor: AdminActor): Promise<number> {
  assertAdmin(actor);
  return (await reportsRef().where("status", "==", "open").count().get()).data().count;
}

export type ReportedConversation = {
  report: MessageReportView;
  messages: MessageView[];
  names: { customer: string; technician: string };
  customerId: string;
  technicianId: string;
  closed: boolean;
};

const auditTarget = (reportId: string, r: MessageReportDoc) => ({
  type: "message_report" as const,
  id: reportId,
  label: reportReasonLabels[r.reason],
  link: adminLinks.messageReport(reportId),
});

/** Opens a report with its conversation, and records who looked. */
export async function openReport(actor: AdminActor, reportId: string): Promise<ReportedConversation | null> {
  assertAdmin(actor);
  const report = (await reportsRef().doc(reportId).get()).data() as MessageReportDoc | undefined;
  if (!report) return null;
  const db = adminDb();
  const conversation = (await conversationRef(report.conversationId).get()).data() as ConversationDoc | undefined;
  if (!conversation) return null;
  // Recorded first: if this fails, the conversation isn't shown.
  const batch = db.batch();
  batch.create(db.collection(collections.conversationAccessLog).doc(), {
    adminId: actor.uid,
    conversationId: report.conversationId,
    reportId,
    at: FieldValue.serverTimestamp(),
  } satisfies Record<keyof ConversationAccessDoc, unknown>);
  recordAudit(batch, actor, { action: "conversation_viewed", target: auditTarget(reportId, report) });
  await batch.commit();
  const [messages, customer, technician] = await Promise.all([
    readMessages(report.conversationId, conversation, null, 200),
    db.collection(collections.customers).doc(conversation.customerId).get(),
    db.collection(collections.technicians).doc(conversation.technicianId).get(),
  ]);
  return {
    report: toReportView(reportId, report),
    messages,
    names: {
      customer: (customer.get("displayName") as string | undefined) ?? "Customer",
      technician: (technician.get("displayName") as string | undefined) ?? "Technician",
    },
    customerId: conversation.customerId,
    technicianId: conversation.technicianId,
    closed: conversation.closedByAdmin === true,
  };
}

/** Closes a report, or changes an earlier decision. The conversation follows the latest decision. */
export async function decideReport(actor: AdminActor, input: DecideReportInput): Promise<void> {
  assertAdmin(actor);
  await adminDb().runTransaction(async (tx) => {
    const snap = await tx.get(reportsRef().doc(input.reportId));
    const report = snap.data() as MessageReportDoc | undefined;
    if (!report) throw new UserFacingError(REPORT_NOT_FOUND);
    if (report.status === "resolved" && report.decision === input.decision && report.decisionNote === input.note) return;
    tx.update(snap.ref, {
      status: "resolved",
      decision: input.decision,
      decisionNote: input.note,
      decidedBy: actor.uid,
      decidedAt: FieldValue.serverTimestamp(),
    });
    const closed = input.decision === "close_conversation";
    tx.update(conversationRef(report.conversationId), { closedByAdmin: closed });
    recordAudit(tx, actor, {
      action: "report_decided",
      target: auditTarget(snap.id, report),
      reason: input.note,
      changes: [
        {
          field: "Decision",
          from: report.decision ? reportDecisionLabels[report.decision] : null,
          to: reportDecisionLabels[input.decision],
        },
      ],
    });
    if (report.decision === input.decision) return; // only the note changed
    const links = report.reporterRole === "customer" ? customerLinks : null;
    notify(tx, report.reporterId, {
      type: "account",
      title: "We've reviewed your report",
      body: closed
        ? "Messages in that conversation are now stopped."
        : "We didn't stop the conversation. You can still block messages from this person yourself.",
      link: report.bookingId
        ? (links?.booking(report.bookingId) ?? technicianLinks.job(report.bookingId))
        : (links?.request(report.requestId) ?? technicianLinks.request(report.requestId)),
      entity: { type: "message_report", id: snap.id },
      requestId: report.requestId,
    });
  });
}
