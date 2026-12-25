import { SplitBar } from "@/components/app-shell/dashboard-kit";
import { AdminTable, Stack } from "@/features/admin/components/admin-ui";
import { ledgerTypeLabels } from "@/features/payments/types";
import { formatDateTime, formatLkr } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

import type { FinanceSummary } from "../finance";
import { adminLinks } from "../links";
import type { TransactionRow } from "../server/finance";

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
export const CustomerMoney = ({ summary: s }: { summary: FinanceSummary }) => {
  const t = useT();
  return (
  <div className="space-y-5">
    {s.gross.lkr > 0 ? (
      <SplitBar
        label={t("How customers paid")}
        parts={[
          { label: t("Online"), value: s.online.lkr, text: formatLkr(s.online.lkr), tone: "primary" },
          { label: t("Cash"), value: s.cash.lkr, text: formatLkr(s.cash.lkr), tone: "sand" },
        ]}
      />
    ) : null}
    <Statement
      rows={[
        { label: t("Online payments"), note: t.n(s.online.count, "{n} payment confirmed by the payment provider", "{n} payments confirmed by the payment provider"), value: formatLkr(s.online.lkr) },
        { label: t("Cash payments"), note: t.n(s.cash.count, "{n} payment the customer confirmed. Technicians hold this money.", "{n} payments the customer confirmed. Technicians hold this money."), value: formatLkr(s.cash.lkr) },
        { label: t("Gross customer payments"), note: t("Online and cash together, before anything went back"), value: formatLkr(s.gross.lkr), total: true },
        { label: t("Refunds"), note: t.n(s.refunds.count, "{n} refund confirmed as made", "{n} refunds confirmed as made"), value: less(s.refunds.lkr) },
        { label: t("Reversed by banks"), note: t.n(s.reversals.count, "{n} payment the customer's bank took back", "{n} payments the customer's bank took back"), value: less(s.reversals.lkr) },
        { label: t("Net customer payments"), note: t("Still shared between technicians and Handy Ceylon"), value: s.netLkr < 0 ? less(-s.netLkr) : formatLkr(s.netLkr), total: true },
      ]}
    />
  </div>
);
};

/** Who earned what, counted only once a job is settled. */
export const EarnedMoney = ({ summary: s }: { summary: FinanceSummary }) => {
  const t = useT();
  return (
  <div className="space-y-5">
    {s.settled.commissionLkr + s.settled.technicianLkr > 0 ? (
      <SplitBar
        label={t("How the money from settled jobs was shared")}
        parts={[
          { label: t("Technicians"), value: s.settled.technicianLkr, text: formatLkr(s.settled.technicianLkr), tone: "primary" },
          { label: t("Handy Ceylon"), value: s.settled.commissionLkr, text: formatLkr(s.settled.commissionLkr), tone: "urgent" },
        ]}
      />
    ) : null}
    <Statement
      rows={[
        { label: t("Settled jobs"), note: t("Jobs an administrator settled between these dates"), value: String(s.settled.jobs) },
        { label: t("Collected for those jobs"), note: t("Whenever the customer paid it"), value: formatLkr(s.settled.collectedLkr) },
        { label: t("Platform revenue"), note: t("Handy Ceylon's commission on those jobs, before its own costs"), value: formatLkr(s.settled.commissionLkr), total: true },
        { label: t("Technician earnings"), note: t("The rest, which belongs to the technicians"), value: formatLkr(s.settled.technicianLkr), total: true },
        { label: t("Paid out to technicians"), note: t("Their earnings, less any cash they already held"), value: formatLkr(s.settled.paidOutLkr) },
        { label: t("Commission received from technicians"), note: t("For jobs paid in cash"), value: formatLkr(s.settled.receivedLkr) },
      ]}
    />
  </div>
);
};

export function TransactionTable({ rows, empty }: { rows: TransactionRow[]; empty: { title: string; description: string } }) {
  const t = useT();
  return (
    <AdminTable
      caption={t("Transactions")}
      columns={[{ label: t("Job") }, { label: t("What happened") }, { label: t("Reference") }, { label: t("Amount"), className: "text-right" }, { label: t("Date") }]}
      rows={rows.map((each) => ({
        key: each.key,
        href: adminLinks.payment(each.bookingId),
        cells: [
          <Stack key="j" main={each.jobTitle} sub={`${each.customerName} · ${each.technicianName}`} />,
          <Stack key="t" main={t(ledgerTypeLabels[each.type])} sub={each.type === "settlement" ? (each.amountLkr < 0 ? t("Commission from the technician") : t("Paid to the technician")) : each.effectLkr === 0 ? t("No money moved") : null} />,
          <span key="r" className="font-mono text-xs break-all">{each.reference ?? t("None")}</span>,
          <span key="a" className="font-medium whitespace-nowrap tabular-nums">{each.effectLkr < 0 ? less(each.amountLkr) : formatLkr(Math.abs(each.amountLkr))}</span>,
          <span key="d" className="whitespace-nowrap">{formatDateTime(new Date(each.at), t.locale)}</span>,
        ],
      }))}
      empty={empty}
    />
  );
}
