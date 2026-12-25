"use client";

import { useState } from "react";

import { deleteFile, safeObjectName, uploadFile } from "@/lib/firebase/upload";
import { useT } from "#i18n";

import { attachmentProblem } from "./types";

/** `storagePath` is null while uploading. */
export type Upload = { id: string; name: string; progress: number; storagePath: string | null };

/**
 * Files being attached to a form. Each goes to the sender's own draft folder
 * straight away; the server checks it again when the form is sent.
 */
export function useUploads({ draftPrefix, max, photosOnly = false }: { draftPrefix: string; max: number; photosOnly?: boolean }) {
  const t = useT();
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [problems, setProblems] = useState<string[]>([]);

  async function add(list: FileList | null) {
    const found: string[] = [];
    const accepted: { id: string; file: File }[] = [];
    for (const file of Array.from(list ?? [])) {
      const problem =
        uploads.length + accepted.length >= max ? t("Attach up to {max} files.", { max }) : attachmentProblem(file, photosOnly);
      if (problem) found.push(`"${file.name}": ${t(problem)}`);
      else accepted.push({ id: crypto.randomUUID(), file });
    }
    setProblems(found);
    setUploads((u) => [...u, ...accepted.map(({ id, file }) => ({ id, name: file.name.slice(-120), progress: 0, storagePath: null }))]);
    const update = (id: string, change: Partial<Upload>) =>
      setUploads((u) => u.map((x) => (x.id === id ? { ...x, ...change } : x)));
    await Promise.all(
      accepted.map(async ({ id, file }) => {
        const path = `${draftPrefix}${id.slice(0, 8)}-${safeObjectName(file)}`;
        try {
          update(id, { storagePath: await uploadFile(path, file, (progress) => update(id, { progress })) });
        } catch {
          setUploads((u) => u.filter((x) => x.id !== id));
          setProblems((p) => [...p, t('"{name}" failed to upload. Check your connection and try again.', { name: file.name })]);
        }
      }),
    );
  }

  function remove(upload: Upload) {
    setUploads((u) => u.filter((x) => x.id !== upload.id));
    if (upload.storagePath) deleteFile(upload.storagePath).catch(() => {}); // best effort
  }

  return {
    uploads,
    problems,
    add,
    remove,
    uploading: uploads.some((u) => !u.storagePath),
    full: uploads.length >= max,
    /** What the form sends. */
    values: uploads.map((u) => ({ storagePath: u.storagePath, name: u.name })),
    clearProblems: () => setProblems([]),
    /** After the form was accepted: the server has its own copies. */
    reset: () => {
      setUploads([]);
      setProblems([]);
    },
  };
}
export type Uploads = ReturnType<typeof useUploads>;
