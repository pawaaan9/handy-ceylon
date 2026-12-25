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
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Technician") };
}

export default function AdminTechnicianPage(props: PageProps<"/[lang]/admin/technicians/[uid]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/[lang]/admin/technicians/[uid]">) {
  const t = await getT();
  const { uid } = await params;
  const user = await requireRole(["admin"], { from: `/admin/technicians/${uid}` });
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) notFound();
  const [tech, history, categoryName] = await Promise.all([
    getAdminTechnician(user, uid),
    listAuditFor(user, uid).catch((error) => {
      console.error("[admin] technician history failed", error);
      return null;
    }),
    getCategoryNamer(),
  ]);
  if (!tech) notFound();
  const suspended = tech.verificationStatus === "suspended";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href="/admin/technicians" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t("All technicians")}
      </Link>
      <PageHeader
        media={
          <Avatar className="size-14 border">
            <AvatarImage src={tech.photoURL ?? undefined} alt="" className="object-cover" />
            <AvatarFallback>{initials(tech.displayName)}</AvatarFallback>
          </Avatar>
        }
        title={tech.displayName}
        description={t("{city}, {district} · technician since {approvedAt}", { city: tech.city, district: t(tech.district), approvedAt: tech.approvedAt ? formatDate(tech.approvedAt, t.locale) : t("an unknown date") })}
        actions={
          <>
            <Pill tone={suspended ? "red" : "green"}>{t(verificationStatusLabels[tech.verificationStatus])}</Pill>
            <Pill tone={tech.availability === "online" ? "green" : "grey"}>{tech.availability === "online" ? t("Online") : t("Offline")}</Pill>
          </>
        }
      />

      <Panel
        title={t("Verification")}
        description={tech.approvedByName ? t("Approved by {name} on {date}.", { name: tech.approvedByName, date: tech.approvedAt ? formatDate(tech.approvedAt, t.locale) : t("an unknown date") }) : undefined}
      >
        <div className="space-y-4">
          {tech.suspension ? (
            <FormAlert tone="error" title={tech.suspension.at ? t("Suspended on {date}", { date: formatDate(tech.suspension.at, t.locale) }) : t("Suspended")}>
              {tech.suspension.reason}
            </FormAlert>
          ) : null}
          {uid === user.uid ? (
            <p className="text-sm text-muted-foreground">{t("This is your own account, so another administrator has to change its status.")}</p>
          ) : suspended ? (
            <ActionForm
              action={reinstateTechnicianAction}
              values={{ technicianUid: uid }}
              fields={[{ name: "reason", label: t("Why can they work again?"), type: "textarea", description: t("Kept in the audit log. The technician doesn't see it.") }]}
              openLabel={t("Reactivate technician")}
              submitLabel={t("Reactivate technician")}
              intro={t("They can go online and answer requests again straight away.")}
            />
          ) : (
            <ActionForm
              action={suspendTechnicianAction}
              values={{ technicianUid: uid }}
              fields={[{ name: "reason", label: t("Reason for suspending"), type: "textarea", description: t("The technician sees this.") }]}
              openLabel={t("Suspend technician")}
              submitLabel={t("Suspend technician")}
              tone="destructive"
              intro={
                <>
                  {t("They go offline now and can't see requests, respond or move jobs forward; they can still cancel jobs. ")}
                  {tech.activeJobs > 0 ? (
                    <strong className="text-foreground">
                      {t.n(tech.activeJobs, "They have {n} job in progress, which won't be cancelled for you.", "They have {n} jobs in progress, which won't be cancelled for you.")}
                    </strong>
                  ) : (
                    t("They have no jobs in progress.")
                  )}
                </>
              }
            />
          )}
        </div>
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title={t("Work")}>
          <Facts
            items={[
              [t("Jobs in progress"), tech.activeJobs],
              [t("Jobs completed"), tech.completedJobs],
              [t("Rating"), tech.ratingCount > 0 ? t.n(tech.ratingCount, "{ratingAverage} from {n} review", "{ratingAverage} from {n} reviews", { ratingAverage: tech.ratingAverage.toFixed(1) }) : t("No reviews yet")],
              [t("Services"), tech.categoryIds.map((id) => t(categoryName(id))).join(", ") || "—"],
              [t("Covers"), tech.serviceDistricts.map((d) => t(d)).join(", ") || "—"],
              [t("Experience"), t("{yearsOfExperience} years", { yearsOfExperience: tech.yearsOfExperience })],
              [t("Skills"), tech.skills.join(", ") || "—"],
            ]}
          />
        </Panel>
        <Panel title={t("Contact")}>
          <ContactReveal type="technician" id={uid} contact={tech.contact} />
        </Panel>
        <Panel title={t("Documents")} description={t("Private. Each time one is opened, your name is recorded.")}>
          <DocumentList documents={tech.documents} />
        </Panel>
        <Panel title={t("Qualifications")}>
          <div className="space-y-3 text-sm">
            <p className="whitespace-pre-line text-foreground">{tech.qualifications ?? t("None given.")}</p>
            {tech.certifications.length > 0 ? (
              <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                {tech.certifications.map((c) => (
                  <li key={`${c.name}-${c.year}`}>
                    {[c.name, c.issuer, c.year].filter(Boolean).join(", ")} <span className="text-xs">{t("(stated by the technician)")}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {tech.hasApplication ? (
              <Link href={adminLinks.application(uid)} className="inline-block font-medium text-primary hover:underline">
                {t("Open their application")}
              </Link>
            ) : null}
          </div>
        </Panel>
        <Panel title={t("Recent jobs")}>
          <JobList jobs={tech.jobs} empty={t("No jobs yet.")} />
        </Panel>
        <Panel title={t("Support cases about their jobs")}>
          <AdminCaseList cases={tech.cases} empty={t("No cases.")} />
        </Panel>
      </div>

      <Panel title={t("Verification and account history")} description={t("Decisions, suspensions and private information opened by administrators.")}>
        {history === null ? (
          <SectionError />
        ) : (
          <AuditList entries={history} empty={t("Nothing recorded. Decisions made before the audit log was added aren't listed.")} />
        )}
      </Panel>
    </div>
  );
}
