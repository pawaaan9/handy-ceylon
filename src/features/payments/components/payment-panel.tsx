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
import { getT } from "@/i18n/server";
import { useT } from "#i18n";
import { PayButton } from "./pay-button";
import { AccountPill, EnvironmentNotice, LedgerList, PaymentBreakdown, RefundList } from "./payment-ui";

/** The job's money, with only what this person may do about it. */
export async function PaymentPanel({ viewer, bookingId }: { viewer: Actor; bookingId: string }) {
  const t = await getT();
  let payment: PaymentView | null;
  try {
    payment = await getPaymentView(viewer, bookingId);
  } catch (error) {
    console.error("[payments] panel failed to load", error);
    return (
      <Panel title={t("Payment")}>
        <SectionError>{t("Payment details couldn't load. Refresh to try again.")}</SectionError>
      </Panel>
    );
  }
  if (!payment) return null;
  return (
    <Panel title={t("Payment")}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <AccountPill status={payment.status} />
          {viewer.role === "admin" ? (
            <Link href={`/admin/payments/${bookingId}`} className="text-sm font-medium text-primary hover:underline">
              {t("Transactions, refunds and settlement")}
            </Link>
          ) : null}
        </div>
        {payment.online.available || payment.paidOnlineLkr > 0 ? <EnvironmentNotice environment={payment.environment} /> : null}
        <PaymentBreakdown payment={payment} />
        {viewer.role === "customer" ? <CustomerActions payment={payment} /> : null}
        {viewer.role === "technician" ? <TechnicianActions payment={payment} /> : null}
        {payment.refunds.length > 0 ? (
          <div>
            <h3 className="text-sm font-semibold text-foreground">{t("Refunds")}</h3>
            <RefundList refunds={payment.refunds} />
          </div>
        ) : null}
        {payment.ledger.length > 0 ? (
          <div>
            <h3 className="text-sm font-semibold text-foreground">{t("Transaction history")}</h3>
            <LedgerList entries={payment.ledger} />
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

function CustomerActions({ payment: p }: { payment: PaymentView }) {
  const t = useT();
  const { payable, pendingCash } = p;
  if (pendingCash) {
    return (
      <div className="space-y-3 rounded-md border border-urgent/30 bg-urgent-soft p-4">
        <p className="font-semibold text-foreground">{t("Did you pay {amount} in cash?", { amount: formatLkr(pendingCash.amountLkr) })}</p>
        <p className="text-sm text-muted-foreground">{t("Your technician says you did. Only confirm if you handed over the money.")}</p>
        <div className="flex flex-wrap gap-2">
          <ActionForm
            action={respondCashAction}
            values={{ bookingId: p.bookingId, reportId: pendingCash.id, decision: "confirm" }}
            openLabel={t("Yes, I paid")}
            title={t("Confirm the cash payment")}
            submitLabel={t("Confirm {amount} in cash", { amount: formatLkr(pendingCash.amountLkr) })}
            intro={t("This records the payment. It can't be undone.")}
          />
          <ActionForm
            action={respondCashAction}
            values={{ bookingId: p.bookingId, reportId: pendingCash.id, decision: "dispute" }}
            fields={[{ name: "note", label: t("What happened?"), type: "textarea" }]}
            openLabel={t("That isn't right")}
            title={t("You didn't pay {amount} in cash?", { amount: formatLkr(pendingCash.amountLkr) })}
            submitLabel={t("Send")}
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
            <p className="text-sm text-muted-foreground">{t("{paymentPurpose} to pay now", { paymentPurpose: t(paymentPurposeLabels[payable.purpose]) })}</p>
            <p className="text-2xl font-semibold text-foreground tabular-nums">{formatLkr(payable.amountLkr)}</p>
          </div>
          {p.openCheckout?.processing ? (
            <FormAlert tone="info" title={t("Your payment is being processed")}>
              {t("Don't pay again. We'll update this page when PayHere confirms it.")}
            </FormAlert>
          ) : !p.online.available ? (
            <p className="text-sm text-muted-foreground">{t("Online payment isn't available right now. You can pay your technician in cash.")}</p>
          ) : payable.amountLkr > p.online.maxLkr ? (
            <p className="text-sm text-muted-foreground">
              {t("Online payments are limited to {max}. Pay your technician in cash, or contact Handy Ceylon.", { max: formatLkr(p.online.maxLkr) })}
            </p>
          ) : p.needsEmail ? (
            <p className="text-sm text-foreground">
              {t.rich("PayHere sends the receipt by email. <a>Add your email address</a> to pay online, or pay your technician in cash.", { a: (text) => <Link href={`/verify-email?next=/customer/bookings/${p.bookingId}`} className="font-medium text-primary underline">{text}</Link> })}
            </p>
          ) : (
            <>
              {p.openCheckout ? (
                <p className="text-sm text-foreground">
                  {t.rich("You opened the payment page on {startedAt}. If you finished paying, <a>check that payment</a> before paying again.", { a: (text) => <Link href={`/customer/payments/${p.openCheckout?.orderId}`} className="font-medium text-primary underline">{text}</Link> }, { startedAt: formatDateTime(new Date(p.openCheckout.startedAt), t.locale) })}
                </p>
              ) : null}
              <PayButton bookingId={p.bookingId} amountLkr={payable.amountLkr} />
              <p className="text-sm text-muted-foreground">
                {t("You'll enter your card details on PayHere's secure page; Handy Ceylon never sees them. You can also pay your technician in cash.")}
              </p>
            </>
          )}
        </div>
      ) : p.status === "awaiting_completion" ? (
        <p className="text-sm text-muted-foreground">
          {t("Nothing to pay yet. Any visit fee is payable after the inspection, and the rest when the job is complete.")}
        </p>
      ) : p.status === "refund_due" ? (
        <FormAlert tone="info" title={t("{balance} is owed back to you", { balance: formatLkr(-p.balanceLkr) })}>
          {t("Handy Ceylon will review and refund it. You'll be notified.")}
        </FormAlert>
      ) : null}
      {p.canRequestRefund ? (
        <ActionForm
          action={requestRefundAction}
          values={{ bookingId: p.bookingId }}
          fields={[{ name: "reason", label: t("Why are you asking for a refund?"), type: "textarea" }]}
          openLabel={t("Request a refund")}
          submitLabel={t("Send request")}
          intro={t("Handy Ceylon reviews every request. This covers online payments; settle cash with your technician.")}
          tone="outline"
        />
      ) : null}
    </>
  );
}

function TechnicianActions({ payment: p }: { payment: PaymentView }) {
  const t = useT();
  return (
    <>
      {p.pendingCash ? (
        <div className="space-y-3 rounded-md border p-4">
          <p className="text-sm text-foreground">
            {t("You reported {amount} in cash. It counts once the customer confirms.", { amount: formatLkr(p.pendingCash.amountLkr) })}
          </p>
          <ActionForm
            action={respondCashAction}
            values={{ bookingId: p.bookingId, reportId: p.pendingCash.id, decision: "withdraw" }}
            openLabel={t("Take this back")}
            title={t("Take back the cash report")}
            submitLabel={t("Remove cash report")}
            tone="outline"
          />
        </div>
      ) : p.payable ? (
        <ActionForm
          action={reportCashAction}
          values={{ bookingId: p.bookingId }}
          fields={[
            { name: "amountLkr", label: t("Cash received (LKR)"), type: "rupees", defaultValue: String(p.payable.amountLkr) },
          ]}
          openLabel={t("I was paid in cash")}
          title={t("Report a cash payment")}
          submitLabel={t("Report cash payment")}
          intro={t("Up to {amount} is payable now. The customer has to confirm it.", { amount: formatLkr(p.payable.amountLkr) })}
          tone="outline"
        />
      ) : null}
      <SettlementSummary payment={p} />
    </>
  );
}

export function SettlementSummary({ payment: p }: { payment: PaymentView }) {
  const t = useT();
  if (!p.settlement) return null;
  const { state, amounts, reference } = p.settlement;
  return (
    <div className="rounded-md border p-4 text-sm">
      <div className="flex justify-between gap-4 font-semibold text-foreground">
        <span>{t("Technician's share")}</span>
        <span>{t(settlementStateLabels[state])}</span>
      </div>
      {amounts ? (
        <dl className="mt-2 space-y-1 text-muted-foreground">
          {[
            [t("Collected from the customer"), amounts.collectedLkr],
            [t("Handy Ceylon commission"), amounts.commissionLkr],
            [t("Technician's share"), amounts.technicianShareLkr],
            [
              amounts.payoutLkr >= 0
                ? state === "settled" ? t("Paid to the technician") : t("Handy Ceylon to pay")
                : state === "settled" ? t("Commission received on cash") : t("Commission owed on cash"),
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
            ? t("The share can't be worked out until Handy Ceylon sets its commission.")
            : t("Worked out once the customer has paid in full and nothing is in dispute.")}
        </p>
      )}
      {reference ? <p className="mt-2 break-all text-muted-foreground">{t("Reference: {reference}", { reference })}</p> : null}
      {p.settlement.changedSince ? (
        <p className="mt-2 text-destructive">{t("A refund or reversal happened after this was settled.")}</p>
      ) : null}
    </div>
  );
}
