import type { Metadata } from "next";
import { Suspense } from "react";

import { StatTile } from "@/components/app-shell/dashboard-kit";
import { FilterChips } from "@/components/app-shell/filter-chips";
import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { Pager, SectionError } from "@/components/app-shell/states";
import { AdminTable, Pill, Stack } from "@/features/admin/components/admin-ui";
import { listPaymentsPage, paymentStatuses, summarizePayments } from "@/features/admin/server/queries";
import { requireRole } from "@/features/auth/server/dal";
import { formatDateTime, formatLkr } from "@/lib/format";
import { parsePageRequest } from "@/lib/pagination";

export const metadata: Metadata = { title: "Payments" };

export default function AdminPaymentsPage(props: PageProps<"/admin/payments">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

const tones = { due: "orange", awaiting_completion: "blue", void: "grey" } as const;
const labels = { due: "Due", awaiting_completion: "Job in progress", void: "Nothing owed" } as const;

async function Content({ searchParams }: PageProps<"/admin/payments">) {
  const user = await requireRole(["admin"], { from: "/admin/payments" });
  const params = await searchParams;
  const status = paymentStatuses.find((s) => s === params.status) ?? null;
  const page = parsePageRequest(params);
  const [result, summary] = await Promise.all([
    listPaymentsPage(user, status, page).catch((error) => {
      console.error("[admin] payment list failed", error);
      return null;
    }),
    summarizePayments(user).catch(() => null),
  ]);
  const total = summary ? paymentStatuses.reduce((n, s) => n + summary[s].count, 0) : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payments"
        description="What each job owes, kept in step with the booking. Payments are settled directly between customer and technician until online payments arrive."
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <StatTile label="Due now" value={summary ? formatLkr(summary.due.totalLkr) : "—"} tone="urgent" />
        <StatTile
          label="Expected from jobs in progress"
          value={summary ? formatLkr(summary.awaiting_completion.totalLkr) : "—"}
          tone="primary"
        />
      </div>
      <FilterChips
        label="Filter payments"
        basePath="/admin/payments"
        params={params}
        param="status"
        current={status ?? "all"}
        options={[
          { value: "all", label: "All", count: total },
          ...paymentStatuses.map((s) => ({ value: s, label: labels[s], count: summary?.[s].count })),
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
              { label: "Visit fee", className: "text-right" },
              { label: "Repairs", className: "text-right" },
              { label: "Total", className: "text-right" },
              { label: "Status" },
              { label: "Updated" },
            ]}
            rows={result.items.map((p) => ({
              key: p.bookingId,
              href: `/admin/jobs/${p.bookingId}`,
              cells: [
                <Stack key="j" main="View job" sub={p.bookingId} />,
                p.customerName,
                p.technicianName,
                <span key="v" className="tabular-nums">{formatLkr(p.visitFeeLkr)}</span>,
                <span key="r" className="tabular-nums">{formatLkr(p.repairChargesLkr)}</span>,
                <span key="t" className="font-semibold tabular-nums">{formatLkr(p.totalDueLkr)}</span>,
                <Pill key="s" tone={tones[p.status]}>{labels[p.status]}</Pill>,
                p.updatedAt ? formatDateTime(new Date(p.updatedAt)) : "—",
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
