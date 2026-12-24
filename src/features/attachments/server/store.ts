import "server-only";

import { Readable } from "node:stream";

import { adminStorage } from "@/lib/firebase/admin";
import { isOwnedPath } from "@/lib/firestore/collections";
import type { StoredFile } from "@/lib/firestore/models";
import { UserFacingError } from "@/lib/errors";

import { attachmentExtensions, attachmentProblem, isImageType, sniffAttachmentType, type UploadInput } from "../types";

type StorageFile = ReturnType<ReturnType<ReturnType<typeof adminStorage>["bucket"]>["file"]>;

type StoreParams = {
  uploads: UploadInput[];
  /** The sender's own draft folder; every upload must sit directly in it. */
  draftPrefix: string;
  /** Server-only folder the checked copies go to. */
  mediaPrefix: string;
  photosOnly?: boolean;
};

/** A name that's safe to show and to offer as a download name. */
const cleanName = (name: string) => name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069/\\]+/g, " ").trim().slice(0, 120);

/**
 * Copies one upload to where only the server can write, then reads the copy's
 * size and the type its first bytes really show. Checking the copy means the
 * sender can't swap the file afterwards. Null if the upload is gone.
 */
export async function copyAndInspect<T extends string>(
  from: string,
  to: string,
  sniff: (bytes: Uint8Array) => T | null,
): Promise<{ sizeBytes: number; contentType: T | null } | null> {
  const bucket = adminStorage().bucket();
  const draft = bucket.file(from);
  if (!(await draft.exists())[0]) return null;
  const copy = bucket.file(to);
  await draft.copy(copy);
  const [metadata] = await copy.getMetadata();
  const sizeBytes = Number(metadata.size ?? 0);
  const contentType = sizeBytes > 0 ? sniff(await firstBytes(copy)) : null;
  if (contentType && metadata.contentType !== contentType) await copy.setMetadata({ contentType });
  return { sizeBytes, contentType };
}

/** Copies and checks uploads from the sender's draft folder. The caller removes the copies if anything fails. */
async function storeUploads({ uploads, draftPrefix, mediaPrefix, photosOnly = false }: StoreParams): Promise<StoredFile[]> {
  const results = await Promise.allSettled(
    uploads.map(async (upload, index): Promise<StoredFile> => {
      const name = cleanName(upload.name) || "file";
      const storagePath = `${mediaPrefix}${index}`;
      const copy = isOwnedPath(upload.storagePath, draftPrefix) ? await copyAndInspect(upload.storagePath, storagePath, sniffAttachmentType) : null;
      if (!copy) throw new UserFacingError(`"${name}" is missing. Please attach it again.`, "attachments");
      const { sizeBytes, contentType } = copy;
      const problem = contentType
        ? attachmentProblem({ type: contentType, size: sizeBytes }, photosOnly)
        : `This isn't a JPG, PNG or WebP photo${photosOnly ? "" : ", or a PDF"}.`;
      if (problem || !contentType) throw new UserFacingError(`"${name}": ${problem}`, "attachments");
      return { storagePath, name, contentType, sizeBytes };
    }),
  );
  return allOrFirstError(results);
}

/** For copies made in parallel: waits for all of them before reporting a problem, so none appears after the caller has tidied up. */
export const allOrFirstError = <T>(results: PromiseSettledResult<T>[]): T[] =>
  results.map((r) => {
    if (r.status === "rejected") throw r.reason;
    return r.value;
  });

async function firstBytes(file: StorageFile): Promise<Uint8Array> {
  const [bytes] = await file.download({ start: 0, end: 15 });
  return bytes;
}

/** A file already in storage, described by what its first bytes show. Null if it's gone or isn't an approved type. */
export async function inspectFile(storagePath: string, name: string): Promise<StoredFile | null> {
  const file = adminStorage().bucket().file(storagePath);
  if (!(await file.exists())[0]) return null;
  const [metadata] = await file.getMetadata();
  const sizeBytes = Number(metadata.size ?? 0);
  const contentType = sizeBytes > 0 ? sniffAttachmentType(await firstBytes(file)) : null;
  return contentType ? { storagePath, name: cleanName(name) || "file", contentType, sizeBytes } : null;
}

/** Best effort: a leftover file is never reachable without a record that names it. */
export const deleteFolder = (prefix: string) =>
  adminStorage()
    .bucket()
    .deleteFiles({ prefix })
    .catch((error) => console.error("[attachments] could not clear", prefix, error));

/**
 * Stores the uploads, then saves the record that names them. If saving fails
 * the copies are removed — unless a parallel copy of the same submission has
 * already saved the record, which then keeps them.
 */
export async function saveWithUploads(
  params: StoreParams & { isSaved: () => Promise<boolean>; save: (files: StoredFile[]) => Promise<void> },
): Promise<void> {
  const hasFiles = params.uploads.length > 0;
  try {
    await params.save(hasFiles ? await storeUploads(params) : []);
  } catch (error) {
    if (await params.isSaved()) return;
    if (hasFiles) await deleteFolder(params.mediaPrefix);
    throw error;
  }
  if (hasFiles) await deleteFolder(params.draftPrefix);
}

// ── Serving ─────────────────────────────────────────────────────────────────

/** `photo.png` keeps its name; a PDF called `photo.png` is offered as `photo.png.pdf`. */
function downloadName(a: Pick<StoredFile, "name" | "contentType">): string {
  const extension = attachmentExtensions[a.contentType];
  const matches = a.name.toLowerCase().endsWith(`.${extension}`) || (extension === "jpg" && /\.jpeg$/i.test(a.name));
  return matches ? a.name : `${a.name}.${extension}`;
}

const NO_STORE = { "Cache-Control": "no-store" };
export const loginToSeeFile = () => new Response("Log in to see this file", { status: 401, headers: NO_STORE });

/**
 * Sends a stored file, or the same 404 whether it is missing or not theirs.
 * Check access before calling. `keep: false` stops the browser keeping a
 * copy, for files where every opening is recorded.
 */
export function fileResponse(stored: StoredFile | null, { keep = true }: { keep?: boolean } = {}): Response {
  if (!stored) return new Response("Not found", { status: 404, headers: NO_STORE });
  const name = downloadName(stored);
  const fallback = name.replace(/[^\w. -]/g, "_");
  const stream = adminStorage().bucket().file(stored.storagePath).createReadStream();
  return new Response(Readable.toWeb(stream) as ReadableStream, {
    headers: {
      "Content-Type": stored.contentType,
      "Content-Length": String(stored.sizeBytes),
      "Content-Disposition": `${isImageType(stored.contentType) ? "inline" : "attachment"}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      // Never let the browser treat an upload as a page.
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": keep ? "private, max-age=300" : "no-store",
    },
  });
}
