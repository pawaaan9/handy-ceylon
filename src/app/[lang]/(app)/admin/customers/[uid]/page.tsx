import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { SectionError } from "@/components/app-shell/states";
import { Pill } from "@/features/admin/components/admin-ui";
import { AuditList } from "@/features/admin/components/audit-list";
import { ContactReveal } from "@/features/admin/components/contact-reveal";
import { AdminCaseList, Facts, JobList, RecordList } from "@/features/admin/components/people-ui";
import { adminLinks } from "@/features/admin/links";
import { listAuditFor } from "@/features/admin/server/audit";
import { getAdminCustomer } from "@/features/admin/server/people";
import { requireRole } from "@/features/auth/server/dal";
import { RequestStatusBadge } from "@/features/requests/components/request-status-badge";
import { applicationStatusLabels } from "@/features/technicians/types";
import { formatDate } from "@/lib/format";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Customer") };
}

export default function AdminCustomerPage(props: PageProps<"/[lang]/admin/customers/[uid]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/[lang]/admin/customers/[uid]">) {
  const t = await getT();
  const { uid } = await params;
  const user = await requireRole(["admin"], { from: `/admin/customers/${uid}` });
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) notFound();
  const [c, history] = await Promise.all([
    getAdminCustomer(user, uid),
    listAuditFor(user, uid).catch((error) => {
      console.error("[admin] customer history failed", error);
      return null;
    }),
  ]);
  if (!c) notFound();

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href="/admin/customers" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t("All customers")}
      </Link>
      <PageHeader
        title={c.displayName}
        description={t("Customer since {createdAt}", { createdAt: c.createdAt ? formatDate(c.createdAt, t.locale) : t("an unknown date") })}
        actions={<Pill tone={c.active ? "green" : "red"}>{c.active ? t("Active") : t("Inactive")}</Pill>}
      />
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title={t("Account")}>
          <Facts
            items={[
              [t("Requests"), c.requestCount],
              [t("Jobs"), t("{jobCount} ({activeJobs} in progress, {completedJobs} completed)", { jobCount: c.jobCount, activeJobs: c.activeJobs, completedJobs: c.completedJobs })],
              [t("Saved addresses"), c.savedAddresses],
              [
                t("Technician"),
                c.isTechnician ? (
                  <Link key="t" href={adminLinks.technician(uid)} className="font-medium text-primary hover:underline">
                    {t("Also has a technician account")}
                  </Link>
                ) : c.applicationStatus ? (
                  <Link key="a" href={adminLinks.application(uid)} className="font-medium text-primary hover:underline">
                    {t("Application: {applicationStatus}", { applicationStatus: t(applicationStatusLabels[c.applicationStatus]).toLowerCase() })}
                  </Link>
                ) : (
                  t("No")
                ),
              ],
            ]}
          />
        </Panel>
        <Panel title={t("Contact")}>
          <ContactReveal type="customer" id={uid} contact={c.contact} />
        </Panel>
        <Panel title={t("Recent requests")}>
          <RecordList
            empty={t("No requests yet.")}
            items={c.requests.map((r) => ({
              key: r.id,
              href: adminLinks.request(r.id),
              title: r.title,
              sub: `${t(r.serviceName)} · ${r.createdAt ? formatDate(r.createdAt, t.locale) : "—"}`,
              badge: <RequestStatusBadge status={r.status} />,
            }))}
          />
        </Panel>
        <Panel title={t("Recent jobs")}>
          <JobList jobs={c.jobs} empty={t("No jobs yet.")} />
        </Panel>
        <Panel title={t("Support cases")}>
          <AdminCaseList cases={c.cases} empty={t("No cases.")} />
        </Panel>
        <Panel title={t("Administrator history")} description={t("Private information opened, and other actions on this account.")}>
          {history === null ? <SectionError /> : <AuditList entries={history} />}
        </Panel>
      </div>
    </div>
  );
}
