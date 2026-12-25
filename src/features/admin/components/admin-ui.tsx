import { Inbox } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/app-shell/states";
import { TableScroll } from "@/components/ui/table-scroll";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

/** Filter chips that link to `?{param}=value` on the same page. */
export function FilterTabs({
  label,
  basePath,
  param = "status",
  current,
  options,
}: {
  label: string;
  basePath: string;
  param?: string;
  current: string;
  options: { value: string; label: string; count?: number }[];
}) {
  const t = useT();
  return (
    <nav aria-label={label} className="-mx-1 overflow-x-auto px-1">
      <div className="inline-flex gap-0.5 rounded-md border bg-card p-0.5">
      {options.map((o) => (
        <Link
          key={o.value}
          href={o.value === "all" ? basePath : `${basePath}?${param}=${o.value}`}
          aria-current={o.value === current ? "page" : undefined}
          className={cn(
            "flex h-8 shrink-0 items-center rounded-sm px-3 text-sm font-medium whitespace-nowrap transition-colors",
            o.value === current ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          {t(o.label)}
          {o.count !== undefined ? <span className="ml-1.5 tabular-nums">{o.count}</span> : null}
        </Link>
      ))}
      </div>
    </nav>
  );
}

export type AdminColumn = { label: string; className?: string };
export type AdminRow = { key: string; href?: string; cells: React.ReactNode[] };

/**
 * Scrollable table for admin lists. Rows with `href` get a link on their
 * first cell (keyboard- and screen-reader-friendly), and the whole row highlights.
 */
export function AdminTable({
  caption,
  columns,
  rows,
  empty,
}: {
  caption: string;
  columns: AdminColumn[];
  rows: AdminRow[];
  empty: { title: string; description: string };
}) {
  if (rows.length === 0) {
    return (
      <EmptyState icon={Inbox} title={empty.title} className="py-14">
        {empty.description}
      </EmptyState>
    );
  }
  return (
    <TableScroll label={caption} className="rounded-lg border bg-card">
      <table className="w-full min-w-[44rem] text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
          <tr>
            {columns.map((c) => (
              <th key={c.label} scope="col" className={cn("px-3 py-3 font-medium first:pl-4 last:pr-4", c.className)}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((row) => (
            <tr key={row.key} className={cn("align-top", row.href && "transition-colors hover:bg-muted/40")}>
              {row.cells.map((cell, i) => (
                <td key={i} className={cn("px-3 py-3 first:pl-4 last:pr-4", columns[i]?.className)}>
                  {i === 0 && row.href ? (
                    <Link href={row.href} className="font-medium text-foreground hover:text-primary hover:underline">
                      {cell}
                    </Link>
                  ) : (
                    cell
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

const pillTones = {
  green: "bg-success/10 text-success",
  blue: "bg-brand-soft text-primary",
  orange: "bg-urgent-soft text-urgent",
  grey: "bg-muted text-muted-foreground",
  red: "bg-destructive/10 text-destructive",
} as const;

export function Pill({ tone, children }: { tone: keyof typeof pillTones; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded-sm px-2 py-0.5 text-xs font-semibold whitespace-nowrap", pillTones[tone])}>
      {children}
    </span>
  );
}

/** Two-line cell: a main value with muted detail below. */
export function Stack({ main, sub }: { main: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-foreground">{main}</div>
      {sub ? <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

/** A date with its time underneath, so the column stays narrow. */
export function When({ at }: { at: string | null }) {
  const t = useT();
  if (!at) return "—";
  const [, date, time] = /^(.*), (.*)$/.exec(formatDateTime(new Date(at), t.locale))!;
  return <Stack main={<span className="whitespace-nowrap">{date}</span>} sub={<span className="whitespace-nowrap">{time}</span>} />;
}
