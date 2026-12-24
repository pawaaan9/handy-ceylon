import { ArrowLeft, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { FormAlert } from "@/components/forms/form-alert";
import { requireRole } from "@/features/auth/server/dal";
import { BookingStatusBadge } from "@/features/bookings/components/booking-display";
import { CompletionDecision } from "@/features/bookings/components/completion-panel";
import { RefundList } from "@/features/payments/components/payment-ui";
import { getPaymentView } from "@/features/payments/server/queries";
import { CaseStatusBadge, CaseTimeline, caseTopic } from "@/features/support/components/case-ui";
import { caseIdSchema } from "@/features/support/schemas";
import { addNoteAction, reopenCaseAction, replyAsAdminAction, resolveCaseAction, takeCaseAction } from "@/features/support/server/actions";
import { getAdminCase } from "@/features/support/server/admin";
import { adminResolutions, caseResolutionLabels } from "@/features/support/types";
import { formatDateTime, formatLkr } from "@/lib/format";

export const metadata: Metadata = { title: "Support case" };

export default function AdminCasePage(props: PageProps<"/admin/support/[caseId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/support/[caseId]">) {
  const { caseId } = await params;
  const user = await requireRole(["admin"], { from: `/admin/support/${caseId}` });
  const id = caseIdSchema.safeParse(caseId);
  const found = id.success ? await getAdminCase(user, id.data) : null;
  if (!found) notFound();
  const payment = await getPaymentView({ uid: user.uid, role: "admin" }, found.bookingId).catch(() => null);
  const refunds = payment?.refunds.filter((r) => r.caseId === found.id) ?? [];
  const open = found.status !== "resolved";
  const shared = found.kind === "completion_dispute";
  const undecided = shared && (found.bookingStatus === "completion_disputed" || found.bookingStatus === "completion_requested");
  const readers = shared ? "the customer and the technician" : "the customer";

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Link href="/admin/support" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> All cases
      </Link>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold text-foreground sm:text-3xl">{caseTopic(found)}</h1>
          <CaseStatusBadge status={found.status} />
        </div>
        <p className="text-sm text-muted-foreground">
          {found.title} · opened {formatDateTime(new Date(found.createdAt))} · {found.assignedTo ? `handled by ${found.assignedTo.name}` : "nobody has taken it yet"}
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <div className="min-w-0 space-y-5">
          <Panel title="Case" description={shared ? "Seen by the customer, the technician and administrators." : "Seen by the customer and administrators."}>
            <CaseTimeline events={found.events} />
          </Panel>
          {open ? (
            <Panel title="Reply">
              <ActionForm
                action={replyAsAdminAction}
                values={{ caseId: found.id }}
                openLabel={`Write to ${readers}`}
                submitLabel="Send"
                fields={[
                  { name: "body", label: "Message", type: "textarea", maxLength: 2000 },
                  {
                    name: "next",
                    label: "What happens next?",
                    type: "select",
                    defaultValue: "waiting_for_customer",
                    options: [
                      { value: "waiting_for_customer", label: "Wait for the customer's answer" },
                      { value: "investigating", label: "We're still looking into it" },
                    ],
                  },
                ]}
              />
            </Panel>
          ) : null}
          <section className="rounded-xl border border-dashed border-primary/40 bg-brand-soft/40 p-5 sm:p-6">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
              <Lock className="size-4" aria-hidden="true" /> Internal notes
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">Only administrators can ever see these.</p>
            <div className="mt-5 space-y-5">
              <ActionForm
                action={addNoteAction}
                values={{ caseId: found.id }}
                openLabel="Add a note"
                title="Add a note for the team"
                submitLabel="Save note"
                tone="outline"
                fields={[{ name: "body", label: "Note", type: "textarea", maxLength: 2000 }]}
              />
              {found.internal.length > 0 ? (
                <ol className="space-y-4 text-sm" aria-label="Internal notes, newest first">
                  {found.internal.map((n) => (
                    <li key={n.id}>
                      <p className="text-xs text-muted-foreground">
                        {n.adminName} · {formatDateTime(new Date(n.at))}
                      </p>
                      <p className="mt-0.5 break-words whitespace-pre-line text-foreground">{n.body}</p>
                    </li>
                  ))}
                </ol>
              ) : null}
            </div>
          </section>
        </div>

        <div className="space-y-5">
          <Panel title="People and records">
            <dl className="space-y-3 text-sm">
              <Row label="Customer">{found.customer.name}</Row>
              <Row label="Technician">
                <Link href={`/admin/technician-applications/${found.technician.uid}`} className="font-medium text-primary hover:underline">
                  {found.technician.name}
                </Link>
              </Row>
              <Row label="Job">
                <span className="flex flex-wrap items-center gap-2">
                  <Link href={`/admin/jobs/${found.bookingId}`} className="font-medium text-primary hover:underline">
                    Open the job
                  </Link>
                  {found.bookingStatus ? <BookingStatusBadge status={found.bookingStatus} /> : null}
                </span>
              </Row>
            </dl>
            {open && found.assignedTo?.uid !== user.uid ? (
              <div className="mt-5">
                <ActionForm
                  action={takeCaseAction}
                  values={{ caseId: found.id }}
                  openLabel={found.assignedTo ? "Take over this case" : "Take this case"}
                  submitLabel="Yes, I'll handle it"
                  tone="outline"
                />
              </div>
            ) : null}
          </Panel>

          {undecided ? (
            <Panel title="The job" description="The two of them haven't settled whether the work is finished.">
              <CompletionDecision bookingId={found.bookingId} />
            </Panel>
          ) : null}

          <Panel title="Money" description="Nothing is refunded because a case exists. You decide, and PayHere confirms.">
            <div className="space-y-4 text-sm">
              {payment ? (
                <p className="text-foreground">
                  {payment.balanceLkr > 0
                    ? `${formatLkr(payment.balanceLkr)} left to pay`
                    : payment.balanceLkr < 0
                      ? `${formatLkr(-payment.balanceLkr)} owed back to the customer`
                      : "Nothing left to pay"}
                  {payment.paidOnlineLkr > 0 ? ` · ${formatLkr(payment.paidOnlineLkr)} paid online` : ""}
                  {payment.paidCashLkr > 0 ? ` · ${formatLkr(payment.paidCashLkr)} paid in cash` : ""}
                </p>
              ) : (
                <p className="text-muted-foreground">The payment record couldn&apos;t be read.</p>
              )}
              {refunds.length > 0 ? <RefundList refunds={refunds} /> : null}
              <Link
                href={`/admin/payments/${found.bookingId}${open ? `?case=${found.id}` : ""}`}
                className="inline-block font-medium text-primary hover:underline"
              >
                {open ? "Refund or reduce the price" : "Open the payment"}
              </Link>
            </div>
          </Panel>

          <Panel title="Outcome">
            <div className="space-y-4">
              {found.resolution ? (
                <FormAlert tone="success" title={caseResolutionLabels[found.resolution]}>
                  <p className="break-words whitespace-pre-line">{found.resolutionNote}</p>
                  {found.resolvedAt ? <p className="mt-1 text-xs">{formatDateTime(new Date(found.resolvedAt))}</p> : null}
                </FormAlert>
              ) : null}
              {open ? (
                <ActionForm
                  action={resolveCaseAction}
                  values={{ caseId: found.id }}
                  openLabel="Resolve the case"
                  submitLabel="Resolve"
                  intro={`Your explanation is sent to ${readers}.`}
                  fields={[
                    {
                      name: "resolution",
                      label: "Outcome",
                      type: "select",
                      defaultValue: "advice",
                      options: adminResolutions.map((value) => ({ value, label: caseResolutionLabels[value] })),
                    },
                    { name: "note", label: "Explanation", type: "textarea" },
                  ]}
                />
              ) : (
                <ActionForm
                  action={reopenCaseAction}
                  values={{ caseId: found.id }}
                  openLabel="Reopen the case"
                  submitLabel="Reopen"
                  tone="outline"
                  fields={[{ name: "reason", label: `Why? (sent to ${readers})`, type: "textarea" }]}
                />
              )}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-foreground">{children}</dd>
    </div>
  );
}
