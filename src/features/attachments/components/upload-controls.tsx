"use client";

import { Paperclip, X } from "lucide-react";
import { useRef } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { useClientAuth } from "@/features/auth/components/firebase-auth-provider";
import { useT } from "#i18n";

import { acceptedTypes } from "../types";
import type { Uploads } from "../use-uploads";

/** Opens the file chooser. `iconOnly` needs a label for screen readers, so `children` is always required. */
export function AttachButton({
  uploads,
  photosOnly = false,
  iconOnly = false,
  disabled = false,
  title,
  children,
}: {
  uploads: Uploads;
  photosOnly?: boolean;
  iconOnly?: boolean;
  disabled?: boolean;
  title?: string;
  children: string;
}) {
  const auth = useClientAuth();
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        accept={acceptedTypes(photosOnly).join(",")}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          uploads.add(e.target.files);
          e.target.value = "";
        }}
      />
      <Button
        type="button"
        variant="outline"
        size={iconOnly ? "icon-lg" : "lg"}
        aria-label={iconOnly ? children : undefined}
        title={title}
        disabled={disabled || auth.status !== "ready" || uploads.full}
        onClick={() => input.current?.click()}
      >
        <Paperclip data-icon={iconOnly ? undefined : "inline-start"} aria-hidden="true" />
        {iconOnly ? null : children}
      </Button>
    </>
  );
}

/** The files waiting to be sent, and why any were refused. */
export function UploadList({ uploads, disabled = false, label }: { uploads: Uploads; disabled?: boolean; label?: string }) {
  const t = useT();
  return (
    <>
      {uploads.uploads.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label={label ?? t("Files to send")}>
          {uploads.uploads.map((u) => (
            <li key={u.id} className="flex max-w-full items-center gap-2 rounded-md border bg-card py-1 pr-1 pl-3 text-sm">
              <span className="min-w-0 truncate">{u.name}</span>
              {u.storagePath ? null : <span className="text-xs text-muted-foreground tabular-nums">{u.progress}%</span>}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("Remove {name}", { name: u.name })}
                disabled={disabled || !u.storagePath}
                onClick={() => uploads.remove(u)}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <div aria-live="polite" className="space-y-2">
        {uploads.problems.map((p) => (
          <FormAlert key={p} tone="error">
            {p}
          </FormAlert>
        ))}
      </div>
    </>
  );
}
