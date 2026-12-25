import { CircleCheck, CircleDot, CircleX, Clock, FilePlus2, Search } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/format";
import { useT } from "#i18n";

import { applicationStatusLabels, type TechnicianApplicationStatus } from "../types";

const steps = [
  { key: "submitted", label: "Application submitted" },
  { key: "review", label: "Under review" },
  { key: "decision", label: "Decision" },
] as const;

const tone: Record<TechnicianApplicationStatus, string> = {
  pending: "bg-muted text-foreground",
  under_review: "bg-brand-soft text-primary",
  info_requested: "bg-urgent-soft text-urgent",
  approved: "bg-success/10 text-success",
  rejected: "bg-destructive/10 text-destructive",
};

const icons = {
  pending: Clock,
  under_review: Search,
  info_requested: FilePlus2,
  approved: CircleCheck,
  rejected: CircleX,
} as const;

export function ApplicationStatusBadge({ status }: { status: TechnicianApplicationStatus }) {
  const t = useT();
  const Icon = icons[status];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-semibold", tone[status])}>
      <Icon className="size-3.5" aria-hidden="true" />
      {t(applicationStatusLabels[status])}
    </span>
  );
}

export function ApplicationTimeline({
  status,
  submittedAt,
  reviewedAt,
}: {
  status: TechnicianApplicationStatus;
  submittedAt: string;
  reviewedAt: string | null;
}) {
  const t = useT();
  const reached = {
    submitted: true,
    review: status !== "pending",
    decision: status === "approved" || status === "rejected",
  };
  const detail = {
    submitted: formatDate(submittedAt, t.locale),
    review:
      status === "pending"
        ? t("Waiting for a reviewer")
        : status === "info_requested"
          ? t("More documents requested{value}", { value: reviewedAt ? ` · ${formatDate(reviewedAt, t.locale)}` : "" })
          : t("Documents and details checked"),
    decision:
      status === "approved" || status === "rejected"
        ? `${t(applicationStatusLabels[status])}${reviewedAt ? ` · ${formatDate(reviewedAt, t.locale)}` : ""}`
        : status === "info_requested"
          ? t("Waiting for your updated application")
          : t("Waiting for a decision"),
  };
  return (
    <ol className="space-y-4">
      {steps.map((step) => {
        const done = reached[step.key];
        const failed = step.key === "decision" && status === "rejected";
        const Icon = failed ? CircleX : done ? CircleCheck : CircleDot;
        return (
          <li key={step.key} className="flex gap-3">
            <Icon
              className={cn(
                "mt-0.5 size-5 shrink-0",
                failed ? "text-destructive" : done ? "text-primary" : "text-muted-foreground/50",
              )}
              aria-hidden="true"
            />
            <div>
              <p className={cn("text-sm font-medium", done ? "text-foreground" : "text-muted-foreground")}>
                {t(step.label)}
              </p>
              <p className="text-sm text-muted-foreground">{detail[step.key]}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
