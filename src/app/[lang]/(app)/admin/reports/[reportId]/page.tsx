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
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Message report") };
}

export default function AdminReportPage(props: PageProps<"/[lang]/admin/reports/[reportId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/[lang]/admin/reports/[reportId]">) {
  const t = await getT();
  const { reportId } = await params;
  const user = await requireRole(["admin"], { from: `/admin/reports/${reportId}` });
  const id = reportIdSchema.safeParse(reportId);
  const found = id.success ? await openReport(user, id.data) : null;
  if (!found) notFound();
  const { report, messages, names, technicianId, closed } = found;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href="/admin/reports" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />{" "}{t("All reports")}
      </Link>
      <PageHeader
        title={t(reportReasonLabels[report.reason])}
        description={t("Reported by {name} (the {reporterRole}) on {createdAt}.", { name: names[report.reporterRole], reporterRole: report.reporterRole, createdAt: formatDateTime(new Date(report.createdAt), t.locale) })}
      />
      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <Panel title={t("Conversation")} description={t("You opened this because it was reported. That has been recorded.")}>
          {messages.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("No messages were sent.")}</p>
          ) : (
            <ol className="max-h-[36rem] space-y-3 overflow-y-auto" aria-label={t("Reported conversation")}>
              {messages.map((m) => (
                <MessageBubble key={m.id} message={m} from={`${names[m.sender]} (${m.sender})`} right={m.sender === "customer"} showName />
              ))}
            </ol>
          )}
        </Panel>
        <div className="space-y-5">
          <Panel title={t("Report")}>
            <dl className="space-y-4 text-sm">
              <Detail label={t("What they said")} value={report.details ?? t("No details given.")} />
              <div>
                <dt className="text-muted-foreground">{t("About")}</dt>
                <dd className="mt-0.5 flex flex-wrap gap-x-4 gap-y-1">
                  {report.bookingId ? (
                    <Link href={`/admin/jobs/${report.bookingId}`} className="font-medium text-primary hover:underline">
                      {t("The job")}
                    </Link>
                  ) : null}
                  <Link href={`/admin/technician-applications/${technicianId}`} className="font-medium text-primary hover:underline">
                    {t("The technician's account")}
                  </Link>
                </dd>
              </div>
            </dl>
          </Panel>
          <Panel title={t("Decision")}>
            <div className="space-y-4">
              {report.decision ? (
                <FormAlert tone="info" title={t(reportDecisionLabels[report.decision])}>
                  <p className="break-words">{report.decisionNote}</p>
                  {report.decidedAt ? <p className="mt-1 text-xs">{formatDateTime(new Date(report.decidedAt), t.locale)}</p> : null}
                </FormAlert>
              ) : null}
              <p className="text-sm text-muted-foreground">
                {t("{value} To stop someone taking jobs, suspend the technician from their account page.", { value: closed ? t("Neither person can write here now.") : t("Both can still write here, unless one has blocked the other.") })}
              </p>
              <ActionForm
                action={decideReportAction}
                values={{ reportId: report.id }}
                openLabel={report.decision ? t("Change decision") : t("Decide")}
                title={report.decision ? t("Change the decision") : t("Decide on this report")}
                submitLabel={t("Save decision")}
                fields={[
                  {
                    name: "decision",
                    label: t("Decision"),
                    type: "select",
                    defaultValue: report.decision ?? "no_action",
                    options: reportDecisions.map((value) => ({ value, label: reportDecisionLabels[value] })),
                  },
                  { name: "note", label: t("Note for the team"), type: "textarea", description: t("The person who reported only sees whether messages were stopped.") },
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
