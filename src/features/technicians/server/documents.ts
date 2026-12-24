import "server-only";

import { adminLinks } from "@/features/admin/links";
import { assertAdmin, type AdminActor } from "@/features/admin/server/actor";
import { recordAuditNow } from "@/features/admin/server/audit";
import { inspectFile } from "@/features/attachments/server/store";
import { adminDb } from "@/lib/firebase/admin";
import { collections } from "@/lib/firestore/collections";
import type { StoredFile, TechnicianApplicationDoc, TechnicianDoc } from "@/lib/firestore/models";

import { documentName } from "./workspace";

/**
 * Certificates and identity documents, for administrators. They are opened
 * one at a time through the app, which checks the role again and records who
 * opened which file before sending it. No link to a file is ever handed out.
 */
export type DocumentView = { name: string; href: string; source: "application" | "profile" };

const fileKey = (path: string) => path.split("/").pop() ?? path;

export const documentViews = (uid: string, paths: string[], source: DocumentView["source"]): DocumentView[] =>
  paths.map((path) => ({
    name: documentName(path),
    source,
    href: `/api/admin/technicians/${encodeURIComponent(uid)}/documents/${encodeURIComponent(fileKey(path))}`,
  }));

/** The file, if it's listed on this person's application or profile; otherwise null. */
export async function openTechnicianDocument(actor: AdminActor, uid: string, key: string): Promise<StoredFile | null> {
  assertAdmin(actor);
  const db = adminDb();
  const [applicationSnap, technicianSnap] = await db.getAll(
    db.collection(collections.technicianApplications).doc(uid),
    db.collection(collections.technicians).doc(uid),
  );
  const application = applicationSnap.data() as TechnicianApplicationDoc | undefined;
  const technician = technicianSnap.data() as TechnicianDoc | undefined;
  const path = [...(application?.qualificationDocumentPaths ?? []), ...(technician?.documentPaths ?? [])].find((p) => fileKey(p) === key);
  if (!path) return null;
  const file = await inspectFile(path, documentName(path));
  if (!file) return null;
  await recordAuditNow(actor, {
    action: "document_viewed",
    target: {
      type: technician ? "technician" : "application",
      id: uid,
      label: technician?.displayName ?? application?.displayName ?? uid,
      link: technician ? adminLinks.technician(uid) : adminLinks.application(uid),
    },
    changes: [{ field: "Document", from: null, to: file.name }],
  });
  return file;
}
