"use client";

import { Paperclip, Send, X } from "lucide-react";
import { useId, useRef, useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useClientAuth } from "@/features/auth/components/firebase-auth-provider";
import { deleteFile, safeObjectName, uploadFile } from "@/lib/firebase/upload";
import { storagePaths } from "@/lib/firestore/collections";

import { sendMessageAction } from "../server/actions";
import { MAX_MESSAGE_ATTACHMENTS, MAX_MESSAGE_LENGTH, attachmentProblem, messageAttachmentTypes } from "../types";

/** `storagePath` is null while uploading. */
type Upload = { id: string; name: string; progress: number; storagePath: string | null };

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
  const auth = useClientAuth();
  const [pending, startTransition] = useTransition();
  const [body, setBody] = useState("");
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  /** Kept until the message is accepted, so a retry can't post twice. */
  const [clientKey, setClientKey] = useState(() => crypto.randomUUID());
  const input = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  const uploading = uploads.some((u) => !u.storagePath);

  async function attach(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (input.current) input.current.value = "";
    const problems: string[] = [];
    const accepted: { id: string; file: File }[] = [];
    for (const file of files) {
      const problem =
        uploads.length + accepted.length >= MAX_MESSAGE_ATTACHMENTS
          ? `Attach up to ${MAX_MESSAGE_ATTACHMENTS} files.`
          : attachmentProblem(file);
      if (problem) problems.push(`"${file.name}": ${problem}`);
      else accepted.push({ id: crypto.randomUUID(), file });
    }
    setErrors(problems);
    setUploads((u) => [...u, ...accepted.map(({ id, file }) => ({ id, name: file.name.slice(-120), progress: 0, storagePath: null }))]);
    const update = (id: string, change: Partial<Upload>) =>
      setUploads((u) => u.map((x) => (x.id === id ? { ...x, ...change } : x)));
    await Promise.all(
      accepted.map(async ({ id, file }) => {
        const path = `${storagePaths.messageDraftPrefix(uid, clientKey)}${id.slice(0, 8)}-${safeObjectName(file)}`;
        try {
          update(id, { storagePath: await uploadFile(path, file, (progress) => update(id, { progress })) });
        } catch {
          setUploads((u) => u.filter((x) => x.id !== id));
          setErrors((e) => [...e, `"${file.name}" failed to upload. Check your connection and try again.`]);
        }
      }),
    );
  }

  function remove(upload: Upload) {
    setUploads((u) => u.filter((x) => x.id !== upload.id));
    if (upload.storagePath) deleteFile(upload.storagePath).catch(() => {}); // best effort
  }

  function send() {
    setErrors([]);
    if (!body.trim() && uploads.length === 0) return setErrors(["Write a message"]);
    startTransition(async () => {
      const result = await sendMessageAction({
        conversationId,
        clientKey,
        body,
        attachments: uploads.map((u) => ({ storagePath: u.storagePath, name: u.name })),
      }).catch(() => ({ ok: false as const, error: "We couldn't send that. Check your connection and try again.", fieldErrors: undefined }));
      if (!result.ok) {
        const details = Object.values(result.fieldErrors ?? {});
        setErrors(details.length > 0 ? [...new Set(details)] : [result.error]);
        return;
      }
      setBody("");
      setUploads([]);
      setClientKey(crypto.randomUUID());
      onSent();
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label htmlFor={fieldId} className="sr-only">
          Message {otherName}
        </label>
        <Textarea
          id={fieldId}
          rows={2}
          maxLength={MAX_MESSAGE_LENGTH}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={`Message ${otherName} about the job`}
          className="flex-1"
        />
        <div className="flex gap-2">
          <input
            ref={input}
            type="file"
            multiple
            accept={messageAttachmentTypes.join(",")}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => attach(e.target.files)}
          />
          <Button
            type="button"
            variant="outline"
            size="icon-lg"
            aria-label="Attach photos or PDFs"
            title={`Attach up to ${MAX_MESSAGE_ATTACHMENTS} photos (JPG, PNG, WebP) or PDFs, 10 MB each`}
            disabled={pending || auth.status !== "ready" || uploads.length >= MAX_MESSAGE_ATTACHMENTS}
            onClick={() => input.current?.click()}
          >
            <Paperclip aria-hidden="true" />
          </Button>
          <Button type="button" size="lg" className="flex-1 sm:flex-none" onClick={send} disabled={pending || uploading}>
            {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : <Send data-icon="inline-start" aria-hidden="true" />}
            Send
          </Button>
        </div>
      </div>
      {uploads.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label="Files to send">
          {uploads.map((u) => (
            <li key={u.id} className="flex max-w-full items-center gap-2 rounded-lg border bg-card py-1 pr-1 pl-3 text-sm">
              <span className="min-w-0 truncate">{u.name}</span>
              {u.storagePath ? null : <span className="text-xs text-muted-foreground tabular-nums">{u.progress}%</span>}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${u.name}`}
                disabled={pending || !u.storagePath}
                onClick={() => remove(u)}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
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
