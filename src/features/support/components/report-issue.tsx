import { EvidenceForm } from "@/features/attachments/components/evidence-form";
import { formatDate } from "@/lib/format";

import { openCaseAction } from "../server/actions";
import { MAX_SUPPORT_FILES, supportCategories, supportCategoryLabels } from "../types";

/**
 * A button that opens the form for a new support case. On a booking it's about
 * that booking; elsewhere the customer picks one. The server checks that the
 * booking is theirs.
 */
export function ReportIssue({
  uid,
  tone = "default",
  ...about
}: {
  uid: string;
  tone?: "default" | "outline";
} & ({ bookingId: string } | { bookings: { id: string; title: string; createdAt: string }[] })) {
  return (
    <EvidenceForm
      action={openCaseAction}
      uid={uid}
      values={"bookingId" in about ? { bookingId: about.bookingId } : undefined}
      fields={[
        ...("bookings" in about
          ? [
              {
                name: "bookingId",
                label: "Which booking?",
                type: "select" as const,
                options: about.bookings.map((b) => ({ value: b.id, label: `${b.title} (${formatDate(b.createdAt)})` })),
              },
            ]
          : []),
        {
          name: "category",
          label: "What is it about?",
          type: "select",
          options: supportCategories.map((value) => ({ value, label: supportCategoryLabels[value] })),
        },
        {
          name: "description",
          label: "What happened?",
          type: "textarea",
          maxLength: 2000,
          description: "Include dates, amounts and what you'd like us to do. Never include card numbers or passwords.",
        },
      ]}
      maxFiles={MAX_SUPPORT_FILES}
      openLabel="Report an issue"
      tone={tone}
      intro="Only Handy Ceylon sees this. The technician isn't told that you wrote to us."
      note="Reporting an issue doesn't cancel the job or start a refund by itself. We read it and reply on the case."
      submitLabel="Send to Handy Ceylon"
      doneBase="/customer/support"
    />
  );
}
