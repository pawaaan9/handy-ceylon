import { ActionForm } from "@/components/forms/action-form";
import { reviewTechnicianApplicationAction } from "@/features/technicians/server/actions";
import type { TechnicianApplicationStatus } from "@/features/technicians/types";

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
              label: "What did you check?",
              type: "textarea",
              placeholder: "e.g. NVQ Level 3 certificate and national ID match the application",
              description: "Kept in the audit log. The applicant doesn't see it.",
            },
          ]}
          openLabel="Approve"
          title="Approve this technician"
          submitLabel="Approve technician"
          intro="They become a technician straight away and can answer requests in their districts."
        />
      ) : null}
      {allowed.includes("under_review") ? (
        <ActionForm
          action={reviewTechnicianApplicationAction}
          values={decide("under_review")}
          openLabel="Mark under review"
          submitLabel="Mark under review"
          tone="outline"
          intro="Shows the applicant that someone is checking their application."
        />
      ) : null}
      {allowed.includes("info_requested") ? (
        <ActionForm
          action={reviewTechnicianApplicationAction}
          values={decide("info_requested")}
          fields={[
            {
              name: "requestedInformation",
              label: "Documents or details you need",
              type: "textarea",
              placeholder: "e.g. Upload your NVQ Level 3 certificate and a photo of your trade licence",
              description: "The applicant sees this and can send the application again.",
            },
          ]}
          openLabel="Request information"
          title="Request more information"
          submitLabel="Send request"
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
              label: "Reason for not approving",
              type: "textarea",
              description: "The applicant sees this and can send the application again.",
            },
          ]}
          openLabel="Reject"
          title="Reject this application"
          submitLabel="Reject application"
          tone="destructive"
        />
      ) : null}
    </div>
  );
}
