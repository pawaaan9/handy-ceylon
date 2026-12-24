import { describe, expect, it } from "vitest";

import { attachmentProblem, sniffAttachmentType, sniffMediaType } from "./types";

describe("attachments", () => {
  it("recognises files by their contents", () => {
    const bytes = (...values: number[]) => new Uint8Array(values);
    const ascii = (value: string) => new Uint8Array(Buffer.from(value, "latin1"));
    expect(sniffAttachmentType(bytes(0xff, 0xd8, 0xff, 0xe1))).toBe("image/jpeg");
    expect(sniffAttachmentType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe("image/png");
    expect(sniffAttachmentType(ascii("RIFF....WEBPVP8 "))).toBe("image/webp");
    expect(sniffAttachmentType(ascii("%PDF-1.7"))).toBe("application/pdf");
    for (const other of ["RIFF....WAVEfmt ", "<svg xmlns", "<!doctype html>", "PK\u0003\u0004", "", " %PDF-"]) {
      expect(sniffAttachmentType(ascii(other))).toBeNull();
    }
  });

  it("recognises the photos and videos phones make", () => {
    const box = (kind: string, brand = "") => new Uint8Array(Buffer.from(`\0\0\0\x18${kind}${brand}\0\0\0\0`, "latin1"));
    const expected: [Uint8Array, string | null][] = [
      [new Uint8Array([0xff, 0xd8, 0xff, 0xe1]), "image/jpeg"],
      [box("ftyp", "heic"), "image/heic"],
      [box("ftyp", "mif1"), "image/heif"],
      [box("ftyp", "qt  "), "video/quicktime"],
      [box("moov"), "video/quicktime"],
      [box("ftyp", "isom"), "video/mp4"],
      [box("ftyp", "mp42"), "video/mp4"],
      [new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]), "video/webm"],
      [box("ftyp", "avif"), null],
      [box("ftyp", "M4A "), null],
      [new Uint8Array(Buffer.from("%PDF-1.7")), null],
      [new Uint8Array(Buffer.from("<html><script>")), null],
      [new Uint8Array(), null],
    ];
    for (const [bytes, type] of expected) expect(sniffMediaType(bytes)).toBe(type);
  });

  it("limits type and size", () => {
    const mb = 1024 * 1024;
    expect(attachmentProblem({ type: "image/webp", size: 10 * mb })).toBeNull();
    expect(attachmentProblem({ type: "image/webp", size: 10 * mb + 1 })).toMatch(/10 MB/);
    expect(attachmentProblem({ type: "image/png", size: 0 })).toMatch(/empty/);
    for (const type of ["image/svg+xml", "text/html", "image/heic", ""]) expect(attachmentProblem({ type, size: 1 })).toMatch(/JPG/);
  });
});
