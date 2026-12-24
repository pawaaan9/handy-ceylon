"use client";

import { EvidenceForm } from "@/features/attachments/components/evidence-form";

import { replyToCaseAction } from "../server/actions";
import { MAX_SUPPORT_FILES } from "../types";

/** Adds a message to a case. `sharedWith` says who else reads it. */
export function ReplyForm({ caseId, uid, sharedWith }: { caseId: string; uid: string; sharedWith: string }) {
  return (
    <EvidenceForm
      action={replyToCaseAction}
      uid={uid}
      values={{ caseId }}
      fields={[{ name: "body", label: "Add a message", type: "textarea", maxLength: 2000, description: `Seen by ${sharedWith}.` }]}
      maxFiles={MAX_SUPPORT_FILES}
      submitLabel="Send"
    />
  );
}
