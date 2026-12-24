import { describe, expect, it } from "vitest";

import { summarizeFinance, type LedgerFact, type SettlementFact } from "./finance";

const entry = (bookingId: string, type: LedgerFact["type"], amountLkr: number, effectLkr: number, extra: Partial<LedgerFact> = {}): LedgerFact => ({
  bookingId,
  type,
  amountLkr,
  effectLkr,
  environment: type === "cash_payment" ? null : "live",
  at: 100,
  ...extra,
});
const settlement = (bookingId: string, collectedLkr: number, commissionLkr: number, payoutLkr: number): SettlementFact => ({
  bookingId,
  collectedLkr,
  commissionLkr,
  technicianShareLkr: collectedLkr - commissionLkr,
  payoutLkr,
  settledAt: 200,
});

describe("summarizeFinance", () => {
  it("keeps payments, refunds, revenue and earnings apart", () => {
    const summary = summarizeFinance(
      "live",
      [
        entry("a", "online_payment", 10_000, 10_000),
        entry("b", "cash_payment", 5_000, 5_000),
        entry("a", "refund", 2_000, -2_000),
        entry("c", "online_payment", 3_000, 3_000),
        entry("c", "chargeback", 3_000, -3_000),
        entry("a", "settlement", 7_200, 0),
        entry("b", "adjustment", 500, 0),
        entry("b", "cash_disputed", 900, 0),
      ],
      [settlement("a", 8_000, 800, 7_200), settlement("b", 5_000, 500, -500)],
      new Map([["a", 200], ["b", 200]]),
    );
    expect(summary).toEqual({
      online: { count: 2, lkr: 13_000 },
      cash: { count: 1, lkr: 5_000 },
      gross: { count: 3, lkr: 18_000 },
      refunds: { count: 1, lkr: 2_000 },
      reversals: { count: 1, lkr: 3_000 },
      netLkr: 13_000,
      unsettledLkr: 0,
      lateReturnsLkr: 0,
      settled: { jobs: 2, collectedLkr: 13_000, commissionLkr: 1_300, technicianLkr: 11_700, paidOutLkr: 7_200, receivedLkr: 500 },
    });
  });

  it("earns nothing until a job is settled", () => {
    const summary = summarizeFinance("live", [entry("a", "online_payment", 50_000, 50_000)], [], new Map());
    expect(summary).toMatchObject({ netLkr: 50_000, unsettledLkr: 50_000, settled: { commissionLkr: 0, technicianLkr: 0 } });
  });

  it("points out money returned after the split was made", () => {
    const entries = [entry("a", "refund", 1_000, -1_000, { at: 300 }), entry("b", "refund", 400, -400, { at: 100 })];
    expect(summarizeFinance("live", entries, [], new Map([["a", 200], ["b", 200]])).lateReturnsLkr).toBe(1_000);
  });

  it("never counts test or sandbox money as real, or the other way round", () => {
    const entries = [
      entry("a", "online_payment", 9_000, 9_000, { environment: "sandbox" }),
      entry("b", "online_payment", 7_000, 7_000, { environment: "test" }),
      entry("c", "online_payment", 1_000, 1_000),
      entry("d", "cash_payment", 200, 200),
    ];
    expect(summarizeFinance("live", entries, [], new Map()).gross).toEqual({ count: 2, lkr: 1_200 });
    expect(summarizeFinance("sandbox", entries, [], new Map()).gross).toEqual({ count: 2, lkr: 9_200 });
  });
});
