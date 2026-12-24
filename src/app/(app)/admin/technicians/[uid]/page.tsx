import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { SectionError } from "@/components/app-shell/states";
import { ActionForm } from "@/components/forms/action-form";
import { FormAlert } from "@/components/forms/form-alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Pill } from "@/features/admin/components/admin-ui";
import { AuditList } from "@/features/admin/components/audit-list";
import { ContactReveal } from "@/features/admin/components/contact-reveal";
import { AdminCaseList, DocumentList, Facts, JobList } from "@/features/admin/components/people-ui";
import { adminLinks } from "@/features/admin/links";
import { listAuditFor } from "@/features/admin/server/audit";
import { getAdminTechnician } from "@/features/admin/server/people";
import { requireRole } from "@/features/auth/server/dal";
import { getCategoryNamer } from "@/features/catalogue/server/queries";
import { reinstateTechnicianAction, suspendTechnicianAction } from "@/features/technicians/server/actions";
import { verificationStatusLabels } from "@/features/technicians/types";
import { formatDate, initials } from "@/lib/format";

export const metadata: Metadata = { title: "Technician" };

export default function AdminTechnicianPage(props: PageProps<"/admin/technicians/[uid]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/admin/technicians/[uid]">) {
  const { uid } = await params;
  const user = await requireRole(["admin"], { from: `/admin/technicians/${uid}` });
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) notFound();
  const [t, history, categoryName] = await Promise.all([
    getAdminTechnician(user, uid),
    listAuditFor(user, uid).catch((error) => {
      console.error("[admin] technician history failed", error);
      return null;
    }),
    getCategoryNamer(),
  ]);
  if (!t) notFound();
  const suspended = t.verificationStatus === "suspended";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href="/admin/technicians" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />
        All technicians
      </Link>
      <div className="flex items-center gap-4">
        <Avatar className="size-16 border">
          <AvatarImage src={t.photoURL ?? undefined} alt="" className="object-cover" />
          <AvatarFallback>{initials(t.displayName)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <PageHeader
            title={t.displayName}
            description={`${t.city}, ${t.district} · technician since ${t.approvedAt ? formatDate(t.approvedAt) : "an unknown date"}`}
            actions={
              <>
                <Pill tone={suspended ? "red" : "green"}>{verificationStatusLabels[t.verificationStatus]}</Pill>
                <Pill tone={t.availability === "online" ? "green" : "grey"}>{t.availability === "online" ? "Online" : "Offline"}</Pill>
              </>
            }
          />
        </div>
      </div>

      <Panel
        title="Verification"
        description={t.approvedByName ? `Approved by ${t.approvedByName}${t.approvedAt ? ` on ${formatDate(t.approvedAt)}` : ""}.` : undefined}
      >
        <div className="space-y-4">
          {t.suspension ? (
            <FormAlert tone="error" title={`Suspended${t.suspension.at ? ` on ${formatDate(t.suspension.at)}` : ""}`}>
              {t.suspension.reason}
            </FormAlert>
          ) : null}
          {uid === user.uid ? (
            <p className="text-sm text-muted-foreground">This is your own account, so another administrator has to change its status.</p>
          ) : suspended ? (
            <ActionForm
              action={reinstateTechnicianAction}
              values={{ technicianUid: uid }}
              fields={[{ name: "reason", label: "Why can they work again?", type: "textarea", description: "Kept in the audit log. The technician doesn't see it." }]}
              openLabel="Reactivate technician"
              submitLabel="Reactivate technician"
              intro="They can go online and answer requests again straight away."
            />
          ) : (
            <ActionForm
              action={suspendTechnicianAction}
              values={{ technicianUid: uid }}
              fields={[{ name: "reason", label: "Reason for suspending", type: "textarea", description: "The technician sees this." }]}
              openLabel="Suspend technician"
              submitLabel="Suspend technician"
              tone="destructive"
              intro={
                <>
                  They go offline now and can&apos;t see requests, respond or move jobs forward; they can still cancel jobs.{" "}
                  {t.activeJobs > 0 ? (
                    <strong className="text-foreground">
                      They have {t.activeJobs} job{t.activeJobs === 1 ? "" : "s"} in progress, which won&apos;t be cancelled for you.
                    </strong>
                  ) : (
                    "They have no jobs in progress."
                  )}
                </>
              }
            />
          )}
        </div>
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Work">
          <Facts
            items={[
              ["Jobs in progress", t.activeJobs],
              ["Jobs completed", t.completedJobs],
              ["Rating", t.ratingCount > 0 ? `${t.ratingAverage.toFixed(1)} from ${t.ratingCount} review${t.ratingCount === 1 ? "" : "s"}` : "No reviews yet"],
              ["Services", t.categoryIds.map(categoryName).join(", ") || "—"],
              ["Covers", t.serviceDistricts.join(", ") || "—"],
              ["Experience", `${t.yearsOfExperience} years`],
              ["Skills", t.skills.join(", ") || "—"],
            ]}
          />
        </Panel>
        <Panel title="Contact">
          <ContactReveal type="technician" id={uid} contact={t.contact} />
        </Panel>
        <Panel title="Documents" description="Private. Each time one is opened, your name is recorded.">
          <DocumentList documents={t.documents} />
        </Panel>
        <Panel title="Qualifications">
          <div className="space-y-3 text-sm">
            <p className="whitespace-pre-line text-foreground">{t.qualifications ?? "None given."}</p>
            {t.certifications.length > 0 ? (
              <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                {t.certifications.map((c) => (
                  <li key={`${c.name}-${c.year}`}>
                    {[c.name, c.issuer, c.year].filter(Boolean).join(", ")} <span className="text-xs">(stated by the technician)</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {t.hasApplication ? (
              <Link href={adminLinks.application(uid)} className="inline-block font-medium text-primary hover:underline">
                Open their application
              </Link>
            ) : null}
          </div>
        </Panel>
        <Panel title="Recent jobs">
          <JobList jobs={t.jobs} empty="No jobs yet." />
        </Panel>
        <Panel title="Support cases about their jobs">
          <AdminCaseList cases={t.cases} empty="No cases." />
        </Panel>
      </div>

      <Panel title="Verification and account history" description="Decisions, suspensions and private information opened by administrators.">
        {history === null ? (
          <SectionError />
        ) : (
          <AuditList entries={history} empty="Nothing recorded. Decisions made before the audit log was added aren't listed." />
        )}
      </Panel>
    </div>
  );
}
