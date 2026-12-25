import { BadgeCheck, CircleCheck, CircleDashed, Plus, ShieldAlert } from "lucide-react";
import Link from "next/link";

import { Ring } from "@/components/app-shell/dashboard-kit";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/format";
import { useT } from "#i18n";

import type { CompletionItem } from "../completion";
import type { VerificationStatus } from "../types";

/**
 * The technician's verification as set by administrators. Never derived
 * from anything the technician controls.
 */
export function VerificationBadge({ status, className }: { status: VerificationStatus; className?: string }) {
  const t = useT();
  const approved = status === "approved";
  const Icon = approved ? BadgeCheck : ShieldAlert;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-semibold",
        approved ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive",
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {approved ? t("Verified technician") : t("Suspended")}
    </span>
  );
}

/** Verification status with what it means, for the dashboard, profile and settings. */
export function VerificationPanel({
  status,
  approvedAt,
  suspension,
}: {
  status: VerificationStatus;
  approvedAt: string | null;
  suspension: { reason: string; at: string | null } | null;
}) {
  const t = useT();
  if (status === "suspended") {
    return (
      <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <VerificationBadge status={status} />
          {suspension?.at ? <span className="text-sm text-muted-foreground">{t("since {at}", { at: formatDate(suspension.at, t.locale) })}</span> : null}
        </div>
        <p className="mt-3 text-sm text-foreground">{suspension?.reason ?? t("Your account has been suspended by Handy Ceylon.")}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("While suspended you can't see new requests, respond to them, or move jobs forward. You can still cancel jobs and update your profile. Contact Handy Ceylon support to resolve it.")}
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap content-start items-center gap-3 rounded-lg border bg-card p-5">
      <VerificationBadge status={status} />
      <p className="text-sm text-muted-foreground">
        {approvedAt ? t("Approved by the Handy Ceylon team on {date}.", { date: formatDate(approvedAt, t.locale) }) : t("Approved by the Handy Ceylon team.")}{" "}
        {t("Only administrators can change your verification.")}
      </p>
    </div>
  );
}

/** Percentage meter plus the checklist of what's missing, each linking to where it's fixed. */
export function CompletionCard({ percent, items }: { percent: number; items: CompletionItem[] }) {
  const t = useT();
  const missing = items.filter((i) => !i.done);
  return (
    <section aria-labelledby="completion-title" className="rounded-lg border bg-card p-4 sm:p-5">
      <div className="flex items-center gap-4">
        <Ring percent={percent} label={t("Profile completion")} />
        <div>
          <h2 id="completion-title" className="text-base font-semibold text-foreground">
            {t("Profile completion")}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{t("{count} of {count2} done. Full profiles are easier to choose.", { count: items.length - missing.length, count2: items.length })}</p>
        </div>
      </div>
      {missing.length === 0 ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-success">
          <CircleCheck className="size-4" aria-hidden="true" />
          {t("Your profile is complete.")}
        </p>
      ) : (
        <ul className="mt-4 grid gap-2 text-sm">
          {missing.map((item) => (
            <li key={item.key}>
              <Link
                href={item.href}
                className="group flex items-center gap-2.5 rounded-md border border-dashed px-3 py-2 font-medium text-primary transition-colors outline-none hover:border-primary/50 hover:bg-brand-soft focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <CircleDashed className="size-4 shrink-0 transition-transform duration-500 group-hover:rotate-90" aria-hidden="true" />
                <span className="flex-1">
                  <span className="sr-only">{t("Add:")}{" "}</span>
                  {t(item.label)}
                </span>
                <Plus className="size-4 shrink-0" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Shared with the rest of the app. */
export { EmptyState, SectionError } from "@/components/app-shell/states";
