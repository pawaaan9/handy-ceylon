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

/** Table rows and cells as cards (see `as-cards` in globals.css). A cell's `data-label` is its column's name. */
export const cardRow = "as-cards:grid as-cards:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] as-cards:gap-x-4 as-cards:gap-y-3";
export const cardCell =
  "as-cards:min-w-0 as-cards:p-0! as-cards:text-left! as-cards:break-words as-cards:first:col-span-full as-cards:data-label:before:mb-0.5 as-cards:data-label:before:block as-cards:data-label:before:text-xs as-cards:data-label:before:font-normal as-cards:data-label:before:text-muted-foreground as-cards:data-label:before:content-[attr(data-label)_/_'']";

export type AdminRow = { key: string; href?: string; cells: React.ReactNode[] };

/**
 * Table for admin lists; where it doesn't fit, each row becomes a card. Rows with
 * `href` get a link on their first cell (keyboard- and screen-reader-friendly), and
 * the whole row highlights. The roles keep it a table for screen readers as cards.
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
    <TableScroll label={caption} className={cn("rounded-lg border bg-card", columns.length > 6 ? "@container/wide-table" : "@container/table")}>
      <table role="table" className="w-full text-left text-sm as-cards:block">
        <caption className="sr-only">{caption}</caption>
        <thead role="rowgroup" className="border-b bg-muted/40 text-xs text-muted-foreground as-cards:sr-only">
          <tr role="row">
            {columns.map((c) => (
              <th key={c.label} role="columnheader" scope="col" className={cn("px-3 py-3 font-medium first:pl-4 last:pr-4", c.className)}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="divide-y as-cards:block">
          {rows.map((row) => (
            <tr key={row.key} role="row" className={cn("align-top as-cards:p-4", cardRow, row.href && "transition-colors hover:bg-muted/40")}>
              {row.cells.map((cell, i) => (
                <td
                  key={i}
                  role="cell"
                  data-label={i > 0 ? columns[i]?.label : undefined}
                  className={cn("px-3 py-3 first:pl-4 last:pr-4", cardCell, columns[i]?.className)}
                >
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
    <span className={cn("inline-flex shrink-0 items-center rounded-sm px-2 py-0.5 text-xs font-semibold whitespace-nowrap as-cards:shrink as-cards:whitespace-normal", pillTones[tone])}>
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
