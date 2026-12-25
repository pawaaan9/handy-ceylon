import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { FormAlert } from "@/components/forms/form-alert";
import { SectionError } from "@/components/app-shell/states";
import { AdminTable, Stack } from "@/features/admin/components/admin-ui";
import { AuditList } from "@/features/admin/components/audit-list";
import { listAuditFor } from "@/features/admin/server/audit";
import { requireRole } from "@/features/auth/server/dal";
import { bookingIdSchema } from "@/features/bookings/schemas";
import { ActionForm } from "@/components/forms/action-form";
import { SettlementSummary } from "@/features/payments/components/payment-panel";
import { AccountPill, AttemptPill, EnvironmentNotice, LedgerList, PaymentBreakdown, RefundPill } from "@/features/payments/components/payment-ui";
import {
  issueRefundAction,
  lookupPaymentAction,
  recordSettlementAction,
  reducePriceAction,
  rejectRefundAction,
  resolveRefundAction,
  resolveReviewAction,
} from "@/features/payments/server/actions";
import { getAdminPaymentRecords, getPaymentView, type AttemptView, type RefundView } from "@/features/payments/server/queries";
import { paymentPurposeLabels } from "@/features/payments/types";
import { CaseStatusBadge, caseTopic } from "@/features/support/components/case-ui";
import { listBookingCases } from "@/features/support/server/admin";
import { formatDateTime, formatLkr } from "@/lib/format";
import { getT } from "@/i18n/server";
import { useT } from "#i18n";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Payment") };
}

