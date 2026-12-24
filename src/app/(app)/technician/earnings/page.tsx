import { Wallet } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { Pager, SectionError } from "@/components/app-shell/states";
import { getPaymentConfig } from "@/config/payments.server";
import { AdminTable, Pill, Stack } from "@/features/admin/components/admin-ui";
import { requireRole } from "@/features/auth/server/dal";
import { AccountPill, EnvironmentNotice } from "@/features/payments/components/payment-ui";
import { listEarnings } from "@/features/payments/server/queries";
import { settlementStateLabels } from "@/features/payments/types";
import { formatDateTime, formatLkr } from "@/lib/format";
import { parsePageRequest } from "@/lib/pagination";

export const metadata: Metadata = { title: "Earnings" };

export default function EarningsPage(props: PageProps<"/technician/earnings">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

const tones = { not_ready: "grey", commission_unset: "grey", pending: "orange", settled: "green" } as const;

async function Content({ searchParams }: PageProps<"/technician/earnings">) {
  const user = await requireRole(["technician"], { from: "/technician/earnings" });
  const params = await searchParams;
  const page = parsePageRequest(params);
  const result = await listEarnings(user.uid, page).catch((error) => {
    console.error("[payments] earnings failed", error);
    return null;
  });
  return (
    <div className="space-y-6">
      <PageHeader
        title="Earnings"
        description={
          <span className="inline-flex items-center gap-2">
            <Wallet className="size-4 shrink-0" aria-hidden="true" />
            Money customers pay online is held by Handy Ceylon. It becomes yours when it&apos;s marked settled.
          </span>
        }
      />
      <EnvironmentNotice environment={getPaymentConfig().environment} />
      {result === null ? (
        <SectionError>We couldn&apos;t load your earnings. Refresh the page to try again.</SectionError>
      ) : (
        <>
          <AdminTable
            caption="Jobs and settlement"
            columns={[
              { label: "Job" },
              { label: "Customer payment" },
              { label: "Collected", className: "text-right" },
              { label: "Commission", className: "text-right" },
              { label: "Your share", className: "text-right" },
              { label: "Settlement" },
            ]}
            rows={result.items.map((e) => ({
              key: e.bookingId,
              href: `/technician/jobs/${e.bookingId}`,
              cells: [
                <Stack key="j" main={e.title} sub={`Updated ${formatDateTime(new Date(e.updatedAt))}`} />,
                <AccountPill key="s" status={e.status} />,
                <span key="c" className="tabular-nums">{formatLkr(e.collectedLkr)}</span>,
                <span key="m" className="tabular-nums">{e.position.amounts ? formatLkr(e.position.amounts.commissionLkr) : "—"}</span>,
                <span key="t" className="font-semibold tabular-nums">
                  {e.position.amounts ? formatLkr(e.position.amounts.technicianShareLkr) : "—"}
                </span>,
                <Stack
                  key="p"
                  main={<Pill tone={tones[e.position.state]}>{settlementStateLabels[e.position.state]}</Pill>}
                  sub={
                    e.position.state === "settled"
                      ? `Ref ${e.reference}`
                      : e.position.amounts && e.position.amounts.payoutLkr < 0
                        ? `You owe ${formatLkr(-e.position.amounts.payoutLkr)} commission on cash`
                        : e.position.amounts
                          ? `${formatLkr(e.position.amounts.payoutLkr)} to be paid to you`
                          : undefined
                  }
                />,
              ],
            }))}
            empty={{ title: "Nothing here yet", description: "Jobs appear here once a fee or price is agreed." }}
          />
          <Pager basePath="/technician/earnings" params={params} page={page} result={result} noun="jobs" />
        </>
      )}
    </div>
  );
}
