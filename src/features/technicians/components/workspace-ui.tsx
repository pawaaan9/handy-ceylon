import { BadgeCheck, CircleAlert, CircleCheck, CircleDashed, ShieldAlert, type LucideIcon } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/format";

import type { CompletionItem } from "../completion";
import type { VerificationStatus } from "../types";

/**
 * The technician's verification as set by administrators. Never derived
 * from anything the technician controls.
 */
export function VerificationBadge({ status, className }: { status: VerificationStatus; className?: string }) {
  const approved = status === "approved";
  const Icon = approved ? BadgeCheck : ShieldAlert;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
        approved ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive",
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {approved ? "Verified technician" : "Suspended"}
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
  if (status === "suspended") {
    return (
      <div role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/5 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <VerificationBadge status={status} />
          {suspension?.at ? <span className="text-sm text-muted-foreground">since {formatDate(suspension.at)}</span> : null}
        </div>
        <p className="mt-3 text-sm text-foreground">{suspension?.reason ?? "Your account has been suspended by Handy Ceylon."}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          While suspended you can&apos;t see new requests, respond to them, or move jobs forward. You can still cancel
          jobs and update your profile. Contact Handy Ceylon support to resolve it.
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-5">
      <VerificationBadge status={status} />
      <p className="text-sm text-muted-foreground">
        Approved by the Handy Ceylon team{approvedAt ? ` on ${formatDate(approvedAt)}` : ""}. Only administrators can
        change your verification.
      </p>
    </div>
  );
}

/** Percentage meter plus the checklist of what's missing, each linking to where it's fixed. */
export function CompletionCard({ percent, items }: { percent: number; items: CompletionItem[] }) {
  const missing = items.filter((i) => !i.done);
  return (
    <section aria-labelledby="completion-title" className="rounded-2xl border bg-card p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="completion-title" className="font-semibold text-foreground">
          Profile completion
        </h2>
        <span className="font-heading text-2xl font-bold text-foreground tabular-nums">{percent}%</span>
      </div>
      <div
        className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-labelledby="completion-title"
      >
        <div className={cn("h-full rounded-full", percent === 100 ? "bg-success" : "bg-primary")} style={{ width: `${percent}%` }} />
      </div>
      {missing.length === 0 ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-success">
          <CircleCheck className="size-4" aria-hidden="true" />
          Your profile is complete.
        </p>
      ) : (
        <ul className="mt-4 space-y-2 text-sm">
          {items.map((item) => (
            <li key={item.key} className="flex items-center gap-2">
              {item.done ? (
                <CircleCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
              ) : (
                <CircleDashed className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
              {item.done ? (
                <span className="text-muted-foreground">
                  {item.label}
                  <span className="sr-only"> (done)</span>
                </span>
              ) : (
                <Link href={item.href} className="font-medium text-primary hover:underline">
                  {item.label}
                  <span className="sr-only"> (missing — add it)</span>
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  children,
  className,
}: {
  icon: LucideIcon;
  title: string;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center rounded-xl border border-dashed bg-sand/40 px-5 py-8 text-center", className)}>
      <Icon className="size-7 text-primary" aria-hidden="true" />
      <p className="mt-2 font-semibold text-foreground">{title}</p>
      {children ? <div className="mt-1 max-w-sm text-sm text-muted-foreground">{children}</div> : null}
    </div>
  );
}

export function SectionError({ children = "This section couldn't load. Refresh to try again." }: { children?: React.ReactNode }) {
  return (
    <p role="alert" className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
      <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
      {children}
    </p>
  );
}
