import "server-only";

import { FieldValue } from "firebase-admin/firestore";

import type { CurrentUser } from "@/features/auth/server/dal";
import { notify } from "@/features/notifications/server/notify";
import { adminDb } from "@/lib/firebase/admin";
import { collections } from "@/lib/firestore/collections";
import type { TechnicianDoc } from "@/lib/firestore/models";
import { AuthError, UserFacingError } from "@/lib/errors";

import type { SuspendTechnicianInput } from "../schemas";

/**
 * Administrator control over an approved technician. Suspension pauses the
 * account for jobs — every technician operation re-reads verificationStatus
 * on the server — without deleting the profile or its history. The role and
 * customer record are untouched; only an admin can reinstate.
 */
const technicianRef = (uid: string) => adminDb().collection(collections.technicians).doc(uid);

function assertAdmin(actor: CurrentUser, technicianUid: string) {
  if (actor.role !== "admin") throw new AuthError("Only administrators can change a technician's status.", 403);
  if (actor.uid === technicianUid) throw new AuthError("You can't change your own technician status.", 403);
}

export async function suspendTechnician(admin: CurrentUser, input: SuspendTechnicianInput): Promise<void> {
  assertAdmin(admin, input.technicianUid);
  await adminDb().runTransaction(async (tx) => {
    const snap = await tx.get(technicianRef(input.technicianUid));
    if (!snap.exists) throw new UserFacingError("Technician not found.");
    const tech = snap.data() as TechnicianDoc;
    if (tech.verificationStatus === "suspended") return;
    const now = FieldValue.serverTimestamp();
    tx.update(snap.ref, {
      verificationStatus: "suspended",
      availability: "offline",
      suspension: { reason: input.reason, at: now, by: admin.uid },
      updatedAt: now,
    });
    notify(tx, input.technicianUid, {
      type: "account",
      title: "Your technician account is suspended",
      body: input.reason,
      link: "/technician/settings",
      entity: { type: "technician", id: input.technicianUid },
    });
  });
}

export async function reinstateTechnician(admin: CurrentUser, technicianUid: string): Promise<void> {
  assertAdmin(admin, technicianUid);
  await adminDb().runTransaction(async (tx) => {
    const snap = await tx.get(technicianRef(technicianUid));
    if (!snap.exists) throw new UserFacingError("Technician not found.");
    const tech = snap.data() as TechnicianDoc;
    if (tech.verificationStatus === "approved") return;
    tx.update(snap.ref, {
      verificationStatus: "approved",
      suspension: null,
      updatedAt: FieldValue.serverTimestamp(),
    });
    notify(tx, technicianUid, {
      type: "account",
      title: "Your technician account is active again",
      body: "You can go online and respond to requests.",
      link: "/technician/dashboard",
      entity: { type: "technician", id: technicianUid },
    });
  });
}
