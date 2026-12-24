import "server-only";

import { FieldValue, type Transaction } from "firebase-admin/firestore";

import { adminLinks } from "@/features/admin/links";
import type { AdminActor } from "@/features/admin/server/actor";
import { recordAudit } from "@/features/admin/server/audit";
import { notify } from "@/features/notifications/server/notify";
import { adminDb } from "@/lib/firebase/admin";
import { collections } from "@/lib/firestore/collections";
import type { TechnicianDoc } from "@/lib/firestore/models";
import { AuthError, UserFacingError } from "@/lib/errors";

import type { ReinstateTechnicianInput, SuspendTechnicianInput } from "../schemas";
import { verificationStatusLabels, type VerificationStatus } from "../types";

/**
 * Administrator control over an approved technician. Suspension pauses the
 * account for jobs — every technician operation re-reads verificationStatus
 * on the server — without deleting the profile or its history. The role and
 * customer record are untouched; only an admin can reactivate. The profile
 * holds the current suspension only, so each change is also kept, with its
 * reason, in the audit log.
 */
async function changeStatus(
  actor: AdminActor,
  technicianUid: string,
  to: VerificationStatus,
  reason: string,
  write: (tx: Transaction, tech: TechnicianDoc) => Record<string, unknown>,
): Promise<void> {
  if (actor.role !== "admin") throw new AuthError("Only administrators can change a technician's status.", 403);
  if (actor.uid === technicianUid) throw new AuthError("You can't change your own technician status.", 403);
  await adminDb().runTransaction(async (tx) => {
    const ref = adminDb().collection(collections.technicians).doc(technicianUid);
    const tech = (await tx.get(ref)).data() as TechnicianDoc | undefined;
    if (!tech) throw new UserFacingError("Technician not found.");
    if (tech.verificationStatus === to) return; // a retry
    tx.update(ref, { verificationStatus: to, ...write(tx, tech), updatedAt: FieldValue.serverTimestamp() });
    recordAudit(tx, actor, {
      action: to === "suspended" ? "technician_suspended" : "technician_reactivated",
      target: { type: "technician", id: technicianUid, label: tech.displayName, link: adminLinks.technician(technicianUid) },
      reason,
      changes: [
        { field: "Status", from: verificationStatusLabels[tech.verificationStatus] ?? tech.verificationStatus, to: verificationStatusLabels[to] },
        ...(to === "approved" && tech.suspension ? [{ field: "Was suspended because", from: tech.suspension.reason, to: null }] : []),
      ],
    });
  });
}

export async function suspendTechnician(actor: AdminActor, { technicianUid, reason }: SuspendTechnicianInput): Promise<void> {
  await changeStatus(actor, technicianUid, "suspended", reason, (tx) => {
    notify(tx, technicianUid, {
      type: "account",
      title: "Your technician account is suspended",
      body: reason,
      link: "/technician/settings",
      entity: { type: "technician", id: technicianUid },
    });
    return { availability: "offline", suspension: { reason, at: FieldValue.serverTimestamp(), by: actor.uid } };
  });
}

/** The reason is for the audit log; the technician is only told they can work again. */
export async function reinstateTechnician(actor: AdminActor, { technicianUid, reason }: ReinstateTechnicianInput): Promise<void> {
  await changeStatus(actor, technicianUid, "approved", reason, (tx) => {
    notify(tx, technicianUid, {
      type: "account",
      title: "Your technician account is active again",
      body: "You can go online and respond to requests.",
      link: "/technician/dashboard",
      entity: { type: "technician", id: technicianUid },
    });
    return { suspension: null };
  });
}
