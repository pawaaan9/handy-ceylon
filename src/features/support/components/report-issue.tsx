import { EvidenceForm } from "@/features/attachments/components/evidence-form";
import { formatDate } from "@/lib/format";
import { useT } from "#i18n";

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
  const t = useT();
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
                label: t("Which booking?"),
                type: "select" as const,
                options: about.bookings.map((b) => ({ value: b.id, label: `${b.title} (${formatDate(b.createdAt, t.locale)})` })),
              },
            ]
          : []),
        {
          name: "category",
          label: t("What is it about?"),
          type: "select",
          options: supportCategories.map((value) => ({ value, label: supportCategoryLabels[value] })),
        },
        {
          name: "description",
          label: t("What happened?"),
          type: "textarea",
          maxLength: 2000,
          description: t("Include dates, amounts and what you'd like us to do. Never include card numbers or passwords."),
        },
      ]}
      maxFiles={MAX_SUPPORT_FILES}
      openLabel={t("Report an issue")}
      tone={tone}
      intro={t("Only Handy Ceylon sees this. The technician isn't told that you wrote to us.")}
      note={t("Reporting an issue doesn't cancel the job or start a refund by itself. We read it and reply on the case.")}
      submitLabel={t("Send to Handy Ceylon")}
      doneBase="/customer/support"
    />
  );
}
