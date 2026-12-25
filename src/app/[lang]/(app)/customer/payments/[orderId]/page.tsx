import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/features/auth/server/dal";
import { AttemptPill, EnvironmentNotice } from "@/features/payments/components/payment-ui";
import { PaymentWatcher } from "@/features/payments/components/payment-watcher";
import { orderIdSchema } from "@/features/payments/schemas";
import { getOwnAttempt } from "@/features/payments/server/queries";
import { paymentPurposeLabels, type AttemptStatus } from "@/features/payments/types";
import { formatDateTime, formatLkr } from "@/lib/format";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Payment") };
}

export default function PaymentPage(props: PageProps<"/[lang]/customer/payments/[orderId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

const messages: Record<Exclude<AttemptStatus, "pending">, { tone: "success" | "error" | "info"; title: string; body: string }> = {
  successful: { tone: "success", title: "Payment confirmed", body: "PayHere confirmed your payment. It's on your booking." },
  failed: { tone: "error", title: "The payment didn't go through", body: "You can try again from your booking, with another card if needed." },
  cancelled: { tone: "info", title: "This payment was cancelled", body: "You can start again from your booking." },
  partially_refunded: { tone: "info", title: "Partly refunded", body: "Your bank may take several days to show the refund." },
  refunded: { tone: "info", title: "Refunded", body: "Your bank may take several days to show the refund." },
  charged_back: { tone: "error", title: "Reversed by your bank", body: "Your bank reversed this payment. Contact Handy Ceylon if you didn't ask for that." },
};

/**
 * Where PayHere sends the customer back. Arriving here proves nothing: the
 * page only shows the status saved from PayHere's verified confirmation.
 */
async function Content({ params, searchParams }: PageProps<"/[lang]/customer/payments/[orderId]">) {
  const t = await getT();
  const { orderId } = await params;
  const user = await requireRole(["customer"], { from: `/customer/payments/${orderId}` });
  const id = orderIdSchema.safeParse(orderId);
  const attempt = id.success ? await getOwnAttempt(user.uid, id.data) : null;
  if (!attempt) notFound();
  const left = (await searchParams).left === "1";
  const message = attempt.status === "pending" ? null : messages[attempt.status];

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link href="/customer/payments" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />{" "}{t("All payments")}
      </Link>
      <PageHeader title={t("Payment")} />
      <EnvironmentNotice environment={attempt.environment} />
      {message ? (
        <FormAlert tone={message.tone} title={message.title}>{message.body}</FormAlert>
      ) : (
        <Panel title={left && !attempt.providerPending ? t("Payment not finished") : t("Waiting for PayHere to confirm")}>
          <div className="space-y-4 text-sm text-muted-foreground">
            {left && !attempt.providerPending ? (
              <p>{t("You left the payment page. If you didn't pay, go back to your booking and try again.")}</p>
            ) : (
              <p>{t("If you've paid, don't pay again. This usually takes a few seconds, and this page updates by itself.")}</p>
            )}
            <PaymentWatcher orderId={attempt.id} />
          </div>
        </Panel>
      )}
      <Panel>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          {[
            [t("Job"), attempt.title],
            [t("For"), t(paymentPurposeLabels[attempt.purpose])],
            [t("Amount"), formatLkr(attempt.amountLkr)],
            [t("Status"), <AttemptPill key="s" status={attempt.status} />],
            [t("Started"), formatDateTime(new Date(attempt.createdAt), t.locale)],
            ...(attempt.refundedLkr > 0 ? [[t("Refunded"), formatLkr(attempt.refundedLkr)]] : []),
            [t("Order number"), attempt.id],
            ...(attempt.providerPaymentId ? [[t("PayHere reference"), attempt.providerPaymentId]] : []),
          ].map(([label, value]) => (
            <div key={String(label)}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="mt-0.5 font-medium break-all text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
      </Panel>
      <Button asChild size="lg">
        <Link href={`/customer/bookings/${attempt.bookingId}`}>{t("Go to the booking")}</Link>
      </Button>
    </div>
  );
}
