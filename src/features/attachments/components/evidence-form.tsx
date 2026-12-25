"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";

import { ActionFields, runFormAction, type ActionField } from "@/components/forms/action-form";
import { FormAlert } from "@/components/forms/form-alert";
import { FormDialog, FormDialogFooter, useFormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/action-result";
import { storagePaths } from "@/lib/firestore/collections";
import { useT } from "#i18n";

import { useUploads } from "../use-uploads";
import { AttachButton, UploadList } from "./upload-controls";

type EvidenceFormProps = {
  action: (values: unknown) => Promise<ActionResult<{ id: string } | undefined>>;
  uid: string;
  /** Fixed values sent with the form. */
  values?: Record<string, string>;
  fields: ActionField[];
  maxFiles: number;
  submitLabel: string;
  /** Where to go afterwards: the new record's id is added to it. */
  doneBase?: string;
  /** Asks for a photo instead of offering to attach files. */
  photosOnly?: boolean;
};

/**
 * A form with fields and files, for problems and support cases. With
 * `openLabel` it's a button that opens the form in a pop-up; without, the form
 * is part of the page. Like ActionForm, it keeps one submission key until it's
 * accepted, so a retry can't send twice; the key also names the folder its
 * files go to.
 */
export function EvidenceForm({
  openLabel,
  title = openLabel,
  intro,
  note,
  tone = "default",
  ...form
}: EvidenceFormProps & {
  openLabel?: string;
  /** Heading of the pop-up, when the button's own words don't say enough. */
  title?: string;
  intro?: React.ReactNode;
  /** Shown under the fields. */
  note?: React.ReactNode;
  tone?: "default" | "outline";
}) {
  if (!openLabel) {
    return (
      <div className="space-y-4">
        {intro ? <div className="text-sm text-muted-foreground">{intro}</div> : null}
        <EvidenceFormBody {...form} note={note} />
      </div>
    );
  }
  return (
    <FormDialog
      title={title ?? openLabel}
      description={intro}
      trigger={
        <Button type="button" size="lg" variant={tone}>
          {openLabel}
        </Button>
      }
    >
      <EvidenceFormBody {...form} note={note} />
    </FormDialog>
  );
}

function EvidenceFormBody({
  action,
  uid,
  values = {},
  fields,
  maxFiles,
  submitLabel,
  doneBase,
  photosOnly = false,
  note,
}: EvidenceFormProps & { note?: React.ReactNode }) {
  const t = useT();
  const router = useRouter();
  const dialog = useFormDialog();
  const formId = useId();
  const [pending, startTransition] = useTransition();
  const [submissionKey, setSubmissionKey] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const uploads = useUploads({ draftPrefix: storagePaths.evidenceDraftPrefix(uid, submissionKey), max: maxFiles, photosOnly });

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const entered = Object.fromEntries(new FormData(form));
    setError(null);
    setFieldErrors({});
    uploads.clearProblems();
    startTransition(async () => {
      const result = await runFormAction(action, { ...entered, ...values, submissionKey, attachments: uploads.values });
      if (!result.ok) {
        setError(result.fieldErrors?.attachments ?? result.error);
        setFieldErrors(result.fieldErrors ?? {});
        if (dialog) dialog.refreshOnClose();
        else router.refresh();
        return;
      }
      if (dialog) {
        dialog.close();
      } else {
        form.reset();
        uploads.reset();
        setSubmissionKey(crypto.randomUUID());
      }
      if (doneBase && result.data?.id) router.push(`${doneBase}/${result.data.id}`);
      else router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <ActionFields formId={formId} fields={fields} errors={fieldErrors} />
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <AttachButton uploads={uploads} disabled={pending}>
            {photosOnly ? t("Choose a photo") : t("Add photos or PDFs")}
          </AttachButton>
          <span className="text-sm text-muted-foreground">{photosOnly ? t("JPG, PNG or WebP, up to 10 MB.") : t("Optional. Up to {maxFiles} files, 10 MB each.", { maxFiles })}</span>
        </div>
        <UploadList uploads={uploads} disabled={pending} />
      </div>
      {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
      <FormDialogFooter pending={pending} disabled={uploads.uploading}>
        {submitLabel}
      </FormDialogFooter>
    </form>
  );
}
