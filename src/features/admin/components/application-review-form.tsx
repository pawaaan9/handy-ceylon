import { ActionForm } from "@/components/forms/action-form";
import { reviewTechnicianApplicationAction } from "@/features/technicians/server/actions";
import type { TechnicianApplicationStatus } from "@/features/technicians/types";
import { useT } from "#i18n";

/**
 * The decisions the state machine allows now, each confirmed with its reason.
 * The server checks the role, the step and which submission was looked at.
 */
export function ApplicationReviewForm({
  applicantUid,
  submission,
  allowed,
}: {
  applicantUid: string;
  submission: number;
  allowed: TechnicianApplicationStatus[];
}) {
  const t = useT();
  const decide = (decision: TechnicianApplicationStatus) => ({ applicantUid, submission, decision });
  return (
    <div className="flex flex-wrap items-start gap-2">
      {allowed.includes("approved") ? (
        <ActionForm
          action={reviewTechnicianApplicationAction}
          values={decide("approved")}
          fields={[
            {
              name: "approvalNote",
              label: t("What did you check?"),
              type: "textarea",
              placeholder: t("e.g. NVQ Level 3 certificate and national ID match the application"),
              description: t("Kept in the audit log. The applicant doesn't see it."),
            },
          ]}
          openLabel={t("Approve")}
          title={t("Approve this technician")}
          submitLabel={t("Approve technician")}
          intro={t("They become a technician straight away and can answer requests in their districts.")}
        />
      ) : null}
      {allowed.includes("under_review") ? (
        <ActionForm
          action={reviewTechnicianApplicationAction}
          values={decide("under_review")}
          openLabel={t("Mark under review")}
          submitLabel={t("Mark under review")}
          tone="outline"
          intro={t("Shows the applicant that someone is checking their application.")}
        />
      ) : null}
      {allowed.includes("info_requested") ? (
        <ActionForm
          action={reviewTechnicianApplicationAction}
          values={decide("info_requested")}
          fields={[
            {
              name: "requestedInformation",
              label: t("Documents or details you need"),
              type: "textarea",
              placeholder: t("e.g. Upload your NVQ Level 3 certificate and a photo of your trade licence"),
              description: t("The applicant sees this and can send the application again."),
            },
          ]}
          openLabel={t("Request information")}
          title={t("Request more information")}
          submitLabel={t("Send request")}
          tone="outline"
        />
      ) : null}
      {allowed.includes("rejected") ? (
        <ActionForm
          action={reviewTechnicianApplicationAction}
          values={decide("rejected")}
          fields={[
            {
              name: "rejectionReason",
              label: t("Reason for not approving"),
              type: "textarea",
              description: t("The applicant sees this and can send the application again."),
            },
          ]}
          openLabel={t("Reject")}
          title={t("Reject this application")}
          submitLabel={t("Reject application")}
          tone="destructive"
        />
      ) : null}
    </div>
  );
}
