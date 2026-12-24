import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/features/auth/server/dal";
import { AttemptPill, EnvironmentNotice } from "@/features/payments/components/payment-ui";
import { PaymentWatcher } from "@/features/payments/components/payment-watcher";
import { orderIdSchema } from "@/features/payments/schemas";
import { getOwnAttempt } from "@/features/payments/server/queries";
import { paymentPurposeLabels, type AttemptStatus } from "@/features/payments/types";
import { formatDateTime, formatLkr } from "@/lib/format";

export const metadata: Metadata = { title: "Payment" };

export default function PaymentPage(props: PageProps<"/customer/payments/[orderId]">) {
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
async function Content({ params, searchParams }: PageProps<"/customer/payments/[orderId]">) {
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
        <ArrowLeft className="size-4" aria-hidden="true" /> All payments
      </Link>
      <h1 className="text-2xl font-bold text-foreground sm:text-3xl">Payment</h1>
      <EnvironmentNotice environment={attempt.environment} />
      {message ? (
        <FormAlert tone={message.tone} title={message.title}>{message.body}</FormAlert>
      ) : (
        <Panel title={left && !attempt.providerPending ? "Payment not finished" : "Waiting for PayHere to confirm"}>
          <div className="space-y-4 text-sm text-muted-foreground">
            {left && !attempt.providerPending ? (
              <p>You left the payment page. If you didn&apos;t pay, go back to your booking and try again.</p>
            ) : (
              <p>If you&apos;ve paid, don&apos;t pay again. This usually takes a few seconds, and this page updates by itself.</p>
            )}
            <PaymentWatcher orderId={attempt.id} />
          </div>
        </Panel>
      )}
      <Panel>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          {[
            ["Job", attempt.title],
            ["For", paymentPurposeLabels[attempt.purpose]],
            ["Amount", formatLkr(attempt.amountLkr)],
            ["Status", <AttemptPill key="s" status={attempt.status} />],
            ["Started", formatDateTime(new Date(attempt.createdAt))],
            ...(attempt.refundedLkr > 0 ? [["Refunded", formatLkr(attempt.refundedLkr)]] : []),
            ["Order number", attempt.id],
            ...(attempt.providerPaymentId ? [["PayHere reference", attempt.providerPaymentId]] : []),
          ].map(([label, value]) => (
            <div key={String(label)}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="mt-0.5 font-medium break-all text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
      </Panel>
      <Button asChild size="lg">
        <Link href={`/customer/bookings/${attempt.bookingId}`}>Go to the booking</Link>
      </Button>
    </div>
  );
}
