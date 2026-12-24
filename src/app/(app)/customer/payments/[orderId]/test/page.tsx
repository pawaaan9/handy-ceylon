import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { getPaymentConfig } from "@/config/payments.server";
import { requireRole } from "@/features/auth/server/dal";
import { EnvironmentNotice } from "@/features/payments/components/payment-ui";
import { TestCheckout } from "@/features/payments/components/test-checkout";
import { orderIdSchema } from "@/features/payments/schemas";
import { getOwnAttempt } from "@/features/payments/server/queries";
import { formatLkr } from "@/lib/format";

export const metadata: Metadata = { title: "Test payment" };

export default function TestCheckoutPage(props: PageProps<"/customer/payments/[orderId]/test">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

/** Stands in for PayHere's page in test mode. Doesn't exist in any other mode. */
async function Content({ params }: PageProps<"/customer/payments/[orderId]/test">) {
  const { orderId } = await params;
  const user = await requireRole(["customer"], { from: `/customer/payments/${orderId}/test` });
  const config = getPaymentConfig();
  const id = orderIdSchema.safeParse(orderId);
  const attempt = config.mode === "test" && config.enabled && id.success ? await getOwnAttempt(user.uid, id.data) : null;
  if (!attempt || attempt.environment !== "test") notFound();
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold text-foreground sm:text-3xl">Test payment page</h1>
      <EnvironmentNotice environment="test" />
      <Panel title={formatLkr(attempt.amountLkr)} description={`${attempt.title} · Order ${attempt.id}`}>
        <TestCheckout orderId={attempt.id} />
      </Panel>
    </div>
  );
}
