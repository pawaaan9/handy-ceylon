import type { Metadata } from "next";
import { Suspense } from "react";

import { FilterChips } from "@/components/app-shell/filter-chips";
import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { Pager, SectionError } from "@/components/app-shell/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { auditGroupLabels, auditGroups, parseAuditFilters } from "@/features/admin/audit";
import { AuditList } from "@/features/admin/components/audit-list";
import { listAdministrators, listAuditPage } from "@/features/admin/server/audit";
import { requireRole } from "@/features/auth/server/dal";
import { parsePageRequest } from "@/lib/pagination";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Audit log") };
}

export default function AdminAuditPage(props: PageProps<"/[lang]/admin/audit">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

const basePath = "/admin/audit";
const logged = (what: string) => (error: unknown) => {
  console.error(`[admin] ${what} failed`, error);
  return null;
};

async function Content({ searchParams }: PageProps<"/[lang]/admin/audit">) {
  const t = await getT();
  const user = await requireRole(["admin"], { from: basePath });
  const params = await searchParams;
  const filters = parseAuditFilters(params);
  const page = parsePageRequest(params);
  const [result, admins] = await Promise.all([
    listAuditPage(user, filters, page).catch(logged("audit log")),
    listAdministrators(user).catch(logged("administrator list")),
  ]);
  const kept = {
    ...(filters.group ? { group: filters.group } : {}),
    ...(filters.adminId ? { admin: filters.adminId } : {}),
    ...(filters.target ? { record: filters.target } : {}),
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title={t("Audit log")} description={t("What administrators did, to which record, when and why. Entries can't be edited or deleted from here.")}>
        <FilterChips
          label={t("Filter by kind")}
          basePath={basePath}
          params={kept}
          param="group"
          current={filters.group ?? "all"}
          options={[{ value: "all", label: t("Everything") }, ...auditGroups.map((g) => ({ value: g, label: auditGroupLabels[g] }))]}
        />
      </PageHeader>
      <form method="get" action={basePath} className="flex flex-wrap items-end gap-3 text-sm">
        {filters.group ? <input type="hidden" name="group" value={filters.group} /> : null}
        <label className="min-w-0 flex-1 basis-48 space-y-1.5">
          <span className="font-medium text-foreground">{t("Administrator")}</span>
          <NativeSelect name="admin" defaultValue={filters.adminId ?? ""}>
            <option value="">{t("Anyone")}</option>
            {(admins ?? []).map((a) => (
              <option key={a.uid} value={a.uid}>
                {a.name}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="min-w-0 flex-1 basis-56 space-y-1.5">
          <span className="font-medium text-foreground">{t("Record ID")}</span>
          <Input name="record" defaultValue={filters.target ?? ""} placeholder={t("From the record's page address")} maxLength={128} />
        </label>
        <Button type="submit" size="lg">
          {t("Show")}
        </Button>
      </form>
      {result === null ? (
        <SectionError>{t("We couldn't load the audit log. Refresh the page to try again.")}</SectionError>
      ) : (
        <>
          <Panel>
            <AuditList entries={result.items} showTarget empty={t("Nothing recorded matches these filters.")} />
          </Panel>
          <Pager basePath={basePath} params={kept} page={page} result={result} noun={t("entries")} />
        </>
      )}
    </div>
  );
}
