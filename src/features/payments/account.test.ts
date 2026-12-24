import { describe, expect, it } from "vitest";

import { bookingStatuses } from "@/features/bookings/types";

import {
  accountStatus,
  derivedFields,
  netPaid,
  payableNow,
  settlementAmounts,
  statusIn,
  waivedByRefund,
  type AccountFacts,
} from "./account";
import type { PaymentEnvironment } from "./types";

const online = (paidLkr: number, refundedLkr = 0, chargedBackLkr = 0, environment: PaymentEnvironment = "live") => ({
  environment,
  paidLkr,
  refundedLkr,
  chargedBackLkr,
});
const job = (overrides: Partial<AccountFacts> = {}): AccountFacts => ({
  status: "awaiting_completion",
  visitFeeLkr: 1500,
  totalDueLkr: 27_500,
  ...overrides,
});

describe("payableNow", () => {
  it("offers only the visit fee, and only once the inspection is done", () => {
    const fee = { purpose: "visit_fee", amountLkr: 1500 };
    const statuses = bookingStatuses.filter((s) => payableNow(job(), s, "live"));
    expect(statuses.sort()).toEqual(["awaiting_customer_approval", "completion_disputed", "completion_requested", "confirmed", "quote_rejected", "work_in_progress"]);
    for (const s of statuses) expect(payableNow(job(), s, "live")).toEqual(fee);
  });

  it("asks for the rest when the job closes, less what was paid online and in cash", () => {
    const closed = job({ status: "due", online: online(1500), cashPaidLkr: 1000 });
    expect(payableNow(closed, "completed", "live")).toEqual({ purpose: "final_balance", amountLkr: 25_000 });
  });

  it("charges nothing when the job is paid, free or overpaid", () => {
    expect(payableNow(job({ online: online(1500) }), "confirmed", "live")).toBeNull();
    expect(payableNow(job({ visitFeeLkr: 0 }), "confirmed", "live")).toBeNull();
    expect(payableNow(job({ status: "paid", online: online(27_500) }), "completed", "live")).toBeNull();
    expect(payableNow(job({ status: "refund_due", online: online(30_000) }), "completed", "live")).toBeNull();
    expect(payableNow(job({ status: "void", totalDueLkr: 0 }), "cancelled", "live")).toBeNull();
  });

  it("names a fee left after a cancellation as the visit fee", () => {
    expect(payableNow(job({ status: "due", totalDueLkr: 1500 }), "cancelled", "live")).toEqual({ purpose: "visit_fee", amountLkr: 1500 });
  });
});

describe("test money", () => {
  it("never counts towards a live job", () => {
    const p = job({ status: "paid", online: online(27_500, 0, 0, "sandbox") });
    expect(netPaid(p, "sandbox")).toBe(27_500);
    expect(netPaid(p, "live")).toBe(0);
    expect(statusIn(p, "live")).toBe("due");
    expect(payableNow(p, "completed", "live")?.amountLkr).toBe(27_500);
  });
});

describe("accountStatus", () => {
  it("follows from what is owed and paid", () => {
    expect(accountStatus(false, 1000, 1000)).toBe("awaiting_completion");
    expect(accountStatus(true, 1000, 999)).toBe("due");
    expect(accountStatus(true, 1000, 1000)).toBe("paid");
    expect(accountStatus(true, 1000, 1001)).toBe("refund_due");
    expect(accountStatus(true, 0, 0)).toBe("void");
  });

  it("goes back to due when the bank reverses a payment", () => {
    expect(derivedFields(job({ status: "paid", online: online(27_500, 0, 27_500) }), "live").status).toBe("due");
  });
});

describe("refunds", () => {
  it("waives what a goodwill refund gives back, so the job stays paid", () => {
    const paid = job({ status: "paid", online: online(27_500) });
    expect(waivedByRefund(paid, "live", 5000)).toBe(5000);
    const after = job({ status: "paid", online: online(27_500, 5000), waivedLkr: 5000 });
    expect(derivedFields(after, "live")).toEqual({ status: "paid", creditedLkr: 27_500 });
  });

  it("returns an overpayment first without waiving anything", () => {
    const over = job({ status: "refund_due", totalDueLkr: 1500, online: online(3000) });
    expect(waivedByRefund(over, "live", 1500)).toBe(0);
    expect(waivedByRefund(over, "live", 2000)).toBe(500);
  });
});

describe("settlementAmounts", () => {
  it("splits what was collected, in whole rupees", () => {
    expect(settlementAmounts(27_500, 0, 1250)).toEqual({
      collectedLkr: 27_500,
      commissionLkr: 3438,
      technicianShareLkr: 24_062,
      payoutLkr: 24_062,
    });
  });

  it("has the technician owe commission when they already hold the cash", () => {
    expect(settlementAmounts(0, 10_000, 1000).payoutLkr).toBe(-1000);
    expect(settlementAmounts(1500, 10_000, 1000).payoutLkr).toBe(350);
  });
});
