"use server";

import { revalidatePath } from "next/cache";

import { requireActionUser } from "@/features/auth/server/dal";
import { runAction, type ActionResult } from "@/lib/action-result";

import {
  addTechnicianDocumentsSchema,
  documentOnlySchema,
  reinstateTechnicianSchema,
  reviewApplicationSchema,
  suspendTechnicianSchema,
  technicianAboutSchema,
  technicianApplicationSchema,
  technicianContactSchema,
  technicianCredentialsSchema,
  technicianScheduleSchema,
  technicianServicesSchema,
} from "../schemas";
import { reinstateTechnician, suspendTechnician } from "./account-control";
import { reviewApplication, submitApplication } from "./applications";
import { discardDocument } from "./documents";
import {
  addTechnicianDocuments,
  removeTechnicianDocument,
  updateTechnicianAbout,
  updateTechnicianContact,
  updateTechnicianCredentials,
  updateTechnicianSchedule,
  updateTechnicianServices,
} from "./workspace";

export async function submitTechnicianApplicationAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["customer"]);
    const input = technicianApplicationSchema.parse(values);
    await submitApplication(user, input);
    revalidatePath("/[lang]/technician", "layout");
    return undefined;
  });
}

export async function reviewTechnicianApplicationAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireActionUser(["admin"]);
    const input = reviewApplicationSchema.parse(values);
    await reviewApplication(admin, input);
    revalidatePath("/[lang]/admin", "layout");
    return undefined;
  });
}

// ── Technician: own profile and schedule ────────────────────────────────────
// The uid always comes from the session; schemas strip anything else
// (verification status, role, ratings), so none of it can be submitted.

function technicianAction(update: (uid: string) => Promise<void>): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["technician"]);
    await update(user.uid);
    revalidatePath("/[lang]/technician", "layout");
    return undefined;
  });
}

export async function updateTechnicianContactAction(values: unknown): Promise<ActionResult> {
  return technicianAction((uid) => updateTechnicianContact(uid, technicianContactSchema.parse(values)));
}

export async function updateTechnicianAboutAction(values: unknown): Promise<ActionResult> {
  return technicianAction((uid) => updateTechnicianAbout(uid, technicianAboutSchema.parse(values)));
}

export async function updateTechnicianServicesAction(values: unknown): Promise<ActionResult> {
  return technicianAction((uid) => updateTechnicianServices(uid, technicianServicesSchema.parse(values)));
}

export async function updateTechnicianCredentialsAction(values: unknown): Promise<ActionResult> {
  return technicianAction((uid) => updateTechnicianCredentials(uid, technicianCredentialsSchema.parse(values)));
}

export async function updateTechnicianScheduleAction(values: unknown): Promise<ActionResult> {
  return technicianAction((uid) => updateTechnicianSchedule(uid, technicianScheduleSchema.parse(values)));
}

export async function addTechnicianDocumentsAction(values: unknown): Promise<ActionResult> {
  return technicianAction((uid) => addTechnicianDocuments(uid, addTechnicianDocumentsSchema.parse(values).paths));
}

export async function removeTechnicianDocumentAction(values: unknown): Promise<ActionResult> {
  return technicianAction((uid) => removeTechnicianDocument(uid, documentOnlySchema.parse(values).path));
}

/** For applicants, who are still customers, and technicians: removes their own upload that nothing uses. */
export async function discardDocumentAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActionUser(["customer", "technician"]);
    await discardDocument(user.uid, documentOnlySchema.parse(values).path);
    return undefined;
  });
}

// ── Admin: technician account control ───────────────────────────────────────

export async function suspendTechnicianAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireActionUser(["admin"]);
    await suspendTechnician(admin, suspendTechnicianSchema.parse(values));
    revalidatePath("/[lang]/admin", "layout");
    return undefined;
  });
}

export async function reinstateTechnicianAction(values: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireActionUser(["admin"]);
    await reinstateTechnician(admin, reinstateTechnicianSchema.parse(values));
    revalidatePath("/[lang]/admin", "layout");
    return undefined;
  });
}