export default function AdminPaymentPage(props: PageProps<"/[lang]/admin/payments/[bookingId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

const refundable = (a: AttemptView) =>
  a.status === "successful" || a.status === "partially_refunded" ? a.amountLkr - a.refundedLkr - a.refundReservedLkr : 0;

async function Content({ params, searchParams }: PageProps<"/[lang]/admin/payments/[bookingId]">) {
  const t = await getT();
  const [{ bookingId }, query] = await Promise.all([params, searchParams]);
  const user = await requireRole(["admin"], { from: `/admin/payments/${bookingId}` });
  const id = bookingIdSchema.safeParse(bookingId);
  const payment = id.success ? await getPaymentView({ uid: user.uid, role: "admin" }, id.data) : null;
  if (!payment) notFound();
  const [{ attempts, events }, cases, history] = await Promise.all([
    getAdminPaymentRecords(user, payment.bookingId),
    listBookingCases(user, payment.bookingId),
    listAuditFor(user, payment.bookingId).catch((error) => {
      console.error("[admin] payment history failed", error);
      return null;
    }),
  ]);
  const openCases = cases.filter((c) => c.status !== "resolved");
  /** Refunds and price reductions made here belong to this case. */
  const decidingFor = openCases.find((c) => c.id === query.case) ?? null;
  const forCase: Record<string, string> = decidingFor ? { caseId: decidingFor.id } : {};
  const settlement = payment.settlement;
  const openRequest = payment.refunds.find((r) => r.status === "requested");

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href="/admin/payments" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />{" "}{t("All payments")}
      </Link>
      <PageHeader
        title={t("Payment")}
        description={
          <Link href={`/admin/jobs/${payment.bookingId}`} className="font-medium text-primary hover:underline">
            {t("Job {bookingId}", { bookingId: payment.bookingId })}
          </Link>
        }
        actions={<AccountPill status={payment.status} />}
      />
      <EnvironmentNotice environment={payment.environment} />

      {openCases.length > 0 ? (
        <Panel
          title={decidingFor ? t("Deciding for a support case") : t("Open support cases")}
          description={
            decidingFor
              ? t("A refund or price reduction made on this page is recorded on the case.")
              : t("Open a case and choose “Refund or reduce the price” to record the decision on it. Settlement waits until every case is resolved.")
          }
        >
          <ul className="divide-y text-sm">
            {(decidingFor ? [decidingFor] : openCases).map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                <Link href={`/admin/support/${c.id}`} className="font-medium text-primary hover:underline">
                  {t(caseTopic(c))}
                </Link>
                <CaseStatusBadge status={c.status} />
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title={t("Account")}>
          <div className="space-y-4">
            <PaymentBreakdown payment={payment} />
            {decidingFor && payment.status === "due" && payment.balanceLkr > 0 ? (
              <ActionForm
                action={reducePriceAction}
                values={{ bookingId: payment.bookingId, caseId: decidingFor.id }}
                fields={[
                  { name: "amountLkr", label: t("Reduce by (LKR)"), type: "rupees", description: t("Up to the {balance} still owed", { balance: formatLkr(payment.balanceLkr) }) },
                  { name: "reason", label: t("Reason (the customer sees this)"), type: "textarea" },
                ]}
                openLabel={t("Reduce the price")}
                submitLabel={t("Reduce the price")}
                tone="outline"
                intro={t("Lowers what the customer still owes; the accepted quotation stays on record. The technician is told the new balance, not the reason.")}
              />
            ) : null}
          </div>
        </Panel>
        <Panel title={t("Settlement")} description={t("Money collected isn't the technician's until you record paying it.")}>
          <div className="space-y-4">
            <SettlementSummary payment={payment} />
            {settlement?.state === "pending" && settlement.amounts ? (
              <ActionForm
                action={recordSettlementAction}
                values={{ bookingId: payment.bookingId, expectedPayoutLkr: settlement.amounts.payoutLkr }}
                fields={[
                  { name: "reference", label: t("Bank transfer or receipt reference") },
                  { name: "note", label: t("Note (optional)"), type: "textarea" },
                ]}
                openLabel={settlement.amounts.payoutLkr >= 0 ? t("Record payout") : t("Record commission received")}
                submitLabel={t("Record {payout}", { payout: formatLkr(Math.abs(settlement.amounts.payoutLkr)) })}
                intro={t("Do this after the money has moved. It records the transfer; it doesn't send one, and it can't be undone.")}
              />
            ) : null}
          </div>
        </Panel>
      </div>

      <Panel title={t("Refunds")} description={t("Refunds need a reason, which the customer sees.")}>
        {payment.refunds.length === 0 ? <p className="text-sm text-muted-foreground">{t("No refunds.")}</p> : null}
        <ul className="divide-y">
          {payment.refunds.map((r) => (
            <RefundItem key={r.id} refund={r} />
          ))}
        </ul>
      </Panel>

      <Panel title={t("Online payments")}>
        {attempts.length === 0 ? <p className="text-sm text-muted-foreground">{t("No online payments started.")}</p> : null}
        <ul className="divide-y">
          {attempts.map((a) => (
            <li key={a.id} className="space-y-3 py-4 text-sm first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">
                    {formatLkr(a.amountLkr)} · {t(paymentPurposeLabels[a.purpose])}
                    {a.environment !== "live" ? <span className="font-normal text-urgent"> · {t(a.environment)}</span> : null}
                  </p>
                  <p className="break-all text-muted-foreground">
                    {t("{createdAt} · Order {id}{value}{value2}", { createdAt: formatDateTime(new Date(a.createdAt), t.locale), id: a.id, value: a.providerPaymentId ? t(" · PayHere {providerPaymentId}", { providerPaymentId: a.providerPaymentId }) : "", value2: a.method ? ` · ${a.method}` : "" })}
                  </p>
                  {a.refundedLkr > 0 ? <p className="text-muted-foreground">{t("Refunded {refunded}", { refunded: formatLkr(a.refundedLkr) })}</p> : null}
                  {a.statusMessage ? <p className="text-muted-foreground">{t.message(a.statusMessage)}</p> : null}
                </div>
                <AttemptPill status={a.status} />
              </div>
              {a.needsReview ? <FormAlert tone="error" title={t("Needs checking")}>{a.reviewReason}</FormAlert> : null}
              {!a.needsReview && a.reviewNote ? <p className="text-muted-foreground">{t("Checked: {reviewNote}", { reviewNote: a.reviewNote })}</p> : null}
              <div className="flex flex-wrap items-start gap-2">
                {refundable(a) > 0 && a.environment === payment.environment ? (
                  <ActionForm
                    action={issueRefundAction}
                    values={{ attemptId: a.id, ...(openRequest ? { requestId: openRequest.id } : {}), ...forCase }}
                    fields={[
                      { name: "amountLkr", label: t("Amount (LKR)"), type: "rupees", defaultValue: String(refundable(a)), description: t("Up to {a}", { a: formatLkr(refundable(a)) }) },
                      { name: "reason", label: t("Reason (the customer sees this)"), type: "textarea" },
                    ]}
                    openLabel={openRequest ? t("Approve the refund request") : t("Refund")}
                    title={openRequest ? undefined : t("Refund this payment")}
                    submitLabel={t("Issue refund")}
                    tone="destructive"
                    intro={t("Sent to PayHere when its API is set up. Otherwise make the refund in PayHere's dashboard, then record it here.")}
                  />
                ) : null}
                {a.needsReview ? (
                  <ActionForm
                    action={resolveReviewAction}
                    values={{ attemptId: a.id }}
                    fields={[{ name: "reason", label: t("What did you find?"), type: "textarea" }]}
                    openLabel={t("Mark as checked")}
                    title={t("Mark this payment as checked")}
                    submitLabel={t("Save")}
                    tone="outline"
                  />
                ) : null}
                {a.provider === "payhere" && a.environment === payment.environment ? (
                  <ActionForm action={lookupPaymentAction} values={{ orderId: a.id }} openLabel={t("Ask PayHere for its status")} title={t("Ask PayHere for this payment's status")} submitLabel={t("Look it up")} tone="outline" />
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title={t("Transaction history")} description={t("Permanent record. Entries are only ever added.")}>
        <LedgerList entries={payment.ledger} />
      </Panel>

      <Panel title={t("Admin history")} description={t("What administrators did about this job, its money included.")}>
        {history === null ? <SectionError /> : <AuditList entries={history} />}
      </Panel>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-foreground">{t("Messages from PayHere")}</h2>
        <AdminTable
          caption={t("Verified provider messages")}
          columns={[{ label: t("Received") }, { label: t("Order") }, { label: t("Amount"), className: "text-right" }, { label: t("Status code") }, { label: t("Result") }]}
          rows={events.map((e) => ({
            key: e.id,
            cells: [
              <Stack key="r" main={formatDateTime(new Date(e.receivedAt), t.locale)} sub={`${e.source}${e.deliveries > 1 ? ` · ${t("received {times} times", { times: e.deliveries })}` : ""}`} />,
              <Stack key="o" main={e.orderId} sub={e.providerPaymentId ?? undefined} />,
              <span key="a" className="tabular-nums">{e.currency} {e.amount}</span>,
              <Stack key="c" main={e.statusCode} sub={e.message ? t.message(e.message) : undefined} />,
              e.outcome.replaceAll("_", " "),
            ],
          }))}
          empty={{ title: t("Nothing received"), description: t("Verified callbacks and lookups for this job appear here.") }}
        />
      </section>
    </div>
  );
}

function RefundItem({ refund: r }: { refund: RefundView }) {
  const t = useT();
  return (
    <li className="space-y-3 py-4 text-sm first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-foreground">
            {r.amountLkr === null ? t("Requested by the customer") : formatLkr(r.amountLkr)}
            {r.method ? <span className="font-normal text-muted-foreground"> · {r.method === "api" ? t("through PayHere") : t("made in PayHere's dashboard")}</span> : null}
          </p>
          <p className="break-words text-muted-foreground">{r.reason}</p>
          {r.decisionReason && r.decisionReason !== r.reason ? <p className="break-words text-muted-foreground">{t("Decision: {decisionReason}", { decisionReason: r.decisionReason })}</p> : null}
          {r.statusMessage ? <p className="break-words text-destructive">{t.message(r.statusMessage)}</p> : null}
          <p className="break-all text-muted-foreground">
            {formatDateTime(new Date(r.createdAt), t.locale)}
            {r.reference ? t(" · Ref {reference}", { reference: r.reference }) : ""}
          </p>
          {r.caseId ? (
            <Link href={`/admin/support/${r.caseId}`} className="font-medium text-primary hover:underline">
              {t("Support case")}
            </Link>
          ) : null}
        </div>
        <RefundPill status={r.status} />
      </div>
      {r.status === "requested" ? (
        <div className="space-y-2">
          <p className="text-muted-foreground">{t("To approve it, choose the payment to refund below.")}</p>
          <ActionForm
            action={rejectRefundAction}
            values={{ refundId: r.id }}
            fields={[{ name: "reason", label: t("Why? (the customer sees this)"), type: "textarea" }]}
            openLabel={t("Decline")}
            title={t("Decline the refund request")}
            submitLabel={t("Decline request")}
            tone="outline"
          />
        </div>
      ) : null}
      {r.resolvable ? (
        <ActionForm
          action={resolveRefundAction}
          values={{ refundId: r.id }}
          fields={[
            {
              name: "outcome",
              label: t("What does PayHere's dashboard show?"),
              type: "select",
              options: [
                { value: "completed", label: t("The refund was made") },
                { value: "failed", label: t("No refund was made") },
              ],
            },
            { name: "reference", label: t("PayHere refund reference (if it was made)") },
            { name: "note", label: t("Note (optional)"), type: "textarea" },
          ]}
          openLabel={t("Record the result")}
          title={t("Record the result of the refund")}
          submitLabel={t("Save result")}
        />
      ) : null}
    </li>
  );
}
