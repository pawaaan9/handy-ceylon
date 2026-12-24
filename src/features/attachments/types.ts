import { z } from "zod";

/**
 * Files people attach to messages, completion requests and support cases.
 * They are uploaded to the sender's own draft folder, copied by the server to
 * a folder no client can reach, and served only through the app.
 */

/** Approved file types. Anything that can run or hide a script (SVG, HTML, Office files) is left out. */
export const attachmentTypes = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export type AttachmentType = (typeof attachmentTypes)[number];
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export const isApprovedType = (type: string): type is AttachmentType => (attachmentTypes as readonly string[]).includes(type);
export const isImageType = (type: string) => type.startsWith("image/");
export const acceptedTypes = (photosOnly = false) => attachmentTypes.filter((t) => !photosOnly || isImageType(t));

/** Why a file can't be attached, or null. Used in the browser and again on the server. */
export function attachmentProblem(file: { type: string; size: number }, photosOnly = false): string | null {
  if (!isApprovedType(file.type) || (photosOnly && !isImageType(file.type))) {
    return photosOnly ? "Attach JPG, PNG or WebP photos." : "Attach JPG, PNG or WebP photos, or PDF files.";
  }
  if (file.size <= 0) return "This file is empty.";
  if (file.size > MAX_ATTACHMENT_BYTES) return "Files must be 10 MB or smaller.";
  return null;
}

const matcher = (bytes: Uint8Array) => (offset: number, ...values: number[]) => values.every((v, i) => bytes[offset + i] === v);

/** The type a file's first bytes show, whatever its name or declared type says. */
export function sniffAttachmentType(bytes: Uint8Array): AttachmentType | null {
  const starts = matcher(bytes);
  if (starts(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (starts(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  return null;
}

/**
 * The same for the photos and videos of a service request, which can also be
 * HEIC, MP4, MOV or WebM. The first 12 bytes are enough.
 */
export function sniffMediaType(bytes: Uint8Array): string | null {
  const known = sniffAttachmentType(bytes);
  if (known) return isImageType(known) ? known : null;
  if (matcher(bytes)(0, 0x1a, 0x45, 0xdf, 0xa3)) return "video/webm";
  const text = (from: number) => String.fromCharCode(...bytes.slice(from, from + 4));
  // Older QuickTime files start with their content instead of naming a format.
  if (["moov", "mdat", "wide", "free"].includes(text(4))) return "video/quicktime";
  if (text(4) !== "ftyp") return null;
  const brand = text(8);
  if (/^(heic|heix|heim|heis|hevc|hevx|hevm|hevs)$/.test(brand)) return "image/heic";
  if (/^(mif1|msf1)$/.test(brand)) return "image/heif";
  if (brand === "qt  ") return "video/quicktime";
  // Phones and cameras name MP4 in many ways, so only what certainly isn't a video is refused: AVIF, raw photos, audio.
  return /^(avif|avis|crx |M4A |M4B |M4P )$/.test(brand) ? null : "video/mp4";
}

export const attachmentExtensions: Record<AttachmentType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/** An upload in the sender's own draft folder. Type and size are read from storage, not from here. */
export const uploadSchema = z.object({ storagePath: z.string().min(1).max(400), name: z.string().trim().min(1).max(120) });
export type UploadInput = z.output<typeof uploadSchema>;
export const uploadsSchema = (max: number) => z.array(uploadSchema).max(max, `Attach up to ${max} files`).default([]);

export type AttachmentView = {
  name: string;
  contentType: AttachmentType;
  sizeBytes: number;
  /** A path in this app that checks access before sending the file. */
  href: string;
};
