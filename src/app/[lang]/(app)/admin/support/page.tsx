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
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Support cases") };
}

export default function AdminSupportPage(props: PageProps<"/[lang]/admin/support">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

const groups = ["open", "mine", "resolved"] as const;

async function Content({ searchParams }: PageProps<"/[lang]/admin/support">) {
  const t = await getT();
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
        title={t("Support cases")}
        description={t("Problems customers reported, and jobs where the customer didn't agree the work was finished.")}
      >
        <div className="space-y-3">
          <FilterChips
            label={t("Filter cases")}
            basePath="/admin/support"
            params={params}
            param="status"
            current={group}
            defaultValue="open"
            options={[
              { value: "open", label: t("Open#cases") },
              { value: "mine", label: t("Mine") },
              { value: "resolved", label: t("Resolved") },
            ]}
          />
          <FilterChips
            label={t("Filter by topic")}
            basePath="/admin/support"
            params={params}
            param="category"
            current={category ?? "all"}
            options={[{ value: "all", label: t("Every topic") }, ...supportCategories.map((value) => ({ value, label: supportCategoryLabels[value] }))]}
          />
        </div>
      </PageHeader>
      {waiting !== undefined && group === "open" ? (
        <p className="text-sm text-muted-foreground">
          {waiting === 0 ? t("Nothing is waiting for an administrator.") : t("{waiting} waiting for an administrator.", { waiting })}
        </p>
      ) : null}
      {result === null ? (
        <SectionError>{t("We couldn't load the cases. Refresh the page to try again.")}</SectionError>
      ) : (
        <>
          <AdminTable
            caption={t("Support cases")}
            columns={[{ label: t("About") }, { label: t("Job") }, { label: t("Updated") }, { label: t("Handled by") }, { label: t("Status") }]}
            rows={result.items.map((c) => ({
              key: c.id,
              href: `/admin/support/${c.id}`,
              cells: [
                t(caseTopic(c)),
                c.title,
                <When key="when" at={c.updatedAt} />,
                c.assignedToName ?? t("Nobody yet"),
                <Stack key="s" main={<CaseStatusBadge status={c.status} />} sub={c.resolution ? t(caseResolutionLabels[c.resolution]) : undefined} />,
              ],
            }))}
            empty={{ title: t("No cases here"), description: t("Cases appear when a customer reports an issue or a problem with finished work.") }}
          />
          <Pager basePath="/admin/support" params={params} page={page} result={result} noun={t("cases")} />
        </>
      )}
    </div>
  );
}
