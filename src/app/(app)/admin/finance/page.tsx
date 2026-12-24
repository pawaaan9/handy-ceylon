import type { Metadata } from "next";
import { Suspense } from "react";

import { FilterChips } from "@/components/app-shell/filter-chips";
import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { Pager } from "@/components/app-shell/states";
import { FormAlert } from "@/components/forms/form-alert";
import { paymentEnvironment } from "@/config/payments.server";
import { DateRangeFilter } from "@/features/admin/components/date-range-filter";
import { ExportForm } from "@/features/admin/components/export-form";
import { CustomerMoney, EarnedMoney, TransactionTable } from "@/features/admin/components/finance-ui";
import { LoadedSection } from "@/features/admin/components/metrics";
import { SearchForm } from "@/features/admin/components/search-form";
import { findTransactions, getFinanceSummary, listTransactionsPage } from "@/features/admin/server/finance";
import { requireRole } from "@/features/auth/server/dal";
import { EnvironmentNotice } from "@/features/payments/components/payment-ui";
import { ledgerTypeLabels, ledgerTypes } from "@/features/payments/types";
import { parseDateRange, rangeText } from "@/lib/date-range";
import { formatLkr } from "@/lib/format";
import { parsePageRequest } from "@/lib/pagination";

export const metadata: Metadata = { title: "Finance" };

export default function AdminFinancePage(props: PageProps<"/admin/finance">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

const basePath = "/admin/finance";
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || null;

async function Content({ searchParams }: PageProps<"/admin/finance">) {
  const user = await requireRole(["admin"], { from: basePath });
  const params = await searchParams;
  const range = parseDateRange(params);
  const type = ledgerTypes.find((t) => t === params.type) ?? null;
  const reference = one(params.reference)?.slice(0, 100) ?? null;
  const page = parsePageRequest(params);
  // Only filters that were understood go back into links.
  const dates: Record<string, string> = range.preset === "custom" ? { from: range.from, to: range.to } : { range: range.preset };
  const filters = { ...dates, ...(type ? { type } : {}) };

  return (
    <div className="space-y-6">
      <PageHeader title="Finance" description="What customers paid, what went back, and who earned what." />
      <EnvironmentNotice environment={paymentEnvironment()} />
      <DateRangeFilter basePath={basePath} range={range} keep={{ type }} />

      <LoadedSection name="finance summary" load={() => getFinanceSummary(user, range)}>
        {(summary) => (
          <div className="space-y-5">
            <div className="grid gap-5 lg:grid-cols-2">
              <Panel title="Customer payments" description="Money that moved between these dates. This is not Handy Ceylon's income.">
                <CustomerMoney summary={summary} />
              </Panel>
              <Panel title="Revenue and earnings" description="Counted when a job is settled, because only then is the split final.">
                <EarnedMoney summary={summary} />
              </Panel>
            </div>
            {summary.unsettledLkr !== 0 ? (
              <FormAlert tone="info">
                {formatLkr(summary.unsettledLkr)} of the net customer payments is for jobs that aren&apos;t settled yet, so it isn&apos;t anyone&apos;s earnings so far.
              </FormAlert>
            ) : null}
            {summary.lateReturnsLkr > 0 ? (
              <FormAlert tone="info">
                {formatLkr(summary.lateReturnsLkr)} went back to customers after their job was settled. It is not taken off the platform revenue above.
              </FormAlert>
            ) : null}
            <p className="text-sm text-muted-foreground">
              Profit isn&apos;t shown: payment fees, salaries, tax and other costs aren&apos;t recorded here. Figures come from the transaction history, which can be added to but never edited.
            </p>
          </div>
        )}
      </LoadedSection>

      <Panel title="Export a report">
        <ExportForm key={`${range.from}${range.to}`} from={range.from} to={range.to} dates={rangeText(range)} />
      </Panel>

      <section className="space-y-4" aria-labelledby="transactions">
        <h2 id="transactions" className="text-base font-semibold text-foreground">
          Transactions
        </h2>
        <SearchForm action={basePath} name="reference" label="Find by reference" placeholder="Payment, refund or bank reference" value={reference} keep={filters} />
        {reference ? (
          <LoadedSection name="transaction search" load={() => findTransactions(user, reference)}>
            {(rows) => (
              <TransactionTable rows={rows} empty={{ title: "No transaction has that reference", description: "Enter the whole reference exactly as it was given. Dates don't limit this search." }} />
            )}
          </LoadedSection>
        ) : (
          <>
            <FilterChips
              label="Filter transactions"
              basePath={basePath}
              params={filters}
              param="type"
              current={type ?? "all"}
              options={[{ value: "all", label: "All" }, ...ledgerTypes.map((t) => ({ value: t, label: ledgerTypeLabels[t] }))]}
            />
            <LoadedSection name="transactions" load={() => listTransactionsPage(user, { range, type }, page)}>
              {(result) => (
                <div className="space-y-4">
                  <TransactionTable rows={result.items} empty={{ title: "No transactions here", description: "Nothing of this kind was recorded between these dates." }} />
                  <Pager basePath={basePath} params={filters} page={page} result={result} noun="transactions" />
                </div>
              )}
            </LoadedSection>
          </>
        )}
      </section>
    </div>
  );
}
