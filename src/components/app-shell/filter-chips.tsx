import Link from "next/link";

import { filterHref } from "@/lib/pagination";
import { cn } from "@/lib/utils";

/**
 * Filter chips that set `?{param}=value`, keep the page's other filters and
 * start again from the first page. `defaultValue` (shown when the parameter
 * is absent) removes the parameter.
 */
export function FilterChips({
  label,
  basePath,
  params,
  param,
  current,
  options,
  defaultValue = "all",
}: {
  label: string;
  basePath: string;
  params: Record<string, string | string[] | undefined>;
  param: string;
  current: string;
  options: readonly { value: string; label: string; count?: number }[];
  defaultValue?: string;
}) {
  return (
    <nav aria-label={label} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
      {options.map((o) => (
        <Link
          key={o.value}
          href={filterHref(basePath, params, { [param]: o.value === defaultValue ? null : o.value })}
          aria-current={o.value === current ? "page" : undefined}
          className={cn(
            "shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors",
            o.value === current
              ? "border-primary bg-primary text-primary-foreground"
              : "bg-card text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
          {o.count !== undefined ? <span className="ml-1.5 tabular-nums opacity-75">{o.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}
