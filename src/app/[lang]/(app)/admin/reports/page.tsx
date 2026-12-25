import type { Metadata } from "next";
import { Suspense } from "react";

import { FilterChips } from "@/components/app-shell/filter-chips";
import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { Pager, SectionError } from "@/components/app-shell/states";
import { AdminTable, Pill, When } from "@/features/admin/components/admin-ui";
import { requireRole } from "@/features/auth/server/dal";
import { countOpenReports, listReportsPage } from "@/features/messages/server/moderation";
import { reportDecisionLabels, reportReasonLabels } from "@/features/messages/types";
import { parsePageRequest } from "@/lib/pagination";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Message reports") };
}

export default function AdminReportsPage(props: PageProps<"/[lang]/admin/reports">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/[lang]/admin/reports">) {
  const t = await getT();
  const user = await requireRole(["admin"], { from: "/admin/reports" });
  const params = await searchParams;
  const status = params.status === "resolved" ? "resolved" : "open";
  const page = parsePageRequest(params);
  const [result, open] = await Promise.all([
    listReportsPage(user, status, page).catch((error) => {
      console.error("[admin] report list failed", error);
      return null;
    }),
    countOpenReports(user).catch(() => undefined),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("Message reports")}
        description={t("Conversations are private. You can open one only after its customer or technician reports it, and each opening is recorded.")}
      >
        <FilterChips
          label={t("Filter reports")}
          basePath="/admin/reports"
          params={params}
          param="status"
          current={status}
          defaultValue="open"
          options={[
            { value: "open", label: t("Waiting"), count: open },
            { value: "resolved", label: t("Decided") },
          ]}
        />
      </PageHeader>
      {result === null ? (
        <SectionError>{t("We couldn't load reports. Refresh the page to try again.")}</SectionError>
      ) : (
        <>
          <AdminTable
            caption={t("Message reports")}
            columns={[{ label: t("Reason") }, { label: t("Reported by") }, { label: t("Received") }, { label: t("Decision") }]}
            rows={result.items.map((r) => ({
              key: r.id,
              href: `/admin/reports/${r.id}`,
              cells: [
                t(reportReasonLabels[r.reason]),
                r.reporterRole === "customer" ? t("The customer") : t("The technician"),
                <When key="when" at={r.createdAt} />,
                r.decision ? (
                  <Pill key="d" tone={r.decision === "no_action" ? "grey" : "red"}>
                    {t(reportDecisionLabels[r.decision])}
                  </Pill>
                ) : (
                  <Pill key="d" tone="orange">
                    {t("Waiting")}
                  </Pill>
                ),
              ],
            }))}
            empty={{
              title: status === "open" ? t("No reports waiting") : t("No decided reports"),
              description: t("Reports appear here when a customer or technician reports a conversation."),
            }}
          />
          <Pager basePath="/admin/reports" params={params} page={page} result={result} noun={t("reports")} />
        </>
      )}
    </div>
  );
}
