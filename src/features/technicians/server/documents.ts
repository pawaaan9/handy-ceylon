import "server-only";

import { adminLinks } from "@/features/admin/links";
import { assertAdmin, type AdminActor } from "@/features/admin/server/actor";
import { recordAuditNow } from "@/features/admin/server/audit";
import { inspectFile } from "@/features/attachments/server/store";
import { adminDb, adminStorage } from "@/lib/firebase/admin";
import { collections, isOwnedPath, storagePaths } from "@/lib/firestore/collections";
import type { StoredFile, TechnicianApplicationDoc, TechnicianDoc } from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";

import { MAX_DOCUMENT_BYTES } from "../schemas";

/**
 * Certificates and identity documents. A technician or applicant uploads
 * each file once: Storage Rules let no browser replace or delete it, so what
 * an administrator reviewed is what stays on record.
 */
export const documentName = (path: string) => path.split("/").pop()?.replace(/^\d+-/, "") ?? path;

/** Every document an application or a profile names. */
async function listedDocuments(uid: string) {
  const db = adminDb();
  const [applicationSnap, technicianSnap] = await db.getAll(
    db.collection(collections.technicianApplications).doc(uid),
    db.collection(collections.technicians).doc(uid),
  );
  const application = applicationSnap.data() as TechnicianApplicationDoc | undefined;
  const technician = technicianSnap.data() as TechnicianDoc | undefined;
  return { application, technician, reviewed: application?.qualificationDocumentPaths ?? [], added: technician?.documentPaths ?? [] };
}

/** Each document must be the uploader's own file, within the size limit, and really be a PDF or photo. */
export async function verifyDocuments(uid: string, paths: string[]): Promise<string[]> {
  const unique = [...new Set(paths)];
  const prefix = storagePaths.technicianDocumentPrefix(uid);
  for (const path of unique) {
    if (!isOwnedPath(path, prefix)) {
      throw new UserFacingError("One of your documents can't be used. Please upload it again.");
    }
    const [exists] = await adminStorage().bucket().file(path).exists();
    if (!exists) throw new UserFacingError("A document upload is missing. Please upload it again.");
    const file = await inspectFile(path, documentName(path));
    if (!file || file.sizeBytes > MAX_DOCUMENT_BYTES) {
      throw new UserFacingError(`"${documentName(path)}" must be a PDF, JPG, PNG or WebP file under 10 MB.`);
    }
  }
  return unique;
}

/** Refuses a file that was reviewed with the application: the profile's list can be emptied, the reviewed one can't. */
export async function assertNotReviewed(uid: string, paths: string[]): Promise<void> {
  const { reviewed } = await listedDocuments(uid);
  if (paths.some((p) => reviewed.includes(p))) throw new UserFacingError("That document is already on record from your application.");
}

/** Deletes an upload its owner decided not to send. Anything on an application or profile stays. */
export async function discardDocument(uid: string, path: string): Promise<void> {
  if (!isOwnedPath(path, storagePaths.technicianDocumentPrefix(uid))) throw new UserFacingError("That document isn't yours to remove.");
  const { reviewed, added } = await listedDocuments(uid);
  if (reviewed.includes(path) || added.includes(path)) throw new UserFacingError("That document is on record and can't be removed here.");
  await adminStorage().bucket().file(path).delete({ ignoreNotFound: true });
}

/*
 * For administrators. Documents are opened one at a time through the app,
 * which checks the role again and records who opened which file before sending
 * it. No link to a file is ever handed out.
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
  const { application, technician, reviewed, added } = await listedDocuments(uid);
  const path = [...reviewed, ...added].find((p) => fileKey(p) === key);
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
