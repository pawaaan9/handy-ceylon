import Link from "next/link";

import { Panel } from "@/components/app-shell/page-header";
import { SectionError } from "@/components/app-shell/states";
import { FormAlert } from "@/components/forms/form-alert";
import type { Actor } from "@/features/bookings/server/shared";
import { formatDateTime, formatLkr } from "@/lib/format";

import { reportCashAction, requestRefundAction, respondCashAction } from "../server/actions";
import { getPaymentView, type PaymentView } from "../server/queries";
import { paymentPurposeLabels, settlementStateLabels } from "../types";
import { ActionForm } from "@/components/forms/action-form";
import { PayButton } from "./pay-button";
import { AccountPill, EnvironmentNotice, LedgerList, PaymentBreakdown, RefundList } from "./payment-ui";

/** The job's money, with only what this person may do about it. */
export async function PaymentPanel({ viewer, bookingId }: { viewer: Actor; bookingId: string }) {
  let payment: PaymentView | null;
  try {
    payment = await getPaymentView(viewer, bookingId);
  } catch (error) {
    console.error("[payments] panel failed to load", error);
    return (
      <Panel title="Payment">
        <SectionError>Payment details couldn&apos;t load. Refresh to try again.</SectionError>
      </Panel>
    );
  }
  if (!payment) return null;
  return (
    <Panel title="Payment">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <AccountPill status={payment.status} />
          {viewer.role === "admin" ? (
            <Link href={`/admin/payments/${bookingId}`} className="text-sm font-medium text-primary hover:underline">
              Transactions, refunds and settlement
            </Link>
          ) : null}
        </div>
        {payment.online.available || payment.paidOnlineLkr > 0 ? <EnvironmentNotice environment={payment.environment} /> : null}
        <PaymentBreakdown payment={payment} />
        {viewer.role === "customer" ? <CustomerActions payment={payment} /> : null}
        {viewer.role === "technician" ? <TechnicianActions payment={payment} /> : null}
        {payment.refunds.length > 0 ? (
          <div>
            <h3 className="text-sm font-semibold text-foreground">Refunds</h3>
            <RefundList refunds={payment.refunds} />
          </div>
        ) : null}
        {payment.ledger.length > 0 ? (
          <div>
            <h3 className="text-sm font-semibold text-foreground">Transaction history</h3>
            <LedgerList entries={payment.ledger} />
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

function CustomerActions({ payment: p }: { payment: PaymentView }) {
  const { payable, pendingCash } = p;
  if (pendingCash) {
    return (
      <div className="space-y-3 rounded-md border border-urgent/30 bg-urgent-soft p-4">
        <p className="font-semibold text-foreground">Did you pay {formatLkr(pendingCash.amountLkr)} in cash?</p>
        <p className="text-sm text-muted-foreground">Your technician says you did. Only confirm if you handed over the money.</p>
        <div className="flex flex-wrap gap-2">
          <ActionForm
            action={respondCashAction}
            values={{ bookingId: p.bookingId, reportId: pendingCash.id, decision: "confirm" }}
            openLabel="Yes, I paid"
            title="Confirm the cash payment"
            submitLabel={`Confirm ${formatLkr(pendingCash.amountLkr)} in cash`}
            intro="This records the payment. It can't be undone."
          />
          <ActionForm
            action={respondCashAction}
            values={{ bookingId: p.bookingId, reportId: pendingCash.id, decision: "dispute" }}
            fields={[{ name: "note", label: "What happened?", type: "textarea" }]}
            openLabel="That isn't right"
            title={`You didn't pay ${formatLkr(pendingCash.amountLkr)} in cash?`}
            submitLabel="Send"
            tone="outline"
          />
        </div>
      </div>
    );
  }
  return (
    <>
      {payable ? (
        <div className="space-y-3 rounded-md border border-primary/30 bg-brand-soft p-4">
          <div>
            <p className="text-sm text-muted-foreground">{paymentPurposeLabels[payable.purpose]} to pay now</p>
            <p className="text-2xl font-semibold text-foreground tabular-nums">{formatLkr(payable.amountLkr)}</p>
          </div>
          {p.openCheckout?.processing ? (
            <FormAlert tone="info" title="Your payment is being processed">
              Don&apos;t pay again. We&apos;ll update this page when PayHere confirms it.
            </FormAlert>
          ) : !p.online.available ? (
            <p className="text-sm text-muted-foreground">Online payment isn&apos;t available right now. You can pay your technician in cash.</p>
          ) : payable.amountLkr > p.online.maxLkr ? (
            <p className="text-sm text-muted-foreground">
              Online payments are limited to {formatLkr(p.online.maxLkr)}. Pay your technician in cash, or contact Handy Ceylon.
            </p>
          ) : p.needsEmail ? (
            <p className="text-sm text-foreground">
              PayHere sends the receipt by email.{" "}
              <Link href={`/verify-email?next=/customer/bookings/${p.bookingId}`} className="font-medium text-primary underline">
                Add your email address
              </Link>{" "}
              to pay online, or pay your technician in cash.
            </p>
          ) : (
            <>
              {p.openCheckout ? (
                <p className="text-sm text-foreground">
                  You opened the payment page on {formatDateTime(new Date(p.openCheckout.startedAt))}. If you finished paying,{" "}
                  <Link href={`/customer/payments/${p.openCheckout.orderId}`} className="font-medium text-primary underline">
                    check that payment
                  </Link>{" "}
                  before paying again.
                </p>
              ) : null}
              <PayButton bookingId={p.bookingId} amountLkr={payable.amountLkr} />
              <p className="text-sm text-muted-foreground">
                You&apos;ll enter your card details on PayHere&apos;s secure page; Handy Ceylon never sees them. You can also pay your
                technician in cash.
              </p>
            </>
          )}
        </div>
      ) : p.status === "awaiting_completion" ? (
        <p className="text-sm text-muted-foreground">
          Nothing to pay yet. Any visit fee is payable after the inspection, and the rest when the job is complete.
        </p>
      ) : p.status === "refund_due" ? (
        <FormAlert tone="info" title={`${formatLkr(-p.balanceLkr)} is owed back to you`}>
          Handy Ceylon will review and refund it. You&apos;ll be notified.
        </FormAlert>
      ) : null}
      {p.canRequestRefund ? (
        <ActionForm
          action={requestRefundAction}
          values={{ bookingId: p.bookingId }}
          fields={[{ name: "reason", label: "Why are you asking for a refund?", type: "textarea" }]}
          openLabel="Request a refund"
          submitLabel="Send request"
          intro="Handy Ceylon reviews every request. This covers online payments; settle cash with your technician."
          tone="outline"
        />
      ) : null}
    </>
  );
}

function TechnicianActions({ payment: p }: { payment: PaymentView }) {
  return (
    <>
      {p.pendingCash ? (
        <div className="space-y-3 rounded-md border p-4">
          <p className="text-sm text-foreground">
            You reported {formatLkr(p.pendingCash.amountLkr)} in cash. It counts once the customer confirms.
          </p>
          <ActionForm
            action={respondCashAction}
            values={{ bookingId: p.bookingId, reportId: p.pendingCash.id, decision: "withdraw" }}
            openLabel="Take this back"
            title="Take back the cash report"
            submitLabel="Remove cash report"
            tone="outline"
          />
        </div>
      ) : p.payable ? (
        <ActionForm
          action={reportCashAction}
          values={{ bookingId: p.bookingId }}
          fields={[
            { name: "amountLkr", label: "Cash received (LKR)", type: "rupees", defaultValue: String(p.payable.amountLkr) },
          ]}
          openLabel="I was paid in cash"
          title="Report a cash payment"
          submitLabel="Report cash payment"
          intro={`Up to ${formatLkr(p.payable.amountLkr)} is payable now. The customer has to confirm it.`}
          tone="outline"
        />
      ) : null}
      <SettlementSummary payment={p} />
    </>
  );
}

export function SettlementSummary({ payment: p }: { payment: PaymentView }) {
  if (!p.settlement) return null;
  const { state, amounts, reference } = p.settlement;
  return (
    <div className="rounded-md border p-4 text-sm">
      <div className="flex justify-between gap-4 font-semibold text-foreground">
        <span>Technician&apos;s share</span>
        <span>{settlementStateLabels[state]}</span>
      </div>
      {amounts ? (
        <dl className="mt-2 space-y-1 text-muted-foreground">
          {[
            ["Collected from the customer", amounts.collectedLkr],
            ["Handy Ceylon commission", amounts.commissionLkr],
            ["Technician's share", amounts.technicianShareLkr],
            [
              amounts.payoutLkr >= 0
                ? state === "settled" ? "Paid to the technician" : "Handy Ceylon to pay"
                : state === "settled" ? "Commission received on cash" : "Commission owed on cash",
              Math.abs(amounts.payoutLkr),
            ],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4">
              <dt>{label}</dt>
              <dd className="tabular-nums">{formatLkr(value as number)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-1 text-muted-foreground">
          {state === "commission_unset"
            ? "The share can't be worked out until Handy Ceylon sets its commission."
            : "Worked out once the customer has paid in full and nothing is in dispute."}
        </p>
      )}
      {reference ? <p className="mt-2 break-all text-muted-foreground">Reference: {reference}</p> : null}
      {p.settlement.changedSince ? (
        <p className="mt-2 text-destructive">A refund or reversal happened after this was settled.</p>
      ) : null}
    </div>
  );
}
