import { HeaderSkyline } from "@/components/illustrations/ceylon-scene";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

import type { NavIcon } from "./nav-config";
import { PageEyebrow, PageIcon } from "./page-mark";

/**
 * The tinted box at the top of every signed-in page: icon tile, small label,
 * title and description, with buttons or badges on the right and an optional
 * row underneath for filters. The icon and label come from the menu unless given.
 */
export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  icon,
  media,
  children,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  eyebrow?: React.ReactNode;
  icon?: NavIcon;
  /** Shown instead of the icon tile, e.g. a person's photo. */
  media?: React.ReactNode;
  /** A row under the title, e.g. filters. */
  children?: React.ReactNode;
}) {
  return (
    <header className="rounded-lg border border-primary/25 bg-brand-soft">
      <div className="relative overflow-hidden">
        {actions ? null : (
          <HeaderSkyline className="pointer-events-none absolute right-0 bottom-0 hidden h-20 text-[color-mix(in_oklab,var(--primary)_20%,var(--brand-soft))] md:block" />
        )}
        <div className="relative flex flex-col gap-4 p-4 sm:p-5 md:flex-row md:flex-wrap md:items-center md:justify-between">
          <div className={cn("flex min-w-0 items-start gap-4 sm:items-center", actions ? "md:flex-1 md:basis-72" : "md:pr-72")}>
            {media ?? <PageIcon icon={icon} />}
            <div className="min-w-0">
              <PageEyebrow>{eyebrow}</PageEyebrow>
              <h1 className="text-xl font-semibold break-words text-foreground">{title}</h1>
              {description ? <div className="mt-0.5 text-sm text-muted-foreground">{description}</div> : null}
            </div>
          </div>
          {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      </div>
      {children ? <div className="border-t border-primary/20 px-4 py-3 sm:px-5">{children}</div> : null}
    </header>
  );
}

export function PageSkeleton() {
  const t = useT();
  return (
    <div role="status" aria-label={t("Loading")} className="space-y-6">
      <div className="h-24 animate-pulse rounded-lg bg-muted" />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="h-40 animate-pulse rounded-lg bg-muted" />
        <div className="h-40 animate-pulse rounded-lg bg-muted" />
      </div>
    </div>
  );
}

export function Panel({
  id,
  title,
  description,
  action,
  children,
  className,
}: {
  /** For links that jump to it. */
  id?: string;
  title?: string;
  description?: React.ReactNode;
  /** A button beside the title, e.g. "Edit". */
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={`rounded-lg border bg-card p-4 sm:p-5 ${id ? "scroll-mt-20 " : ""}${className ?? ""}`}>
      {title || description ? (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-56">
            {title ? <h2 className="text-base font-semibold text-foreground">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-sm text-muted-foreground">{description}</p> : null}
          </div>
          {action}
        </div>
      ) : null}
      <div className={title || description ? "mt-4" : undefined}>{children}</div>
    </section>
  );
}
