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
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Payments") };
}

export default function AdminPaymentsPage(props: PageProps<"/[lang]/admin/payments">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

/** Whether PayHere's confirmations can be recorded. Without them, paid jobs stay "due". */
async function Confirmations() {
  const t = await getT();
  const check = await checkCallback();
  if (!check) return null;
  if (check.state !== "broken") return <p>{check.problem ? t.message(check.problem) : t("PayHere's confirmations arrive at {site}.", { site: check.site })}</p>;
  return (
    <FormAlert tone="error" title={t("PayHere's confirmations aren't being recorded")}>
      {check.problem && t.message(check.problem)}
    </FormAlert>
  );
}

const modeLabels = { off: "Online payments are off", test: "Test mode", sandbox: "PayHere sandbox", live: "PayHere live" } as const;

async function Content({ searchParams }: PageProps<"/[lang]/admin/payments">) {
  const t = await getT();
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
      <PageHeader title={t("Payments")} description={t("What each job owes, what has been paid, and what needs your attention.")} />
      <EnvironmentNotice environment={config.environment} />
      <Panel title={t(modeLabels[config.mode])}>
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>
            {t("{value} Commission: {value2}. Online limit: {maxOnline} per payment.", { value: config.enabled ? t("Customers can pay online.") : t("Customers can't pay online; cash payments still work."), value2: config.commissionBps === null ? t("not set") : `${config.commissionBps / 100}%`, maxOnline: formatLkr(config.maxOnlineLkr) })}
          </p>
          {config.problems.length > 0 ? (
            <FormAlert tone="error" title={t("Fix these to turn on online payments")}>
              <ul className="list-disc space-y-1 pl-4">{config.problems.map((p) => <li key={p}>{t.message(p)}</li>)}</ul>
            </FormAlert>
          ) : null}
          {config.warnings.map((w) => (
            <p key={w}>{t.message(w)}</p>
          ))}
          <Suspense fallback={null}>
            <Confirmations />
          </Suspense>
        </div>
      </Panel>
      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile icon={Wallet} label={t("Due now")} value={summary ? formatLkr(summary.due.outstandingLkr) : "—"} tone="urgent" />
        <StatTile icon={Undo2} label={t("Refunds owed")} value={summary ? formatLkr(-summary.refund_due.outstandingLkr || 0) : "—"} tone="sand" />
        <StatTile
          icon={Hammer}
          label={t("Expected from jobs in progress")}
          value={summary ? formatLkr(summary.awaiting_completion.outstandingLkr) : "—"}
          tone="primary"
        />
      </div>

      <Panel title={t("Needs attention")}>
        {work === null ? (
          <SectionError />
        ) : work.refunds.length + work.flagged.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("No refund requests or flagged payments.")}</p>
        ) : (
          <ul className="divide-y text-sm">
            {work.refunds.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <Link href={`/admin/payments/${r.bookingId}`} className="font-medium text-foreground hover:text-primary hover:underline">
                    {r.requestedByRole === "customer" ? t("Refund request") : t("Refund")} · {r.title}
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
        label={t("Filter payments")}
        basePath="/admin/payments"
        params={params}
        param="status"
        current={status ?? "all"}
        options={[
          { value: "all", label: t("All"), count: total },
          ...paymentStatuses.map((s) => ({ value: s, label: accountStatusLabels[s], count: summary?.[s].count })),
        ]}
      />
      {result === null ? (
        <SectionError>{t("We couldn't load payments. Refresh the page to try again.")}</SectionError>
      ) : (
        <>
          <AdminTable
            caption={t("Payment records")}
            columns={[
              { label: t("Job") },
              { label: t("Customer") },
              { label: t("Technician") },
              { label: t("Total"), className: "text-right" },
              { label: t("Paid"), className: "text-right" },
              { label: t("Balance"), className: "text-right" },
              { label: t("Status") },
              { label: t("Updated") },
            ]}
            rows={result.items.map((p) => ({
              key: p.bookingId,
              href: `/admin/payments/${p.bookingId}`,
              cells: [
                <Stack key="j" main={t("View payment")} sub={p.bookingId} />,
                p.customerName,
                p.technicianName,
                <span key="t" className="tabular-nums">{formatLkr(p.totalDueLkr)}</span>,
                <span key="p" className="tabular-nums">{formatLkr(p.paidLkr)}</span>,
                <span key="b" className="font-semibold tabular-nums">{formatLkr(p.balanceLkr)}</span>,
                <AccountPill key="s" status={p.status} />,
                <When key="when" at={p.updatedAt} />,
              ],
            }))}
            empty={{ title: t("No payment records here"), description: t("A record is created with every job.") }}
          />
          <Pager basePath="/admin/payments" params={params} page={page} result={result} noun={t("payments")} />
        </>
      )}
    </div>
  );
}
