import { Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { EmptyState, Pager, SectionError } from "@/components/app-shell/states";
import { requireRole } from "@/features/auth/server/dal";
import { AttemptPill } from "@/features/payments/components/payment-ui";
import { listOwnAttempts } from "@/features/payments/server/queries";
import { paymentPurposeLabels } from "@/features/payments/types";
import { formatDateTime, formatLkr } from "@/lib/format";
import { parsePageRequest } from "@/lib/pagination";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Payments") };
}

export default function CustomerPaymentsPage(props: PageProps<"/[lang]/customer/payments">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/[lang]/customer/payments">) {
  const t = await getT();
  const user = await requireRole(["customer"], { from: "/customer/payments" });
  const params = await searchParams;
  const page = parsePageRequest(params);
  const result = await listOwnAttempts(user.uid, page).catch((error) => {
    console.error("[payments] customer list failed", error);
    return null;
  });
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title={t("Payments")} description={t("Your online payments, newest first. Cash payments are shown on each booking.")} />
      {result === null ? (
        <SectionError>{t("We couldn't load your payments. Refresh the page to try again.")}</SectionError>
      ) : result.items.length === 0 ? (
        <EmptyState icon={Wallet} title={t("No online payments yet")}>
          <p>{t("When something is payable, you'll find a Pay button on the booking.")}</p>
          <Link href="/customer/bookings" className="mt-2 inline-block font-medium text-primary hover:underline">
            {t("See your bookings")}
          </Link>
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {result.items.map((a) => (
            <li key={a.id}>
              <Link
                href={`/customer/payments/${a.id}`}
                className="flex flex-wrap items-start justify-between gap-3 rounded-lg border bg-card p-4 transition-colors hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none sm:p-5"
              >
                <div className="min-w-0">
                  <p className="font-semibold break-words text-foreground">{a.title}</p>
                  <p className="text-sm text-muted-foreground">
                    {t(paymentPurposeLabels[a.purpose])} · {formatDateTime(new Date(a.createdAt), t.locale)}
                    {a.environment !== "live" ? t(" · {environment} payment, no real money", { environment: a.environment }) : ""}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold tabular-nums">{formatLkr(a.amountLkr)}</span>
                  <AttemptPill status={a.status} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {result ? <Pager basePath="/customer/payments" params={params} page={page} result={result} noun={t("payments")} /> : null}
    </div>
  );
}
