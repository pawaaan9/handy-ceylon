import type { ServiceRequestStatus } from "@/features/bookings/types";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

import { requestStatusLabels } from "../types";

const tones: Record<ServiceRequestStatus, string> = {
  open: "bg-brand-soft text-primary",
  assigned: "bg-success/10 text-success",
  cancelled: "bg-muted text-muted-foreground",
  expired: "bg-sand text-urgent",
};

export function RequestStatusBadge({ status, className }: { status: ServiceRequestStatus; className?: string }) {
  const t = useT();
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-sm px-2 py-0.5 text-xs font-semibold whitespace-nowrap as-cards:shrink as-cards:whitespace-normal",
        tones[status],
        className,
      )}
    >
      {t(requestStatusLabels[status])}
    </span>
  );
}
