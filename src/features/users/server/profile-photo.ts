import "server-only";

import { FieldValue, type Transaction } from "firebase-admin/firestore";
import { getDownloadURL } from "firebase-admin/storage";

import { inspectFile } from "@/features/attachments/server/store";
import { resubmittableStatuses, type TechnicianApplicationStatus } from "@/features/technicians/types";
import { adminAuth, adminDb, adminStorage } from "@/lib/firebase/admin";
import { collections, isOwnedPath, storagePaths } from "@/lib/firestore/collections";
import type { StoredFile } from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";

import { accountRef, resolveAccount } from "./account-store";

export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

const applicationRef = (uid: string) => adminDb().collection(collections.technicianApplications).doc(uid);

/** Best effort: once no account names it, a leftover file is only reachable by someone who kept its link. */
const deletePhoto = async (path: string | null | undefined) => {
  if (path) await adminStorage().bucket().file(path).delete().catch(() => {});
};

/** Changes the photo on the account, returning the path of the one before. */
async function replacePhoto(
  uid: string,
  photo: { photoURL: string; photoPath: string } | { photoURL: null; photoPath: null },
  check?: (applicationStatus: TechnicianApplicationStatus | undefined, role: string) => void,
): Promise<string | null> {
  const account = await resolveAccount(uid);
  if (!account) throw new UserFacingError("Finish setting up your account first.");
  const ref = accountRef(account.role, uid);

  const previousPath = await adminDb().runTransaction(async (tx: Transaction) => {
    const [current, application] = await tx.getAll(ref, applicationRef(uid));
    check?.(application.get("applicationStatus"), account.role);
    tx.update(ref, { ...photo, updatedAt: FieldValue.serverTimestamp() });
    // The old file is about to go, so whoever reviews their application needs the new one.
    if (application.exists && photo.photoURL) tx.update(application.ref, { photoURL: photo.photoURL });
    return (current.get("photoPath") as string | null | undefined) ?? null;
  });
  await adminAuth().updateUser(uid, { photoURL: photo.photoURL });
  return previousPath;
}

/**
 * The browser uploads to avatars/{uid}/* (Storage Rules restrict this to
 * the owner, images, <5 MB). The server then re-checks the object itself and
 * derives the URL — a client-supplied URL is never stored.
 */
export async function setProfilePhoto(uid: string, storagePath: string): Promise<string> {
  if (!isOwnedPath(storagePath, storagePaths.avatarPrefix(uid))) {
    throw new UserFacingError("That photo can't be used. Please upload it again.");
  }

  const file = adminStorage().bucket().file(storagePath);
  const [exists] = await file.exists();
  if (!exists) throw new UserFacingError("Upload not found. Please try again.");

  // What the file is, not what the browser called it: this photo is public.
  const photo = await inspectFile(storagePath, "photo");
  if (!photo || !(AVATAR_TYPES as readonly string[]).includes(photo.contentType) || photo.sizeBytes > MAX_AVATAR_BYTES) {
    await deletePhoto(storagePath);
    throw new UserFacingError("Use a JPG, PNG or WebP image under 5 MB.");
  }

  const photoURL = await getDownloadURL(file);
  const previousPath = await replacePhoto(uid, { photoURL, photoPath: storagePath });
  if (previousPath !== storagePath) await deletePhoto(previousPath);
  return photoURL;
}

/**
 * Takes the photo off the account and deletes the file. Technicians must have
 * one to be approved, and customers rely on it at the door, so from the moment
 * they apply it can only be changed.
 */
export async function removeProfilePhoto(uid: string): Promise<void> {
  const previousPath = await replacePhoto(uid, { photoURL: null, photoPath: null }, (applicationStatus, role) => {
    if (role === "technician" || applicationStatus === "approved") {
      throw new UserFacingError("Customers need to recognise who is coming, so your photo can be changed but not removed.");
    }
    if (applicationStatus && !resubmittableStatuses.includes(applicationStatus)) {
      throw new UserFacingError("Your technician application is being checked, so your photo can be changed but not removed.");
    }
  });
  await deletePhoto(previousPath);
}

/** Someone's own photo, for them to crop again. Browsers can show a file from Storage but not edit it. */
export async function ownProfilePhoto(uid: string): Promise<StoredFile | null> {
  const path = (await resolveAccount(uid))?.data.photoPath;
  return path ? inspectFile(path, "photo") : null;
}
