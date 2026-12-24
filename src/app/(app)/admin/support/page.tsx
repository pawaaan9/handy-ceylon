import type { Metadata } from "next";
import { Suspense } from "react";

import { FilterChips } from "@/components/app-shell/filter-chips";
import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { Pager, SectionError } from "@/components/app-shell/states";
import { AdminTable, Stack, When } from "@/features/admin/components/admin-ui";
import { requireRole } from "@/features/auth/server/dal";
import { CaseStatusBadge, caseTopic } from "@/features/support/components/case-ui";
import { countOpenCases, listCasesPage } from "@/features/support/server/admin";
import { caseResolutionLabels, supportCategories, supportCategoryLabels } from "@/features/support/types";
import { parsePageRequest } from "@/lib/pagination";

export const metadata: Metadata = { title: "Support cases" };

export default function AdminSupportPage(props: PageProps<"/admin/support">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

const groups = ["open", "mine", "resolved"] as const;

async function Content({ searchParams }: PageProps<"/admin/support">) {
  const user = await requireRole(["admin"], { from: "/admin/support" });
  const params = await searchParams;
  const group = groups.find((g) => g === params.status) ?? "open";
  const category = supportCategories.find((c) => c === params.category) ?? null;
  const page = parsePageRequest(params);
  const [result, waiting] = await Promise.all([
    listCasesPage(user, { group, category }, page).catch((error) => {
      console.error("[admin] support list failed", error);
      return null;
    }),
    countOpenCases(user).catch(() => undefined),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Support cases"
        description="Problems customers reported, and jobs where the customer didn't agree the work was finished."
      >
        <div className="space-y-3">
          <FilterChips
            label="Filter cases"
            basePath="/admin/support"
            params={params}
            param="status"
            current={group}
            defaultValue="open"
            options={[
              { value: "open", label: "Open" },
              { value: "mine", label: "Mine" },
              { value: "resolved", label: "Resolved" },
            ]}
          />
          <FilterChips
            label="Filter by topic"
            basePath="/admin/support"
            params={params}
            param="category"
            current={category ?? "all"}
            options={[{ value: "all", label: "Every topic" }, ...supportCategories.map((value) => ({ value, label: supportCategoryLabels[value] }))]}
          />
        </div>
      </PageHeader>
      {waiting !== undefined && group === "open" ? (
        <p className="text-sm text-muted-foreground">
          {waiting === 0 ? "Nothing is waiting for an administrator." : `${waiting} waiting for an administrator.`}
        </p>
      ) : null}
      {result === null ? (
        <SectionError>We couldn&apos;t load the cases. Refresh the page to try again.</SectionError>
      ) : (
        <>
          <AdminTable
            caption="Support cases"
            columns={[{ label: "About" }, { label: "Job" }, { label: "Updated" }, { label: "Handled by" }, { label: "Status" }]}
            rows={result.items.map((c) => ({
              key: c.id,
              href: `/admin/support/${c.id}`,
              cells: [
                caseTopic(c),
                c.title,
                <When key="when" at={c.updatedAt} />,
                c.assignedToName ?? "Nobody yet",
                <Stack key="s" main={<CaseStatusBadge status={c.status} />} sub={c.resolution ? caseResolutionLabels[c.resolution] : undefined} />,
              ],
            }))}
            empty={{ title: "No cases here", description: "Cases appear when a customer reports an issue or a problem with finished work." }}
          />
          <Pager basePath="/admin/support" params={params} page={page} result={result} noun="cases" />
        </>
      )}
    </div>
  );
}
