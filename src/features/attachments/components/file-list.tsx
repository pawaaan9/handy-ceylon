import { FileText } from "lucide-react";

import { isImageType, type AttachmentView } from "../types";

/** Saved files as thumbnails and links. Each opens through the app, which checks access again. */
export function FileList({ files, label }: { files: AttachmentView[]; label: string }) {
  if (files.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label={label}>
      {files.map((f) => (
        <li key={f.href} className="max-w-full">
          <a
            href={f.href}
            target="_blank"
            rel="noreferrer"
            className="flex max-w-full items-center gap-2 overflow-hidden rounded-lg border bg-muted/40 text-sm text-primary hover:underline"
          >
            {isImageType(f.contentType) ? (
              // Access is checked per person, so these can't go through the shared image optimiser.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={f.href} alt={f.name} className="size-24 object-cover" loading="lazy" />
            ) : (
              <span className="flex min-w-0 items-center gap-2 px-3 py-2">
                <FileText className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{f.name}</span>
              </span>
            )}
          </a>
        </li>
      ))}
    </ul>
  );
}
