import { FileText } from "lucide-react";

import { isImageType } from "@/features/attachments/types";
import { formatBytes } from "@/features/requests/format";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

import type { MessageView } from "../schemas";

/** One message with its files. `from` names the sender for screen readers (and visibly when `showName`). */
export function MessageBubble({
  message: m,
  from,
  right,
  showName = false,
}: {
  message: MessageView;
  from: string;
  right: boolean;
  showName?: boolean;
}) {
  const t = useT();
  return (
    <li className={cn("flex", right ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] min-w-0 rounded-lg px-3 py-2 text-sm",
          right ? "bg-primary text-primary-foreground" : "bg-muted text-foreground",
        )}
      >
        <p className={showName ? "text-xs font-semibold" : "sr-only"}>{from}:</p>
        {m.body ? <p className="break-words whitespace-pre-line">{m.body}</p> : null}
        {m.attachments.length > 0 ? (
          <ul className={cn("space-y-2", m.body && "mt-2")}>
            {m.attachments.map((a) => (
              <li key={a.href}>
                <a href={a.href} target="_blank" rel="noreferrer" className="block underline-offset-2 hover:underline">
                  {isImageType(a.contentType) ? (
                    // Private file served by our own route after an access check; not optimisable by next/image.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a.href} alt={a.name} loading="lazy" className="max-h-56 max-w-full rounded-md object-contain" />
                  ) : (
                    <span className="flex items-center gap-2 rounded-md border border-current/25 px-3 py-2">
                      <FileText className="size-4 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 truncate">{a.name}</span>
                      <span className="shrink-0 text-xs">{formatBytes(a.sizeBytes)}</span>
                    </span>
                  )}
                </a>
              </li>
            ))}
          </ul>
        ) : null}
        <p className={cn("mt-1 text-[11px]", right ? "text-primary-foreground" : "text-muted-foreground")}>
          {formatDateTime(new Date(m.at), t.locale)}
        </p>
      </div>
    </li>
  );
}
