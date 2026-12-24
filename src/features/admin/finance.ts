import type { LedgerType, PaymentEnvironment } from "@/features/payments/types";

/**
 * How transactions become the figures administrators see. Money that passed
 * through, money given back, and what Handy Ceylon and technicians earned are
 * separate figures: what customers paid is never shown as income or profit.
 */
export type LedgerFact = {
  bookingId: string;
  type: LedgerType;
  amountLkr: number;
  /** +payment, −refund or reversal, 0 for entries that only record something. */
  effectLkr: number;
  /** null for cash */
  environment: PaymentEnvironment | null;
  at: number;
};

export type SettlementFact = {
  bookingId: string;
  collectedLkr: number;
  commissionLkr: number;
  technicianShareLkr: number;
  /** Negative: the technician paid commission on cash they held. */
  payoutLkr: number;
  settledAt: number;
};

export type Tally = { count: number; lkr: number };

export type FinanceSummary = {
  online: Tally;
  cash: Tally;
  /** Everything customers paid: online + cash, before refunds. Not revenue. */
  gross: Tally;
  refunds: Tally;
  /** Payments the customer's bank took back. */
  reversals: Tally;
  /** gross − refunds − reversals */
  netLkr: number;
  /** The part of `netLkr` from jobs with no settlement yet: nobody has earned it so far. */
  unsettledLkr: number;
  /** Money given back after the job was settled. It isn't taken off the commission recorded then. */
  lateReturnsLkr: number;
  settled: {
    jobs: number;
    collectedLkr: number;
    /** Platform revenue: commission recorded when jobs were settled. */
    commissionLkr: number;
    technicianLkr: number;
    paidOutLkr: number;
    receivedLkr: number;
  };
};

/** Only this environment's money counts; cash has none. Test money never mixes with real money. */
export const countsIn = (env: PaymentEnvironment, entry: Pick<LedgerFact, "environment">) =>
  entry.environment === null || entry.environment === env;

/**
 * `entries` are the transactions between the dates, `settlements` the jobs
 * settled between them, and `settledAt` says when any job in `entries` was
 * settled, whichever date that was.
 */
export function summarizeFinance(
  env: PaymentEnvironment,
  entries: readonly LedgerFact[],
  settlements: readonly SettlementFact[],
  settledAt: ReadonlyMap<string, number>,
): FinanceSummary {
  const counted = entries.filter((e) => countsIn(env, e));
  const tally = (...types: LedgerType[]): Tally => {
    const found = counted.filter((e) => types.includes(e.type));
    return { count: found.length, lkr: found.reduce((n, e) => n + e.amountLkr, 0) };
  };
  const sum = (key: "collectedLkr" | "commissionLkr" | "technicianShareLkr") => settlements.reduce((n, s) => n + s[key], 0);
  const moved = (list: readonly LedgerFact[]) => list.reduce((n, e) => n + e.effectLkr, 0);
  return {
    online: tally("online_payment"),
    cash: tally("cash_payment"),
    gross: tally("online_payment", "cash_payment"),
    refunds: tally("refund"),
    reversals: tally("chargeback"),
    netLkr: moved(counted),
    unsettledLkr: moved(counted.filter((e) => !settledAt.has(e.bookingId))),
    lateReturnsLkr: 0 - moved(counted.filter((e) => e.effectLkr < 0 && e.at > (settledAt.get(e.bookingId) ?? Infinity))),
    settled: {
      jobs: settlements.length,
      collectedLkr: sum("collectedLkr"),
      commissionLkr: sum("commissionLkr"),
      technicianLkr: sum("technicianShareLkr"),
      paidOutLkr: settlements.reduce((n, s) => n + Math.max(0, s.payoutLkr), 0),
      receivedLkr: settlements.reduce((n, s) => n + Math.max(0, -s.payoutLkr), 0),
    },
  };
}
