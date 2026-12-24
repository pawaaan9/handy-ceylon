import { describe, expect, it } from "vitest";

import { decidePosting, type ThreadFacts } from "./posting";
import { attachmentProblem, sniffAttachmentType } from "./types";

const facts = (overrides: Partial<ThreadFacts> = {}): ThreadFacts => ({
  viewer: "customer",
  closedByAdmin: false,
  blockedByViewer: false,
  blockedByOther: false,
  technicianActive: true,
  booking: { status: "confirmed", endedAt: null },
  liveResponse: false,
  ...overrides,
});
const can = (overrides: Partial<ThreadFacts>) => decidePosting(facts(overrides), 1_000_000_000_000).canPost;

describe("decidePosting", () => {
  it("allows an active job, or a standing offer before one", () => {
    expect(can({})).toBe(true);
    expect(can({ booking: null, liveResponse: true })).toBe(true);
    expect(can({ booking: null, liveResponse: false })).toBe(false);
  });

  it("keeps a finished job open for 14 days", () => {
    const ended = (daysAgo: number) => can({ booking: { status: "completed", endedAt: 1_000_000_000_000 - daysAgo * 86_400_000 } });
    expect([ended(0), ended(13.9), ended(14), ended(400)]).toEqual([true, true, false, false]);
    expect(can({ booking: { status: "cancelled", endedAt: null } })).toBe(false);
  });

  it("is stopped by a block from either side or by an administrator", () => {
    expect(can({ blockedByViewer: true })).toBe(false);
    expect(can({ blockedByOther: true })).toBe(false);
    expect(can({ closedByAdmin: true })).toBe(false);
  });

  it("stops an inactive technician, not their customer", () => {
    expect(can({ viewer: "technician", technicianActive: false })).toBe(false);
    expect(can({ viewer: "customer", technicianActive: false })).toBe(true);
  });

  it("doesn't say that the other person blocked you", () => {
    const state = decidePosting(facts({ blockedByOther: true }));
    expect(state).toMatchObject({ canPost: false, reason: expect.not.stringMatching(/block/i) });
  });
});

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
