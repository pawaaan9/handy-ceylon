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

export const metadata: Metadata = { title: "Message reports" };

export default function AdminReportsPage(props: PageProps<"/admin/reports">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/admin/reports">) {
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
        title="Message reports"
        description="Conversations are private. You can open one only after its customer or technician reports it, and each opening is recorded."
      >
        <FilterChips
          label="Filter reports"
          basePath="/admin/reports"
          params={params}
          param="status"
          current={status}
          defaultValue="open"
          options={[
            { value: "open", label: "Waiting", count: open },
            { value: "resolved", label: "Decided" },
          ]}
        />
      </PageHeader>
      {result === null ? (
        <SectionError>We couldn&apos;t load reports. Refresh the page to try again.</SectionError>
      ) : (
        <>
          <AdminTable
            caption="Message reports"
            columns={[{ label: "Reason" }, { label: "Reported by" }, { label: "Received" }, { label: "Decision" }]}
            rows={result.items.map((r) => ({
              key: r.id,
              href: `/admin/reports/${r.id}`,
              cells: [
                reportReasonLabels[r.reason],
                r.reporterRole === "customer" ? "The customer" : "The technician",
                <When key="when" at={r.createdAt} />,
                r.decision ? (
                  <Pill key="d" tone={r.decision === "no_action" ? "grey" : "red"}>
                    {reportDecisionLabels[r.decision]}
                  </Pill>
                ) : (
                  <Pill key="d" tone="orange">
                    Waiting
                  </Pill>
                ),
              ],
            }))}
            empty={{
              title: status === "open" ? "No reports waiting" : "No decided reports",
              description: "Reports appear here when a customer or technician reports a conversation.",
            }}
          />
          <Pager basePath="/admin/reports" params={params} page={page} result={result} noun="reports" />
        </>
      )}
    </div>
  );
}
