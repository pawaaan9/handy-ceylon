import { describe, expect, it } from "vitest";

import { decidePosting, type ThreadFacts } from "./posting";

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
