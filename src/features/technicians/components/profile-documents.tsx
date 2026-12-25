"use client";

import { ExternalLink, FileText, Lock, Paperclip, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useClientAuth } from "@/features/auth/components/firebase-auth-provider";
import { storagePaths } from "@/lib/firestore/collections";
import { safeObjectName, uploadFile } from "@/lib/firebase/upload";
import { useT } from "#i18n";

import { ALLOWED_DOCUMENT_TYPES, MAX_DOCUMENT_BYTES } from "../schemas";
import { addTechnicianDocumentsAction, discardDocumentAction, removeTechnicianDocumentAction } from "../server/actions";
import { MAX_PROFILE_DOCUMENTS } from "../types";

type DocumentLink = { path: string; name: string; url: string | null };

/**
 * Private documents in technicianDocuments/{uid}/ (owner + admins only, per
 * Storage Rules). The browser uploads; the server re-checks type, size and
 * ownership before adding the file to the profile.
 */
export function ProfileDocuments({
  uid,
  documents,
  applicationDocuments,
}: {
  uid: string;
  documents: DocumentLink[];
  applicationDocuments: DocumentLink[];
}) {
  const t = useT();
  const router = useRouter();
  const clientAuth = useClientAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [progress, setProgress] = useState<number | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [status, setStatus] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const full = documents.length >= MAX_PROFILE_DOCUMENTS;

  async function onFile(file: File | undefined) {
    if (!file) return;
    setStatus(null);
    if (!(ALLOWED_DOCUMENT_TYPES as readonly string[]).includes(file.type)) {
      return setStatus({ tone: "error", text: t("Upload a PDF, JPG, PNG or WebP file.") });
    }
    if (file.size > MAX_DOCUMENT_BYTES) return setStatus({ tone: "error", text: t("Each document must be smaller than 10 MB.") });
    setProgress(0);
    let path: string | null = null;
    try {
      path = await uploadFile(`${storagePaths.technicianDocumentPrefix(uid)}${safeObjectName(file)}`, file, setProgress);
      const result = await addTechnicianDocumentsAction({ paths: [path] });
      if (!result.ok) {
        await discardDocumentAction({ path }).catch(() => {});
        setStatus({ tone: "error", text: result.error });
      } else {
        setStatus({ tone: "success", text: t("Document added.") });
        router.refresh();
      }
    } catch {
      if (path) await discardDocumentAction({ path }).catch(() => {});
      setStatus({ tone: "error", text: t("Upload failed. Please try again.") });
    } finally {
      setProgress(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function remove(path: string) {
    setStatus(null);
    setRemoving(path);
    startTransition(async () => {
      const result = await removeTechnicianDocumentAction({ path }).catch(() => ({
        ok: false as const,
        error: t("We couldn't reach Handy Ceylon. Try again."),
      }));
      setRemoving(null);
      if (!result.ok) setStatus({ tone: "error", text: result.error });
      else router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <p className="flex gap-2 text-sm text-muted-foreground">
        <Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        {t("Only you and Handy Ceylon administrators can open these files. Customers never see them.")}
      </p>

      {applicationDocuments.length > 0 ? (
        <div>
          <h3 className="text-sm font-semibold text-foreground">{t("Reviewed with your application")}</h3>
          <DocumentList documents={applicationDocuments} />
        </div>
      ) : null}

      <div>
        <h3 className="text-sm font-semibold text-foreground">{t("Added to your profile")}</h3>
        {documents.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">{t("No extra documents yet.")}</p>
        ) : (
          <DocumentList
            documents={documents}
            action={(doc) => (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={pending}
                onClick={() => remove(doc.path)}
                aria-label={t("Remove {name}", { name: doc.name })}
              >
                {removing === doc.path ? <Spinner aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
              </Button>
            )}
          />
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={ALLOWED_DOCUMENT_TYPES.join(",")}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => onFile(e.target.files?.[0])}
      />
      <div>
        <Button
          type="button"
          variant="outline"
          size="lg"
          aria-describedby={hintId}
          disabled={progress !== null || clientAuth.status !== "ready" || full}
          onClick={() => inputRef.current?.click()}
        >
          {progress !== null ? <Spinner data-icon="inline-start" aria-hidden="true" /> : <Paperclip data-icon="inline-start" aria-hidden="true" />}
          {progress !== null ? t("Uploading {progress}%", { progress }) : t("Upload document")}
        </Button>
        <p id={hintId} className="mt-2 text-xs text-muted-foreground">
          {t("Certificates, licences or training records. PDF or image, up to 10 MB each, maximum {MAX_PROFILE_DOCUMENTS}.", { MAX_PROFILE_DOCUMENTS })}
        </p>
      </div>
      {status ? <FormAlert tone={status.tone}>{status.text}</FormAlert> : null}
    </div>
  );
}

function DocumentList({ documents, action }: { documents: DocumentLink[]; action?: (doc: DocumentLink) => React.ReactNode }) {
  const t = useT();
  return (
    <ul className="mt-2 divide-y rounded-md border">
      {documents.map((doc) => (
        <li key={doc.path} className="flex items-center gap-3 px-3 py-2.5 text-sm">
          <FileText className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{doc.name}</span>
          {doc.url ? (
            <a
              href={doc.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              {t("Open")}{" "}<ExternalLink className="size-3.5" aria-hidden="true" />
              <span className="sr-only"> {doc.name}</span>
            </a>
          ) : (
            <span className="text-muted-foreground">{t("Unavailable")}</span>
          )}
          {action?.(doc)}
        </li>
      ))}
    </ul>
  );
}
