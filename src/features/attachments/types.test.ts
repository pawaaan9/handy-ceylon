import { describe, expect, it } from "vitest";

import { attachmentProblem, sniffAttachmentType } from "./types";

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

  it("limits type and size", () => {
    const mb = 1024 * 1024;
    expect(attachmentProblem({ type: "image/webp", size: 10 * mb })).toBeNull();
    expect(attachmentProblem({ type: "image/webp", size: 10 * mb + 1 })).toMatch(/10 MB/);
    expect(attachmentProblem({ type: "image/png", size: 0 })).toMatch(/empty/);
    for (const type of ["image/svg+xml", "text/html", "image/heic", ""]) expect(attachmentProblem({ type, size: 1 })).toMatch(/JPG/);
  });
});
