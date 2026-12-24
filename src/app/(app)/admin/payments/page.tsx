import { Hammer, Undo2, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { StatTile } from "@/components/app-shell/dashboard-kit";
import { FilterChips } from "@/components/app-shell/filter-chips";
import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { Pager, SectionError } from "@/components/app-shell/states";
import { FormAlert } from "@/components/forms/form-alert";
import { getPaymentConfig } from "@/config/payments.server";
import { AdminTable, Stack, When } from "@/features/admin/components/admin-ui";
import { listPaymentsPage, paymentStatuses, summarizePayments } from "@/features/admin/server/payments";
import { requireRole } from "@/features/auth/server/dal";
import { AccountPill, EnvironmentNotice, RefundPill } from "@/features/payments/components/payment-ui";
import { checkCallback } from "@/features/payments/server/callback-check";
import { listPaymentWork } from "@/features/payments/server/queries";
import { accountStatusLabels } from "@/features/payments/types";
import { formatLkr } from "@/lib/format";
import { parsePageRequest } from "@/lib/pagination";

export const metadata: Metadata = { title: "Payments" };

export default function AdminPaymentsPage(props: PageProps<"/admin/payments">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

/** Whether PayHere's confirmations can be recorded. Without them, paid jobs stay "due". */
async function Confirmations() {
  const check = await checkCallback();
  if (!check) return null;
  if (check.state !== "broken") return <p>{check.problem ?? `PayHere's confirmations arrive at ${check.site}.`}</p>;
  return (
    <FormAlert tone="error" title="PayHere's confirmations aren't being recorded">
      {check.problem}
    </FormAlert>
  );
}

const modeLabels = { off: "Online payments are off", test: "Test mode", sandbox: "PayHere sandbox", live: "PayHere live" } as const;

async function Content({ searchParams }: PageProps<"/admin/payments">) {
  const user = await requireRole(["admin"], { from: "/admin/payments" });
  const params = await searchParams;
  const status = paymentStatuses.find((s) => s === params.status) ?? null;
  const page = parsePageRequest(params);
  const config = getPaymentConfig();
  const [result, summary, work] = await Promise.all([
    listPaymentsPage(user, status, page).catch((error) => {
      console.error("[admin] payment list failed", error);
      return null;
    }),
    summarizePayments(user).catch(() => null),
    listPaymentWork(user).catch((error) => {
      console.error("[admin] payment work failed", error);
      return null;
    }),
  ]);
  const total = summary ? paymentStatuses.reduce((n, s) => n + summary[s].count, 0) : undefined;

  return (
    <div className="space-y-6">
      <PageHeader title="Payments" description="What each job owes, what has been paid, and what needs your attention." />
      <EnvironmentNotice environment={config.environment} />
      <Panel title={modeLabels[config.mode]}>
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>
            {config.enabled ? "Customers can pay online." : "Customers can't pay online; cash payments still work."} Commission:{" "}
            {config.commissionBps === null ? "not set" : `${config.commissionBps / 100}%`}. Online limit:{" "}
            {formatLkr(config.maxOnlineLkr)} per payment.
          </p>
          {config.problems.length > 0 ? (
            <FormAlert tone="error" title="Fix these to turn on online payments">
              <ul className="list-disc space-y-1 pl-4">{config.problems.map((p) => <li key={p}>{p}</li>)}</ul>
            </FormAlert>
          ) : null}
          {config.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
          <Suspense fallback={null}>
            <Confirmations />
          </Suspense>
        </div>
      </Panel>
      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile icon={Wallet} label="Due now" value={summary ? formatLkr(summary.due.outstandingLkr) : "—"} tone="urgent" />
        <StatTile icon={Undo2} label="Refunds owed" value={summary ? formatLkr(-summary.refund_due.outstandingLkr || 0) : "—"} tone="sand" />
        <StatTile
          icon={Hammer}
          label="Expected from jobs in progress"
          value={summary ? formatLkr(summary.awaiting_completion.outstandingLkr) : "—"}
          tone="primary"
        />
      </div>

      <Panel title="Needs attention">
        {work === null ? (
          <SectionError />
        ) : work.refunds.length + work.flagged.length === 0 ? (
          <p className="text-sm text-muted-foreground">No refund requests or flagged payments.</p>
        ) : (
          <ul className="divide-y text-sm">
            {work.refunds.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <Link href={`/admin/payments/${r.bookingId}`} className="font-medium text-foreground hover:text-primary hover:underline">
                    {r.requestedByRole === "customer" ? "Refund request" : "Refund"} · {r.title}
                  </Link>
                  <p className="break-words text-muted-foreground">{r.reason}</p>
                </div>
                <RefundPill status={r.status} />
              </li>
            ))}
            {work.flagged.map((a) => (
              <li key={a.id} className="py-3">
                <Link href={`/admin/payments/${a.bookingId}`} className="font-medium text-foreground hover:text-primary hover:underline">
                  {formatLkr(a.amountLkr)} · {a.title}
                </Link>
                <p className="break-words text-destructive">{a.reviewReason}</p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <FilterChips
        label="Filter payments"
        basePath="/admin/payments"
        params={params}
        param="status"
        current={status ?? "all"}
        options={[
          { value: "all", label: "All", count: total },
          ...paymentStatuses.map((s) => ({ value: s, label: accountStatusLabels[s], count: summary?.[s].count })),
        ]}
      />
      {result === null ? (
        <SectionError>We couldn&apos;t load payments. Refresh the page to try again.</SectionError>
      ) : (
        <>
          <AdminTable
            caption="Payment records"
            columns={[
              { label: "Job" },
              { label: "Customer" },
              { label: "Technician" },
              { label: "Total", className: "text-right" },
              { label: "Paid", className: "text-right" },
              { label: "Balance", className: "text-right" },
              { label: "Status" },
              { label: "Updated" },
            ]}
            rows={result.items.map((p) => ({
              key: p.bookingId,
              href: `/admin/payments/${p.bookingId}`,
              cells: [
                <Stack key="j" main="View payment" sub={p.bookingId} />,
                p.customerName,
                p.technicianName,
                <span key="t" className="tabular-nums">{formatLkr(p.totalDueLkr)}</span>,
                <span key="p" className="tabular-nums">{formatLkr(p.paidLkr)}</span>,
                <span key="b" className="font-semibold tabular-nums">{formatLkr(p.balanceLkr)}</span>,
                <AccountPill key="s" status={p.status} />,
                <When key="when" at={p.updatedAt} />,
              ],
            }))}
            empty={{ title: "No payment records here", description: "A record is created with every job." }}
          />
          <Pager basePath="/admin/payments" params={params} page={page} result={result} noun="payments" />
        </>
      )}
    </div>
  );
}
