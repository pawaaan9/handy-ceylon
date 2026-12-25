import { CircleCheckBig, Wallet } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { SplitBar, StatTile } from "@/components/app-shell/dashboard-kit";
import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { Pager, SectionError } from "@/components/app-shell/states";
import { getPaymentConfig } from "@/config/payments.server";
import { AdminTable, Pill, Stack } from "@/features/admin/components/admin-ui";
import { requireRole } from "@/features/auth/server/dal";
import { AccountPill, EnvironmentNotice } from "@/features/payments/components/payment-ui";
import { getSettledEarnings, listEarnings } from "@/features/payments/server/queries";
import { settlementStateLabels } from "@/features/payments/types";
import { formatDateTime, formatLkr } from "@/lib/format";
import { parsePageRequest } from "@/lib/pagination";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Earnings") };
}

export default function EarningsPage(props: PageProps<"/[lang]/technician/earnings">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

const tones = { not_ready: "grey", commission_unset: "grey", pending: "orange", settled: "green" } as const;

async function Content({ searchParams }: PageProps<"/[lang]/technician/earnings">) {
  const t = await getT();
  const user = await requireRole(["technician"], { from: "/technician/earnings" });
  const params = await searchParams;
  const page = parsePageRequest(params);
  const failed = (error: unknown) => {
    console.error("[payments] earnings failed", error);
    return null;
  };
  const [result, settled] = await Promise.all([listEarnings(user.uid, page).catch(failed), getSettledEarnings(user.uid).catch(failed)]);
  return (
    <div className="space-y-6">
      <PageHeader
        title={t("Earnings")}
        description={t("Money customers pay online is held by Handy Ceylon. It becomes yours when it's marked settled.")}
      />
      <EnvironmentNotice environment={getPaymentConfig().environment} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.6fr]">
        <StatTile icon={Wallet} tone="leaf" label={t("Your earnings")} value={settled ? formatLkr(settled.technicianShareLkr) : "—"} note={t("Your share of every settled job")} />
        <StatTile icon={CircleCheckBig} tone="primary" label={t("Settled jobs")} value={settled ? settled.jobs : "—"} note={t("Paid by the customer and closed")} />
        <Panel title={t("How settled jobs were shared")} className="sm:max-lg:col-span-2">
          {settled === null ? (
            <SectionError />
          ) : settled.jobs === 0 ? (
            <p className="text-sm text-muted-foreground">{t("Once your first job is settled, you'll see your share and the commission here.")}</p>
          ) : (
            <SplitBar
              label={t("How the money from your settled jobs was shared")}
              parts={[
                { label: t("You"), value: settled.technicianShareLkr, text: formatLkr(settled.technicianShareLkr), tone: "primary" },
                { label: t("Commission"), value: settled.commissionLkr, text: formatLkr(settled.commissionLkr), tone: "urgent" },
              ]}
            />
          )}
        </Panel>
      </div>
      {result === null ? (
        <SectionError>{t("We couldn't load your earnings. Refresh the page to try again.")}</SectionError>
      ) : (
        <>
          <AdminTable
            caption={t("Jobs and settlement")}
            columns={[
              { label: t("Job") },
              { label: t("Customer payment") },
              { label: t("Collected"), className: "text-right" },
              { label: t("Commission"), className: "text-right" },
              { label: t("Your share"), className: "text-right" },
              { label: t("Settlement") },
            ]}
            rows={result.items.map((e) => ({
              key: e.bookingId,
              href: `/technician/jobs/${e.bookingId}`,
              cells: [
                <Stack key="j" main={e.title} sub={t("Updated {updatedAt}", { updatedAt: formatDateTime(new Date(e.updatedAt), t.locale) })} />,
                <AccountPill key="s" status={e.status} />,
                <span key="c" className="tabular-nums">{formatLkr(e.collectedLkr)}</span>,
                <span key="m" className="tabular-nums">{e.position.amounts ? formatLkr(e.position.amounts.commissionLkr) : "—"}</span>,
                <span key="t" className="font-semibold tabular-nums">
                  {e.position.amounts ? formatLkr(e.position.amounts.technicianShareLkr) : "—"}
                </span>,
                <Stack
                  key="p"
                  main={<Pill tone={tones[e.position.state]}>{t(settlementStateLabels[e.position.state])}</Pill>}
                  sub={
                    e.position.state === "settled"
                      ? t("Ref {reference}", { reference: e.reference ?? "" })
                      : e.position.amounts && e.position.amounts.payoutLkr < 0
                        ? t("You owe {payout} commission on cash", { payout: formatLkr(-e.position.amounts.payoutLkr) })
                        : e.position.amounts
                          ? t("{payout} to be paid to you", { payout: formatLkr(e.position.amounts.payoutLkr) })
                          : undefined
                  }
                />,
              ],
            }))}
            empty={{ title: t("Nothing here yet"), description: t("Jobs appear here once a fee or price is agreed.") }}
          />
          <Pager basePath="/technician/earnings" params={params} page={page} result={result} noun={t("jobs")} />
        </>
      )}
    </div>
  );
}
