"use client";

import { Check, Eye, FilePlus2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { reviewTechnicianApplicationAction } from "@/features/technicians/server/actions";
import type { TechnicianApplicationStatus } from "@/features/technicians/types";

type Decision = "under_review" | "info_requested" | "approved" | "rejected";
/** Decisions that need a message the applicant will read. */
type Explained = "rejected" | "info_requested";

const explainCopy: Record<Explained, { label: string; hint: string; confirm: string; field: string }> = {
  rejected: {
    label: "Reason for not approving",
    hint: "The applicant sees this message and can resubmit.",
    confirm: "Confirm rejection",
    field: "rejectionReason",
  },
  info_requested: {
    label: "Documents or details you need",
    hint: "e.g. “Upload your NVQ Level 3 certificate and a photo of your trade licence.” The applicant sees this and can resubmit.",
    confirm: "Send request",
    field: "requestedInformation",
  },
};

/** Buttons are a convenience; the server re-checks admin role and transition. */
export function ApplicationReviewForm({
  applicantUid,
  allowed,
}: {
  applicantUid: string;
  allowed: TechnicianApplicationStatus[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [active, setActive] = useState<Decision | null>(null);
  const [message, setMessage] = useState("");
  const [explaining, setExplaining] = useState<Explained | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [messageError, setMessageError] = useState<string | null>(null);

  function decide(decision: Decision) {
    setError(null);
    setMessageError(null);
    setActive(decision);
    startTransition(async () => {
      const result = await reviewTechnicianApplicationAction({
        applicantUid,
        decision,
        rejectionReason: decision === "rejected" ? message : undefined,
        requestedInformation: decision === "info_requested" ? message : undefined,
      }).catch(() => ({ ok: false as const, error: "We couldn't reach Handy Ceylon. Try again.", fieldErrors: undefined }));
      if (!result.ok) {
        setError(result.error);
        const field = explaining ? explainCopy[explaining].field : null;
        setMessageError((field && result.fieldErrors?.[field]) ?? null);
        return;
      }
      setExplaining(null);
      setMessage("");
      router.refresh();
    });
  }

  if (allowed.length === 0) return null;

  if (explaining) {
    const copy = explainCopy[explaining];
    return (
      <div className="space-y-3">
        {error ? <FormAlert tone="error">{error}</FormAlert> : null}
        <Field data-invalid={Boolean(messageError)}>
          <FieldLabel htmlFor="decisionMessage">{copy.label}</FieldLabel>
          <Textarea
            id="decisionMessage"
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            aria-invalid={Boolean(messageError)}
          />
          <FieldDescription>{copy.hint}</FieldDescription>
          {messageError ? <FieldError>{messageError}</FieldError> : null}
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={explaining === "rejected" ? "destructive" : "default"}
            size="lg"
            disabled={pending}
            onClick={() => decide(explaining)}
          >
            {pending && active === explaining ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
            {copy.confirm}
          </Button>
          <Button variant="ghost" size="lg" disabled={pending} onClick={() => setExplaining(null)}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
      <div className="flex flex-wrap gap-2">
        {allowed.includes("approved") ? (
          <Button size="lg" disabled={pending} onClick={() => decide("approved")}>
            {pending && active === "approved" ? (
              <Spinner data-icon="inline-start" aria-hidden="true" />
            ) : (
              <Check data-icon="inline-start" aria-hidden="true" />
            )}
            Approve
          </Button>
        ) : null}
        {allowed.includes("under_review") ? (
          <Button variant="outline" size="lg" disabled={pending} onClick={() => decide("under_review")}>
            {pending && active === "under_review" ? (
              <Spinner data-icon="inline-start" aria-hidden="true" />
            ) : (
              <Eye data-icon="inline-start" aria-hidden="true" />
            )}
            Mark under review
          </Button>
        ) : null}
        {allowed.includes("info_requested") ? (
          <Button variant="outline" size="lg" disabled={pending} onClick={() => setExplaining("info_requested")}>
            <FilePlus2 data-icon="inline-start" aria-hidden="true" />
            Request documents
          </Button>
        ) : null}
        {allowed.includes("rejected") ? (
          <Button variant="outline" size="lg" disabled={pending} onClick={() => setExplaining("rejected")}>
            <X data-icon="inline-start" aria-hidden="true" />
            Reject
          </Button>
        ) : null}
      </div>
    </div>
  );
}
