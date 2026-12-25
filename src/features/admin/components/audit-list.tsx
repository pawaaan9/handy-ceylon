import Link from "next/link";

import { formatDateTime } from "@/lib/format";
import { useT } from "#i18n";

import { auditActionLabel, auditTargetLabels, type AuditChange } from "../audit";
import type { AuditView } from "../server/audit";

/** What administrators did, newest first: who, when, what changed and why. */
export function AuditList({ entries, showTarget = false, empty }: { entries: AuditView[]; showTarget?: boolean; empty?: string }) {
  const t = useT();
  if (entries.length === 0) return <p className="text-sm text-muted-foreground">{empty ?? t("Nothing recorded yet.")}</p>;
  return (
    <ol className="divide-y text-sm">
      {entries.map((e) => (
        <li key={e.id} className="space-y-1 py-3 first:pt-0 last:pb-0">
          <p className="font-medium text-foreground">
            {t(auditActionLabel(e.action))}
            {showTarget ? (
              <span className="font-normal text-muted-foreground">
                {" · "}
                {t(auditTargetLabels[e.targetType]) ?? e.targetType}{" "}
                {e.link ? (
                  <Link href={e.link} className="font-medium text-primary underline underline-offset-4">
                    {e.targetLabel}
                  </Link>
                ) : (
                  <span className="text-foreground">{e.targetLabel}</span>
                )}
              </span>
            ) : null}
          </p>
          <p className="text-muted-foreground">
            {formatDateTime(new Date(e.at), t.locale)} · {e.actorName}
          </p>
          {e.changes.length > 0 ? (
            <ul className="text-muted-foreground">
              {e.changes.map((c) => (
                <li key={c.field} className="break-words">
                  {t(c.field)}: <Change change={c} />
                </li>
              ))}
            </ul>
          ) : null}
          {e.reason ? <p className="border-l-2 pl-3 break-words whitespace-pre-line text-foreground">{t.message(e.reason)}</p> : null}
        </li>
      ))}
    </ol>
  );
}

function Change({ change: { from, to } }: { change: AuditChange }) {
  const t = useT();
  if (from === null) return <span className="text-foreground">{to && t(to)}</span>;
  return (
    <>
      <span>{t(from)}</span>
      <span aria-hidden="true"> → </span>
      <span className="sr-only">{" "}{t("changed to")}{" "}</span>
      <span className="text-foreground">{to ? t(to) : t("removed")}</span>
    </>
  );
}
