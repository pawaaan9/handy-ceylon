"use client";

import { EvidenceForm } from "@/features/attachments/components/evidence-form";
import { useT } from "#i18n";

import { replyToCaseAction } from "../server/actions";
import { MAX_SUPPORT_FILES } from "../types";

/** Adds a message to a case. `sharedWith` says who else reads it. */
export function ReplyForm({ caseId, uid, sharedWith }: { caseId: string; uid: string; sharedWith: string }) {
  const t = useT();
  return (
    <EvidenceForm
      action={replyToCaseAction}
      uid={uid}
      values={{ caseId }}
      fields={[{ name: "body", label: t("Add a message"), type: "textarea", maxLength: 2000, description: t("Seen by {sharedWith}.", { sharedWith }) }]}
      maxFiles={MAX_SUPPORT_FILES}
      submitLabel={t("Send")}
    />
  );
}
