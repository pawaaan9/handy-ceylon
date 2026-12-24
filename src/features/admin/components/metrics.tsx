import Link from "next/link";
import { Suspense } from "react";

import { SectionError } from "@/components/app-shell/states";
import { UserFacingError } from "@/lib/errors";

/** One figure, and in one line how it is counted. */
export function Metric({ label, value, note, href }: { label: string; value: React.ReactNode; note: string; href?: string }) {
  return (
    <div className="relative rounded-2xl border bg-card p-4 transition-colors sm:p-5 has-[a]:hover:border-primary/40 has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50">
      <dt className="text-sm font-medium text-foreground">
        {href ? (
          <Link href={href} className="after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none">
            {label}
          </Link>
        ) : (
          label
        )}
      </dt>
      <dd>
        <span className="mt-1 block font-heading text-2xl font-bold break-words text-foreground sm:text-3xl">{value}</span>
        <span className="mt-1.5 block text-xs text-muted-foreground">{note}</span>
      </dd>
    </div>
  );
}

export const MetricGrid = ({ children }: { children: React.ReactNode }) => (
  <dl className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">{children}</dl>
);

/** Named counts with a bar each, in the order given. The figures are always printed, so the bars never carry the meaning alone. */
export function BarList({ caption, rows }: { caption: string; rows: { key: string; label: string; value: number }[] }) {
  const largest = Math.max(1, ...rows.map((r) => r.value));
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{caption}</caption>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} title={`${r.label}: ${r.value}`} className="group">
            <th scope="row" className="w-[45%] py-1.5 pr-3 text-left font-normal text-muted-foreground group-hover:text-foreground">
              {r.label}
            </th>
            <td aria-hidden="true" className="py-1.5">
              <span className="block h-2.5 rounded-r-sm bg-primary" style={{ width: r.value === 0 ? 0 : `max(${(r.value / largest) * 100}%, 3px)` }} />
            </td>
            <td className="w-12 py-1.5 pl-3 text-right font-medium text-foreground tabular-nums">{r.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * A part of the page that loads by itself: it shows its own placeholder, and
 * if it fails says so without taking the rest of the page with it.
 */
export function LoadedSection<T>({ name, load, children }: { name: string; load: () => Promise<T>; children: (data: T) => React.ReactNode }) {
  return (
    <Suspense fallback={<div role="status" aria-label={`Loading ${name}`} className="h-40 animate-pulse rounded-2xl bg-muted" />}>
      <Loaded name={name} load={load}>
        {children}
      </Loaded>
    </Suspense>
  );
}

async function Loaded<T>({ name, load, children }: { name: string; load: () => Promise<T>; children: (data: T) => React.ReactNode }) {
  const result = await load().then(
    (data) => ({ ok: true as const, data }),
    (error: unknown) => {
      if (error instanceof UserFacingError) return { ok: false as const, message: error.message };
      console.error(`[admin] ${name} failed`, error);
      return { ok: false as const, message: undefined };
    },
  );
  return result.ok ? children(result.data) : <SectionError>{result.message}</SectionError>;
}
