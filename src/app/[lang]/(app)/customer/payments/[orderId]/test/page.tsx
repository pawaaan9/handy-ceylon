import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { getPaymentConfig } from "@/config/payments.server";
import { requireRole } from "@/features/auth/server/dal";
import { EnvironmentNotice } from "@/features/payments/components/payment-ui";
import { TestCheckout } from "@/features/payments/components/test-checkout";
import { orderIdSchema } from "@/features/payments/schemas";
import { getOwnAttempt } from "@/features/payments/server/queries";
import { formatLkr } from "@/lib/format";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Test payment") };
}

export default function TestCheckoutPage(props: PageProps<"/[lang]/customer/payments/[orderId]/test">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

/** Stands in for PayHere's page in test mode. Doesn't exist in any other mode. */
async function Content({ params }: PageProps<"/[lang]/customer/payments/[orderId]/test">) {
  const t = await getT();
  const { orderId } = await params;
  const user = await requireRole(["customer"], { from: `/customer/payments/${orderId}/test` });
  const config = getPaymentConfig();
  const id = orderIdSchema.safeParse(orderId);
  const attempt = config.mode === "test" && config.enabled && id.success ? await getOwnAttempt(user.uid, id.data) : null;
  if (!attempt || attempt.environment !== "test") notFound();
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title={t("Test payment page")} />
      <EnvironmentNotice environment="test" />
      <Panel title={formatLkr(attempt.amountLkr)} description={t("{title} · Order {id}", { title: attempt.title, id: attempt.id })}>
        <TestCheckout orderId={attempt.id} />
      </Panel>
    </div>
  );
}
