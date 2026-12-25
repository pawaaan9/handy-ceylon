import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader, Panel, PageSkeleton } from "@/components/app-shell/page-header";
import { SectionError } from "@/components/app-shell/states";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ApplicationReviewForm } from "@/features/admin/components/application-review-form";
import { AuditList } from "@/features/admin/components/audit-list";
import { ContactReveal } from "@/features/admin/components/contact-reveal";
import { DocumentList } from "@/features/admin/components/people-ui";
import { adminLinks } from "@/features/admin/links";
import { listAuditFor } from "@/features/admin/server/audit";
import { requireRole } from "@/features/auth/server/dal";
import { getCategoryNamer } from "@/features/catalogue/server/queries";
import { ApplicationStatusBadge } from "@/features/technicians/components/application-status-card";
import { getApplication, technicianExists } from "@/features/technicians/server/applications";
import { documentViews } from "@/features/technicians/server/documents";
import { applicationTransitions } from "@/features/technicians/types";
import { formatDate, initials, maskEmail, maskMobile } from "@/lib/format";
import { nextStatuses } from "@/lib/state-machine";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Review application") };
}

export default function ApplicationDetailPage(props: PageProps<"/[lang]/admin/technician-applications/[uid]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ApplicationDetailPageContent {...props} />
    </Suspense>
  );
}

async function ApplicationDetailPageContent({
  params,
}: PageProps<"/[lang]/admin/technician-applications/[uid]">) {
  const t = await getT();
  const { uid } = await params;
  const user = await requireRole(["admin"], { from: `/admin/technician-applications/${uid}` });
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) notFound();
  const application = await getApplication(uid);
  if (!application) notFound();

  const [categoryName, isTechnician, history] = await Promise.all([
    getCategoryNamer(),
    technicianExists(uid),
    listAuditFor(user, uid).catch((error) => {
      console.error("[admin] application history failed", error);
      return null;
    }),
  ]);
  const allowed = nextStatuses(applicationTransitions, application.applicationStatus, "admin");

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Button asChild variant="ghost" size="lg" className="-ml-2.5">
        <Link href={`/admin/technician-applications?status=${application.applicationStatus}`}>
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          {t("All applications")}
        </Link>
      </Button>

      <PageHeader
        media={
          <Avatar className="size-14 border">
            <AvatarImage src={application.photoURL} alt="" className="object-cover" />
            <AvatarFallback>{initials(application.displayName)}</AvatarFallback>
          </Avatar>
        }
        title={application.displayName}
        description={t("Submitted {submittedAt}{value}", { submittedAt: formatDate(application.submittedAt, t.locale), value: application.submissionCount > 1 ? t(" · resubmission #{submissionCount}", { submissionCount: application.submissionCount }) : "" })}
        actions={<ApplicationStatusBadge status={application.applicationStatus} />}
      />

      {application.applicationStatus === "info_requested" && application.requestedInformation ? (
        <Panel title={t("Documents requested")} description={t("Waiting for the applicant to resubmit.")}>
          <p className="text-sm whitespace-pre-line text-muted-foreground">{application.requestedInformation}</p>
        </Panel>
      ) : null}

      {allowed.length > 0 ? (
        <Panel title={t("Decision")} description={t("Every decision is recorded with your name and reason.")}>
          {uid === user.uid ? (
            <p className="text-sm text-muted-foreground">{t("This is your own application, so another administrator has to decide it.")}</p>
          ) : (
            <ApplicationReviewForm applicantUid={uid} submission={application.submissionCount} allowed={allowed} />
          )}
        </Panel>
      ) : application.applicationStatus === "rejected" && application.rejectionReason ? (
        <Panel title={t("Rejection reason")}>
          <p className="text-sm text-muted-foreground">{application.rejectionReason}</p>
        </Panel>
      ) : null}

      {isTechnician ? (
        <Panel title={t("Technician account")} description={t("Approved. Suspensions, jobs and later documents are on the technician's page.")}>
          <Button asChild variant="outline" size="lg">
            <Link href={adminLinks.technician(uid)}>{t("Open the technician's page")}</Link>
          </Button>
        </Panel>
      ) : null}

      <div className="grid gap-5 md:grid-cols-2">
        <Panel title={t("Contact and area")}>
          <ContactReveal
            type="application"
            id={uid}
            contact={{ email: maskEmail(application.email), phoneNumber: maskMobile(application.phoneNumber) }}
          />
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-3 border-t pt-4 text-sm">
            <dt className="text-muted-foreground">{t("Based in")}</dt>
            <dd className="text-foreground">
              {application.city}, {t(application.district)}
            </dd>
            <dt className="text-muted-foreground">{t("Travels to")}</dt>
            <dd className="text-foreground">{application.serviceAreas.map((area) => t(area)).join(", ")}</dd>
          </dl>
        </Panel>
        <Panel title={t("Experience")}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-3 text-sm">
            <dt className="text-muted-foreground">{t("Years")}</dt>
            <dd className="text-foreground">{application.yearsOfExperience}</dd>
            <dt className="text-muted-foreground">{t("Services")}</dt>
            <dd className="text-foreground">
              {application.serviceCategoryIds
                .map((id) => t(categoryName(id)))
                .join(", ")}
            </dd>
            <dt className="text-muted-foreground">{t("Skills")}</dt>
            <dd className="text-foreground">{application.skills.join(", ")}</dd>
          </dl>
        </Panel>
      </div>

      <Panel title={t("Introduction")}>
        <p className="text-sm leading-relaxed whitespace-pre-line text-foreground">
          {application.professionalIntroduction}
        </p>
        {application.qualifications ? (
          <>
            <h3 className="mt-5 text-sm font-semibold text-foreground">{t("Qualifications")}</h3>
            <p className="mt-1 text-sm leading-relaxed whitespace-pre-line text-muted-foreground">
              {application.qualifications}
            </p>
          </>
        ) : null}
      </Panel>

      <Panel title={t("Documents")} description={t("Private. Each time one is opened, your name is recorded.")}>
        <DocumentList documents={documentViews(uid, application.qualificationDocumentPaths, "application")} />
      </Panel>

      <Panel title={t("Decision history")} description={t("Every decision on this application, including earlier submissions.")}>
        {history === null ? (
          <SectionError />
        ) : (
          <AuditList entries={history} empty={t("Nothing recorded. Decisions made before the audit log was added aren't listed.")} />
        )}
      </Panel>
    </div>
  );
}
