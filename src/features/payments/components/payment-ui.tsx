import { FlaskConical } from "lucide-react";

import { Pill } from "@/features/admin/components/admin-ui";
import { formatDateTime, formatLkr } from "@/lib/format";

import type { LedgerView, PaymentView, RefundView } from "../server/queries";
import {
  accountStatusLabels,
  attemptStatusLabels,
  ledgerTypeLabels,
  refundStatusLabels,
  type AccountStatus,
  type AttemptStatus,
  type PaymentEnvironment,
  type RefundStatus,
} from "../types";

type Tone = React.ComponentProps<typeof Pill>["tone"];
const accountTones: Record<AccountStatus, Tone> = { due: "orange", refund_due: "red", awaiting_completion: "blue", paid: "green", void: "grey" };
const attemptTones: Record<AttemptStatus, Tone> = {
  pending: "blue",
  successful: "green",
  failed: "red",
  cancelled: "grey",
  partially_refunded: "orange",
  refunded: "grey",
  charged_back: "red",
};
const refundTones: Record<RefundStatus, Tone> = {
  requested: "orange",
  processing: "blue",
  needs_review: "red",
  completed: "green",
  failed: "red",
  rejected: "grey",
};

export const AccountPill = ({ status }: { status: AccountStatus }) => <Pill tone={accountTones[status]}>{accountStatusLabels[status]}</Pill>;
export const AttemptPill = ({ status }: { status: AttemptStatus }) => <Pill tone={attemptTones[status]}>{attemptStatusLabels[status]}</Pill>;
export const RefundPill = ({ status }: { status: RefundStatus }) => <Pill tone={refundTones[status]}>{refundStatusLabels[status]}</Pill>;

/** Shown wherever amounts could be mistaken for real money. */
export function EnvironmentNotice({ environment }: { environment: PaymentEnvironment }) {
  if (environment === "live") return null;
  return (
    <p role="note" className="flex gap-2 rounded-lg border border-dashed border-urgent/50 bg-urgent-soft px-3 py-2.5 text-sm text-foreground">
      <FlaskConical className="mt-0.5 size-4 shrink-0 text-urgent" aria-hidden="true" />
      <span>
        <span className="font-semibold">{environment === "sandbox" ? "PayHere sandbox." : "Test mode."}</span> Online payments here are
        simulated. No real money moves.
      </span>
    </p>
  );
}

function Row({ label, amountLkr, strong }: { label: string; amountLkr: number; strong?: boolean }) {
  return (
    <div className={strong ? "flex justify-between gap-4 border-t pt-1.5 font-semibold text-foreground" : "flex justify-between gap-4 text-muted-foreground"}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{amountLkr < 0 ? `− ${formatLkr(-amountLkr)}` : formatLkr(amountLkr)}</dd>
    </div>
  );
}

/** What the job costs, what has been paid, and what is left. */
export function PaymentBreakdown({ payment: p }: { payment: PaymentView }) {
  const open = p.status === "awaiting_completion";
  return (
    <dl className="space-y-1.5 text-sm">
      {p.lines.map((l) => (
        <Row key={l.label} label={l.label} amountLkr={l.amountLkr} />
      ))}
      <Row label={open ? "Expected total" : "Total"} amountLkr={p.totalLkr} strong />
      {p.paidOnlineLkr > 0 ? <Row label="Paid online" amountLkr={-p.paidOnlineLkr} /> : null}
      {p.paidCashLkr > 0 ? <Row label="Paid in cash" amountLkr={-p.paidCashLkr} /> : null}
      {p.refundedLkr > 0 ? <Row label="Refunded" amountLkr={p.refundedLkr} /> : null}
      {p.chargedBackLkr > 0 ? <Row label="Reversed by the bank" amountLkr={p.chargedBackLkr} /> : null}
      {p.balanceLkr !== p.totalLkr || !open ? (
        <Row label={p.balanceLkr < 0 ? "Refund owed" : open ? "Left to pay" : "Balance"} amountLkr={Math.abs(p.balanceLkr)} strong />
      ) : null}
    </dl>
  );
}

export function LedgerList({ entries }: { entries: LedgerView[] }) {
  if (entries.length === 0) return <p className="text-sm text-muted-foreground">No payments yet.</p>;
  return (
    <ol className="divide-y">
      {entries.map((e) => (
        <li key={e.id} className="flex items-start justify-between gap-4 py-2.5 text-sm">
          <div className="min-w-0">
            <p className="font-medium text-foreground">
              {ledgerTypeLabels[e.type]}
              {e.environment && e.environment !== "live" ? <span className="font-normal text-urgent"> · {e.environment}</span> : null}
            </p>
            <p className="text-muted-foreground">
              {formatDateTime(new Date(e.at))}
              {e.reference ? <span className="break-all"> · Ref {e.reference}</span> : null}
            </p>
            {e.note ? <p className="break-words text-muted-foreground">{e.note}</p> : null}
          </div>
          <span className="shrink-0 font-semibold tabular-nums">
            {e.effectLkr < 0 ? "− " : ""}
            {formatLkr(e.amountLkr)}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function RefundList({ refunds }: { refunds: RefundView[] }) {
  return (
    <ul className="divide-y">
      {refunds.map((r) => (
        <li key={r.id} className="space-y-1 py-2.5 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-foreground">{r.amountLkr === null ? "Refund request" : `Refund of ${formatLkr(r.amountLkr)}`}</span>
            <RefundPill status={r.status} />
          </div>
          <p className="break-words text-muted-foreground">{r.reason}</p>
          {r.decisionReason && r.decisionReason !== r.reason ? (
            <p className="break-words text-muted-foreground">Handy Ceylon: {r.decisionReason}</p>
          ) : null}
          <p className="text-muted-foreground">{formatDateTime(new Date(r.createdAt))}</p>
        </li>
      ))}
    </ul>
  );
}
