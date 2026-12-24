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

export const metadata: Metadata = { title: "Customer" };

export default function AdminCustomerPage(props: PageProps<"/admin/customers/[uid]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/customers/[uid]">) {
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
        All customers
      </Link>
      <PageHeader
        title={c.displayName}
        description={`Customer since ${c.createdAt ? formatDate(c.createdAt) : "an unknown date"}`}
        actions={<Pill tone={c.active ? "green" : "red"}>{c.active ? "Active" : "Inactive"}</Pill>}
      />
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Account">
          <Facts
            items={[
              ["Requests", c.requestCount],
              ["Jobs", `${c.jobCount} (${c.activeJobs} in progress, ${c.completedJobs} completed)`],
              ["Saved addresses", c.savedAddresses],
              [
                "Technician",
                c.isTechnician ? (
                  <Link key="t" href={adminLinks.technician(uid)} className="font-medium text-primary hover:underline">
                    Also has a technician account
                  </Link>
                ) : c.applicationStatus ? (
                  <Link key="a" href={adminLinks.application(uid)} className="font-medium text-primary hover:underline">
                    Application: {applicationStatusLabels[c.applicationStatus].toLowerCase()}
                  </Link>
                ) : (
                  "No"
                ),
              ],
            ]}
          />
        </Panel>
        <Panel title="Contact">
          <ContactReveal type="customer" id={uid} contact={c.contact} />
        </Panel>
        <Panel title="Recent requests">
          <RecordList
            empty="No requests yet."
            items={c.requests.map((r) => ({
              key: r.id,
              href: adminLinks.request(r.id),
              title: r.title,
              sub: `${r.serviceName} · ${r.createdAt ? formatDate(r.createdAt) : "—"}`,
              badge: <RequestStatusBadge status={r.status} />,
            }))}
          />
        </Panel>
        <Panel title="Recent jobs">
          <JobList jobs={c.jobs} empty="No jobs yet." />
        </Panel>
        <Panel title="Support cases">
          <AdminCaseList cases={c.cases} empty="No cases." />
        </Panel>
        <Panel title="Administrator history" description="Private information opened, and other actions on this account.">
          {history === null ? <SectionError /> : <AuditList entries={history} />}
        </Panel>
      </div>
    </div>
  );
}
