"use client";

import { Ban, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { reinstateTechnicianAction, suspendTechnicianAction } from "@/features/technicians/server/actions";
import type { VerificationStatus } from "@/features/technicians/types";

/** Suspend (with a reason the technician sees) or reinstate. The server re-checks the admin role. */
export function TechnicianStatusForm({
  technicianUid,
  status,
}: {
  technicianUid: string;
  status: VerificationStatus;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);

  function run(kind: "suspend" | "reinstate") {
    setError(null);
    setReasonError(null);
    startTransition(async () => {
      const result = await (kind === "suspend"
        ? suspendTechnicianAction({ technicianUid, reason })
        : reinstateTechnicianAction({ technicianUid })
      ).catch(() => ({ ok: false as const, error: "We couldn't reach Handy Ceylon. Try again.", fieldErrors: undefined }));
      if (!result.ok) {
        setError(result.error);
        setReasonError(result.fieldErrors?.reason ?? null);
        return;
      }
      setOpen(false);
      setReason("");
      router.refresh();
    });
  }

  if (status === "suspended") {
    return (
      <div className="space-y-3">
        {error ? <FormAlert tone="error">{error}</FormAlert> : null}
        <Button size="lg" disabled={pending} onClick={() => run("reinstate")}>
          {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : <RotateCcw data-icon="inline-start" aria-hidden="true" />}
          Reinstate technician
        </Button>
      </div>
    );
  }

  if (!open) {
    return (
      <Button variant="outline" size="lg" onClick={() => setOpen(true)}>
        <Ban data-icon="inline-start" aria-hidden="true" />
        Suspend technician
      </Button>
    );
  }

  return (
    <div className="space-y-3">
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
      <Field data-invalid={Boolean(reasonError)}>
        <FieldLabel htmlFor="suspendReason">Reason for suspending</FieldLabel>
        <Textarea
          id="suspendReason"
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          aria-invalid={Boolean(reasonError)}
        />
        <FieldDescription>
          The technician sees this. They go offline immediately and can&apos;t see requests, respond, or move jobs
          forward until reinstated; they can still cancel jobs.
        </FieldDescription>
        {reasonError ? <FieldError>{reasonError}</FieldError> : null}
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button variant="destructive" size="lg" disabled={pending} onClick={() => run("suspend")}>
          {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
          Confirm suspension
        </Button>
        <Button variant="ghost" size="lg" disabled={pending} onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
