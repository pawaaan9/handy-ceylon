import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { FormAlert } from "@/components/forms/form-alert";
import { requireRole } from "@/features/auth/server/dal";
import { MessageBubble } from "@/features/messages/components/message-bubble";
import { reportIdSchema } from "@/features/messages/schemas";
import { decideReportAction } from "@/features/messages/server/actions";
import { openReport } from "@/features/messages/server/moderation";
import { reportDecisionLabels, reportDecisions, reportReasonLabels } from "@/features/messages/types";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Message report" };

export default function AdminReportPage(props: PageProps<"/admin/reports/[reportId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/reports/[reportId]">) {
  const { reportId } = await params;
  const user = await requireRole(["admin"], { from: `/admin/reports/${reportId}` });
  const id = reportIdSchema.safeParse(reportId);
  const found = id.success ? await openReport(user, id.data) : null;
  if (!found) notFound();
  const { report, messages, names, technicianId, closed } = found;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href="/admin/reports" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> All reports
      </Link>
      <PageHeader
        title={reportReasonLabels[report.reason]}
        description={`Reported by ${names[report.reporterRole]} (the ${report.reporterRole}) on ${formatDateTime(new Date(report.createdAt))}.`}
      />
      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <Panel title="Conversation" description="You opened this because it was reported. That has been recorded.">
          {messages.length === 0 ? (
            <p className="text-sm text-muted-foreground">No messages were sent.</p>
          ) : (
            <ol className="max-h-[36rem] space-y-3 overflow-y-auto" aria-label="Reported conversation">
              {messages.map((m) => (
                <MessageBubble key={m.id} message={m} from={`${names[m.sender]} (${m.sender})`} right={m.sender === "customer"} showName />
              ))}
            </ol>
          )}
        </Panel>
        <div className="space-y-5">
          <Panel title="Report">
            <dl className="space-y-4 text-sm">
              <Detail label="What they said" value={report.details ?? "No details given."} />
              <div>
                <dt className="text-muted-foreground">About</dt>
                <dd className="mt-0.5 flex flex-wrap gap-x-4 gap-y-1">
                  {report.bookingId ? (
                    <Link href={`/admin/jobs/${report.bookingId}`} className="font-medium text-primary hover:underline">
                      The job
                    </Link>
                  ) : null}
                  <Link href={`/admin/technician-applications/${technicianId}`} className="font-medium text-primary hover:underline">
                    The technician&apos;s account
                  </Link>
                </dd>
              </div>
            </dl>
          </Panel>
          <Panel title="Decision">
            <div className="space-y-4">
              {report.decision ? (
                <FormAlert tone="info" title={reportDecisionLabels[report.decision]}>
                  <p className="break-words">{report.decisionNote}</p>
                  {report.decidedAt ? <p className="mt-1 text-xs">{formatDateTime(new Date(report.decidedAt))}</p> : null}
                </FormAlert>
              ) : null}
              <p className="text-sm text-muted-foreground">
                {closed ? "Neither person can write here now." : "Both can still write here, unless one has blocked the other."} To
                stop someone taking jobs, suspend the technician from their account page.
              </p>
              <ActionForm
                action={decideReportAction}
                values={{ reportId: report.id }}
                openLabel={report.decision ? "Change decision" : "Decide"}
                title={report.decision ? "Change the decision" : "Decide on this report"}
                submitLabel="Save decision"
                fields={[
                  {
                    name: "decision",
                    label: "Decision",
                    type: "select",
                    defaultValue: report.decision ?? "no_action",
                    options: reportDecisions.map((value) => ({ value, label: reportDecisionLabels[value] })),
                  },
                  { name: "note", label: "Note for the team", type: "textarea", description: "The person who reported only sees whether messages were stopped." },
                ]}
              />
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words whitespace-pre-line text-foreground">{value}</dd>
    </div>
  );
}
