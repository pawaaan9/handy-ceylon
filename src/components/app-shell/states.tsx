import { ChevronLeft, ChevronRight, CircleAlert, type LucideIcon } from "lucide-react";
import Link from "next/link";

import { pageLinks, pageNumber, type Page, type PageRequest } from "@/lib/pagination";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

/** A friendly "nothing here" block with an optional explanation or call to action. */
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
    <div className={cn("flex flex-col items-center rounded-lg border border-dashed bg-sand/40 px-5 py-8 text-center", className)}>
      <span className="relative mb-1 flex size-12 items-center justify-center" aria-hidden="true">
        <span className="absolute size-9 -translate-x-6 -rotate-12 rounded-md border bg-brand-soft" />
        <span className="absolute size-9 translate-x-6 rotate-12 rounded-md border bg-urgent-soft" />
        <span className="relative flex size-12 items-center justify-center rounded-md border bg-card text-primary">
          <Icon className="size-6" />
        </span>
      </span>
      <p className="mt-2 text-sm font-semibold text-foreground">{title}</p>
      {children ? <div className="mt-1 max-w-sm text-sm text-muted-foreground">{children}</div> : null}
    </div>
  );
}

/** One section failed to load; the rest of the page still works. */
export function SectionError({ children }: { children?: React.ReactNode }) {
  const t = useT();
  return (
    <p role="alert" className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
      <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
      {children ?? t("This section couldn't load. Refresh to try again.")}
    </p>
  );
}

/** A list-shaped loading placeholder, for Suspense boundaries around paginated lists. */
export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  const t = useT();
  return (
    <div role="status" aria-label={t("Loading")} className="space-y-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-20 animate-pulse rounded-lg bg-muted" />
      ))}
    </div>
  );
}

/**
 * Previous / next links for a cursor-paginated list. Filters in the URL are
 * kept; only the cursor changes. When the server stopped early (`partial`),
 * says so instead of implying there are no more matches.
 */
export function Pager({
  basePath,
  params,
  page,
  result,
  noun,
}: {
  basePath: string;
  params: Record<string, string | string[] | undefined>;
  page: PageRequest;
  result: Pick<Page<unknown>, "nextAfter" | "partial">;
  noun?: string;
}) {
  const t = useT();
  const { previous, next } = pageLinks(basePath, params, page, result.nextAfter);
  if (!previous && !next) return null;
  const linkClass =
    "inline-flex h-10 items-center gap-1 rounded-md border bg-card px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none";
  return (
    <nav aria-label={t("Pagination")} className="flex flex-wrap items-center justify-between gap-3 pt-2">
      <div className="min-w-24">
        {previous ? (
          <Link href={previous} className={linkClass} rel="prev">
            <ChevronLeft className="size-4" aria-hidden="true" />{" "}{t("Previous")}
          </Link>
        ) : null}
      </div>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {t("Page {page}{value}", { page: pageNumber(page), value: result.partial ? t(" · more {noun} may be further back", { noun: noun ?? t("results") }) : "" })}
      </p>
      <div className="flex min-w-24 justify-end">
        {next ? (
          <Link href={next} className={linkClass} rel="next">
            {result.partial ? t("Keep looking") : t("Next")} <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        ) : null}
      </div>
    </nav>
  );
}
