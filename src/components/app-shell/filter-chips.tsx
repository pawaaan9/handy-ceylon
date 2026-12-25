"use client";

import Link from "next/link";
import { useState } from "react";

import { SlidingGroup, slidingItem } from "@/components/ui/sliding-group";
import { filterHref } from "@/lib/pagination";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

/**
 * A box of filters that set `?{param}=value`, keep the page's other filters and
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
  const t = useT();
  // The highlight moves on the click; the page follows when it has loaded.
  const [picked, setPicked] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(current);
  if (loaded !== current) {
    setLoaded(current);
    setPicked(null);
  }
  const shown = picked ?? current;
  return (
    <nav aria-label={label} className="-mx-1 overflow-x-auto px-1">
      <SlidingGroup active={shown}>
        {options.map((o) => (
          <Link
            key={o.value}
            href={filterHref(basePath, params, { [param]: o.value === defaultValue ? null : o.value })}
            aria-current={o.value === current ? "page" : undefined}
            data-active={o.value === shown}
            onNavigate={() => setPicked(o.value)}
            className={cn(slidingItem(o.value === shown), "h-8 px-3 text-sm")}
          >
            {t(o.label)}
            {o.count !== undefined ? <span className="ml-1.5 tabular-nums">{o.count}</span> : null}
          </Link>
        ))}
      </SlidingGroup>
    </nav>
  );
}
