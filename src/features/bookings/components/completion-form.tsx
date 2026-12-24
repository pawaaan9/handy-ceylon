"use client";

import { CheckCircle2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";

import { runFormAction } from "@/components/forms/action-form";
import { FormAlert } from "@/components/forms/form-alert";
import { FormDialog, FormDialogFooter, useFormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { AttachButton, UploadList } from "@/features/attachments/components/upload-controls";
import { useUploads } from "@/features/attachments/use-uploads";
import { storagePaths } from "@/lib/firestore/collections";

import { MAX_COMPLETION_PHOTOS, type CompletionPhotoKind } from "../schemas";
import { requestCompletionAction } from "../server/actions";

const PER_KIND = MAX_COMPLETION_PHOTOS / 2;

/** The technician asks the customer to confirm the work, with notes and optional before and after photos. */
export function CompletionDialog(props: { bookingId: string; uid: string; again: boolean }) {
  return (
    <FormDialog
      size="lg"
      title="Ask the customer to confirm"
      description="They check the work and confirm it's finished, or tell you what isn't right."
      trigger={
        <Button size="lg">
          <CheckCircle2 data-icon="inline-start" aria-hidden="true" />
          {props.again ? "I've put it right" : "I've finished the work"}
        </Button>
      }
    >
      <CompletionForm {...props} />
    </FormDialog>
  );
}

function CompletionForm({ bookingId, uid, again }: { bookingId: string; uid: string; again: boolean }) {
  const router = useRouter();
  const dialog = useFormDialog();
  const fieldId = useId();
  const [pending, startTransition] = useTransition();
  /** Kept until it's accepted, so a retry can't ask twice. */
  const [submissionKey] = useState(() => crypto.randomUUID());
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notesError, setNotesError] = useState<string | null>(null);
  const draftPrefix = storagePaths.evidenceDraftPrefix(uid, submissionKey);
  const before = useUploads({ draftPrefix, max: PER_KIND, photosOnly: true });
  const after = useUploads({ draftPrefix, max: PER_KIND, photosOnly: true });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotesError(null);
    startTransition(async () => {
      const withKind = (kind: CompletionPhotoKind, values: typeof before.values) => values.map((v) => ({ ...v, kind }));
      const result = await runFormAction(requestCompletionAction, {
        bookingId,
        submissionKey,
        notes,
        photos: [...withKind("before", before.values), ...withKind("after", after.values)],
      });
      if (!result.ok) {
        setNotesError(result.fieldErrors?.notes ?? null);
        if (!result.fieldErrors?.notes) setError(result.fieldErrors?.attachments ?? result.error);
        dialog?.refreshOnClose();
        return;
      }
      dialog?.close();
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field data-invalid={Boolean(notesError)}>
        <FieldLabel htmlFor={fieldId}>{again ? "What did you put right?" : "What did you do?"}</FieldLabel>
        <Textarea
          id={fieldId}
          rows={4}
          maxLength={2000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          aria-invalid={Boolean(notesError)}
          placeholder="e.g. Replaced the cracked elbow joint and resealed both taps. Tested for 15 minutes with no leaks."
        />
        {notesError ? <FieldError>{notesError}</FieldError> : null}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        {(
          [
            ["Before", before],
            ["After", after],
          ] as const
        ).map(([label, uploads]) => (
          <div key={label} className="space-y-2">
            <p className="text-sm font-medium text-foreground">
              {label} <span className="font-normal text-muted-foreground">(optional, up to {PER_KIND})</span>
            </p>
            <AttachButton uploads={uploads} photosOnly disabled={pending}>{`Add ${label.toLowerCase()} photos`}</AttachButton>
            <UploadList uploads={uploads} disabled={pending} label={`${label} photos to send`} />
          </div>
        ))}
      </div>
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
      <FormDialogFooter pending={pending} disabled={before.uploading || after.uploading}>
        Ask the customer to confirm
      </FormDialogFooter>
    </form>
  );
}
