import { cn } from "@/lib/utils";

/** A table that may be wider than its space. Focusable, so it can be scrolled with the arrow keys too. */
export function TableScroll({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className={cn("overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring", className)}>
      {children}
    </div>
  );
}
