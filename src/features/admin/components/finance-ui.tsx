import { SplitBar } from "@/components/app-shell/dashboard-kit";
import { AdminTable, Stack } from "@/features/admin/components/admin-ui";
import { ledgerTypeLabels } from "@/features/payments/types";
import { formatDateTime, formatLkr } from "@/lib/format";
import { cn } from "@/lib/utils";

import type { FinanceSummary } from "../finance";
import { adminLinks } from "../links";
import type { TransactionRow } from "../server/finance";

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
/** −LKR 5,000 with a real minus sign; zero has none. */
const less = (lkr: number) => (lkr === 0 ? formatLkr(0) : `−${formatLkr(lkr)}`);

/** Rows that add up to a total, like a receipt. */
function Statement({ rows }: { rows: { label: string; note: string; value: string; total?: boolean }[] }) {
  return (
    <dl className="divide-y text-sm">
      {rows.map((r) => (
        <div key={r.label} className={cn("flex items-baseline justify-between gap-4 py-3 first:pt-0 last:pb-0", r.total && "font-semibold")}>
          <dt className="min-w-0">
            <span className="text-foreground">{r.label}</span>
            <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{r.note}</span>
          </dt>
          <dd className="shrink-0 text-right text-foreground tabular-nums">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What customers paid, less what went back to them. */
export const CustomerMoney = ({ summary: s }: { summary: FinanceSummary }) => (
  <div className="space-y-5">
    {s.gross.lkr > 0 ? (
      <SplitBar
        label="How customers paid"
        parts={[
          { label: "Online", value: s.online.lkr, text: formatLkr(s.online.lkr), tone: "primary" },
          { label: "Cash", value: s.cash.lkr, text: formatLkr(s.cash.lkr), tone: "sand" },
        ]}
      />
    ) : null}
    <Statement
      rows={[
        { label: "Online payments", note: `${plural(s.online.count, "payment")} confirmed by the payment provider`, value: formatLkr(s.online.lkr) },
        { label: "Cash payments", note: `${plural(s.cash.count, "payment")} the customer confirmed. Technicians hold this money.`, value: formatLkr(s.cash.lkr) },
        { label: "Gross customer payments", note: "Online and cash together, before anything went back", value: formatLkr(s.gross.lkr), total: true },
        { label: "Refunds", note: `${plural(s.refunds.count, "refund")} confirmed as made`, value: less(s.refunds.lkr) },
        { label: "Reversed by banks", note: `${plural(s.reversals.count, "payment")} the customer's bank took back`, value: less(s.reversals.lkr) },
        { label: "Net customer payments", note: "Still shared between technicians and Handy Ceylon", value: s.netLkr < 0 ? less(-s.netLkr) : formatLkr(s.netLkr), total: true },
      ]}
    />
  </div>
);

/** Who earned what, counted only once a job is settled. */
export const EarnedMoney = ({ summary: s }: { summary: FinanceSummary }) => (
  <div className="space-y-5">
    {s.settled.commissionLkr + s.settled.technicianLkr > 0 ? (
      <SplitBar
        label="How the money from settled jobs was shared"
        parts={[
          { label: "Technicians", value: s.settled.technicianLkr, text: formatLkr(s.settled.technicianLkr), tone: "primary" },
          { label: "Handy Ceylon", value: s.settled.commissionLkr, text: formatLkr(s.settled.commissionLkr), tone: "urgent" },
        ]}
      />
    ) : null}
    <Statement
      rows={[
        { label: "Settled jobs", note: "Jobs an administrator settled between these dates", value: String(s.settled.jobs) },
        { label: "Collected for those jobs", note: "Whenever the customer paid it", value: formatLkr(s.settled.collectedLkr) },
        { label: "Platform revenue", note: "Handy Ceylon's commission on those jobs, before its own costs", value: formatLkr(s.settled.commissionLkr), total: true },
        { label: "Technician earnings", note: "The rest, which belongs to the technicians", value: formatLkr(s.settled.technicianLkr), total: true },
        { label: "Paid out to technicians", note: "Their earnings, less any cash they already held", value: formatLkr(s.settled.paidOutLkr) },
        { label: "Commission received from technicians", note: "For jobs paid in cash", value: formatLkr(s.settled.receivedLkr) },
      ]}
    />
  </div>
);

export function TransactionTable({ rows, empty }: { rows: TransactionRow[]; empty: { title: string; description: string } }) {
  return (
    <AdminTable
      caption="Transactions"
      columns={[{ label: "Job" }, { label: "What happened" }, { label: "Reference" }, { label: "Amount", className: "text-right" }, { label: "Date" }]}
      rows={rows.map((t) => ({
        key: t.key,
        href: adminLinks.payment(t.bookingId),
        cells: [
          <Stack key="j" main={t.jobTitle} sub={`${t.customerName} · ${t.technicianName}`} />,
          <Stack key="t" main={ledgerTypeLabels[t.type]} sub={t.type === "settlement" ? (t.amountLkr < 0 ? "Commission from the technician" : "Paid to the technician") : t.effectLkr === 0 ? "No money moved" : null} />,
          <span key="r" className="font-mono text-xs break-all">{t.reference ?? "None"}</span>,
          <span key="a" className="font-medium whitespace-nowrap tabular-nums">{t.effectLkr < 0 ? less(t.amountLkr) : formatLkr(Math.abs(t.amountLkr))}</span>,
          <span key="d" className="whitespace-nowrap">{formatDateTime(new Date(t.at))}</span>,
        ],
      }))}
      empty={empty}
    />
  );
}
