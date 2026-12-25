"use client";

import { Send } from "lucide-react";
import { useId, useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { AttachButton, UploadList } from "@/features/attachments/components/upload-controls";
import { useUploads } from "@/features/attachments/use-uploads";
import { storagePaths } from "@/lib/firestore/collections";
import { useT } from "#i18n";

import { sendMessageAction } from "../server/actions";
import { MAX_MESSAGE_ATTACHMENTS, MAX_MESSAGE_LENGTH } from "../types";

/** Writes a message, optionally with files. Files go to the sender's own draft folder first; the server checks them again. */
export function MessageComposer({
  conversationId,
  uid,
  otherName,
  onSent,
}: {
  conversationId: string;
  uid: string;
  otherName: string;
  onSent: () => void;
}) {
  const t = useT();
  const [pending, startTransition] = useTransition();
  const [body, setBody] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  /** Kept until the message is accepted, so a retry can't post twice. */
  const [clientKey, setClientKey] = useState(() => crypto.randomUUID());
  const uploads = useUploads({ draftPrefix: storagePaths.messageDraftPrefix(uid, clientKey), max: MAX_MESSAGE_ATTACHMENTS });
  const fieldId = useId();

  function send() {
    setErrors([]);
    uploads.clearProblems();
    if (!body.trim() && uploads.uploads.length === 0) return setErrors([t("Write a message")]);
    startTransition(async () => {
      const result = await sendMessageAction({ conversationId, clientKey, body, attachments: uploads.values }).catch(() => ({
        ok: false as const,
        error: t("We couldn't send that. Check your connection and try again."),
        fieldErrors: undefined,
      }));
      if (!result.ok) {
        const details = Object.values(result.fieldErrors ?? {});
        setErrors(details.length > 0 ? [...new Set(details)] : [result.error]);
        return;
      }
      setBody("");
      uploads.reset();
      setClientKey(crypto.randomUUID());
      onSent();
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label htmlFor={fieldId} className="sr-only">
          {t("Message {otherName}", { otherName })}
        </label>
        <Textarea
          id={fieldId}
          rows={2}
          maxLength={MAX_MESSAGE_LENGTH}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={t("Message {otherName} about the job", { otherName })}
          className="flex-1"
        />
        <div className="flex gap-2">
          <AttachButton
            uploads={uploads}
            iconOnly
            disabled={pending}
            title={t("Attach up to {MAX_MESSAGE_ATTACHMENTS} photos (JPG, PNG, WebP) or PDFs, 10 MB each", { MAX_MESSAGE_ATTACHMENTS })}
          >
            {t("Attach photos or PDFs")}
          </AttachButton>
          <Button type="button" size="lg" className="flex-1 sm:flex-none" onClick={send} disabled={pending || uploads.uploading}>
            {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : <Send data-icon="inline-start" aria-hidden="true" />}
            {t("Send")}
          </Button>
        </div>
      </div>
      <UploadList uploads={uploads} disabled={pending} />
      <div aria-live="polite" className="space-y-2">
        {errors.map((e) => (
          <FormAlert key={e} tone="error">
            {e}
          </FormAlert>
        ))}
      </div>
    </div>
  );
}
