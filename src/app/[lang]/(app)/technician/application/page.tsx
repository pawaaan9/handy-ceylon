import { ArrowRight, Info } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { PageHeader, Panel, PageSkeleton } from "@/components/app-shell/page-header";
import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { roleHomes, technicianRoutes } from "@/features/auth/redirects";
import { requireUser } from "@/features/auth/server/dal";
import { getCategoryNamer } from "@/features/catalogue/server/queries";
import {
  ApplicationStatusBadge,
  ApplicationTimeline,
} from "@/features/technicians/components/application-status-card";
import { getApplication } from "@/features/technicians/server/applications";
import { formatLocalMobile } from "@/lib/format";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Technician application") };
}

export default function TechnicianApplicationPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TechnicianApplicationPageContent />
    </Suspense>
  );
}

async function TechnicianApplicationPageContent() {
  const t = await getT();
  const user = await requireUser({ from: technicianRoutes.application });
  if (user.role === "admin") redirect(roleHomes.admin);

  const [application, categoryName] = await Promise.all([getApplication(user.uid), getCategoryNamer()]);
  if (!application) redirect(technicianRoutes.register);

  const status = application.applicationStatus;
  const categoryNames = application.serviceCategoryIds
    .map((id) => t(categoryName(id)))
    .join(", ");

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title={t("Technician application")}
        description={t("Submitted by {name}", { name: application.displayName })}
        actions={<ApplicationStatusBadge status={status} />}
      />

      {status === "approved" ? (
        <FormAlert tone="success" title={t("You're approved")}>
          {t("Your technician account is active.")}
          {user.role === "technician" ? (
            <div className="mt-3">
              <Button asChild size="lg">
                <Link href={roleHomes.technician}>
                  {t("Go to technician dashboard")}
                  <ArrowRight data-icon="inline-end" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          ) : null}
        </FormAlert>
      ) : null}

      {status === "rejected" ? (
        <FormAlert tone="error" title={t("Your application wasn't approved this time")}>
          <p>{application.rejectionReason ?? t("Please review your details and try again.")}</p>
          <p className="mt-2">
            {t("You can update your details or documents and resubmit. If you think this is a mistake, contact Handy Ceylon support from your registered email address.")}
          </p>
          <div className="mt-3">
            <Button asChild size="lg">
              <Link href={technicianRoutes.register}>{t("Update and resubmit")}</Link>
            </Button>
          </div>
        </FormAlert>
      ) : null}

      {status === "info_requested" ? (
        <FormAlert tone="info" title={t("We need a little more from you")}>
          <p className="whitespace-pre-line">
            {application.requestedInformation ?? t("Please add the documents our team asked for.")}
          </p>
          <p className="mt-2">
            {t("Your application is paused until you resubmit it. Upload the documents (or update your details) and send it back for review.")}
          </p>
          <div className="mt-3">
            <Button asChild size="lg">
              <Link href={technicianRoutes.register}>{t("Add documents and resubmit")}</Link>
            </Button>
          </div>
        </FormAlert>
      ) : null}

      {status === "pending" || status === "under_review" ? (
        <FormAlert tone="info" title={t("We're reviewing your application")}>
          {t("You'll keep using Handy Ceylon as a customer while we check your details. We'll update this page when a decision is made — technician tools unlock only after approval.")}
        </FormAlert>
      ) : null}

      <div className="grid gap-5 md:grid-cols-[1fr_1.4fr]">
        <Panel title={t("Progress")}>
          <ApplicationTimeline
            status={status}
            submittedAt={application.submittedAt}
            reviewedAt={application.reviewedAt}
          />
        </Panel>
        <Panel title={t("Your details")}>
          <dl className="grid gap-x-4 gap-y-3 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-muted-foreground">{t("Mobile")}</dt>
            <dd className="text-foreground">{formatLocalMobile(application.phoneNumber)}</dd>
            <dt className="text-muted-foreground">{t("Experience")}</dt>
            <dd className="text-foreground">{t("{yearsOfExperience} years", { yearsOfExperience: application.yearsOfExperience })}</dd>
            <dt className="text-muted-foreground">{t("Services")}</dt>
            <dd className="text-foreground">{categoryNames}</dd>
            <dt className="text-muted-foreground">{t("Based in")}</dt>
            <dd className="text-foreground">
              {application.city}, {t(application.district)}
            </dd>
            <dt className="text-muted-foreground">{t("Service areas")}</dt>
            <dd className="text-foreground">{application.serviceAreas.map((area) => t(area)).join(", ")}</dd>
            <dt className="text-muted-foreground">{t("Documents")}</dt>
            <dd className="text-foreground">{t("{count} attached", { count: application.qualificationDocumentPaths.length })}</dd>
          </dl>
          {status === "pending" || status === "under_review" ? (
            <p className="mt-5 flex gap-2 border-t pt-4 text-xs text-muted-foreground">
              <Info className="size-4 shrink-0" aria-hidden="true" />
              {t("Details are locked while under review.")}
            </p>
          ) : null}
        </Panel>
      </div>
    </div>
  );
}
