import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { IconTile, type TileTone } from "@/components/app-shell/dashboard-kit";
import { SectionError } from "@/components/app-shell/states";
import { UserFacingError } from "@/lib/errors";
import { useT } from "#i18n";

/** One figure, and in one line how it is counted. */
export function Metric({
  label,
  value,
  note,
  href,
  icon,
  tone = "primary",
}: {
  label: string;
  value: React.ReactNode;
  note: string;
  href?: string;
  icon: LucideIcon;
  tone?: TileTone;
}) {
  return (
    <div className="relative rounded-lg border bg-card p-4 transition-colors has-[a]:hover:border-primary/50 has-[a]:hover:bg-brand-soft/50 has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50">
      <dt className="flex items-center gap-x-2.5 gap-y-1.5 max-[22rem]:flex-wrap local:flex-wrap text-sm font-medium text-muted-foreground">
        <IconTile icon={icon} tone={tone} />
        {href ? (
          <Link href={href} className="max-[22rem]:beside-icon local:beside-icon after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none">
            {label}
          </Link>
        ) : (
          <span className="max-[22rem]:beside-icon local:beside-icon">{label}</span>
        )}
      </dt>
      <dd>
        <span className="mt-3 block text-2xl font-semibold tracking-tight break-words text-foreground tabular-nums">{value}</span>
        <span className="mt-1 block text-xs text-muted-foreground">{note}</span>
      </dd>
    </div>
  );
}

export const MetricGrid = ({ children }: { children: React.ReactNode }) => (
  <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</dl>
);

/** Named counts with a bar each, in the order given. The figures are always printed, so the bars never carry the meaning alone. */
export function BarList({ caption, rows }: { caption: string; rows: { key: string; label: string; value: number }[] }) {
  const t = useT();
  const largest = Math.max(1, ...rows.map((r) => r.value));
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{caption}</caption>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} title={`${t(r.label)}: ${r.value}`} className="group">
            <th scope="row" className="w-[45%] py-1.5 pr-3 text-left font-normal text-muted-foreground group-hover:text-foreground">
              {t(r.label)}
            </th>
            <td aria-hidden="true" className="py-1.5">
              <span className="block h-3 overflow-hidden rounded-sm bg-muted">
                <span className="anim-grow-x block h-full rounded-sm bg-primary" style={{ width: r.value === 0 ? 0 : `max(${(r.value / largest) * 100}%, 3px)` }} />
              </span>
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
  const t = useT();
  return (
    <Suspense fallback={<div role="status" aria-label={t("Loading")} className="h-40 animate-pulse rounded-lg bg-muted" />}>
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
