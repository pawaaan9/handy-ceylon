import { ArrowRight, ArrowUpRight, type LucideIcon } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils";
import { useT } from "#i18n";

const tileTones = {
  primary: "bg-brand-soft text-primary",
  urgent: "bg-urgent-soft text-urgent",
  navy: "bg-navy text-navy-foreground",
  sand: "bg-sand text-clay",
  leaf: "bg-leaf/15 text-leaf",
} as const;
export type TileTone = keyof typeof tileTones;

/** The same colours filled in, for tiles on a dark box. */
const solidTones: Record<TileTone, string> = {
  primary: "bg-white text-primary",
  urgent: "bg-urgent text-white",
  navy: "bg-navy text-white",
  sand: "bg-sand-strong text-navy",
  leaf: "bg-leaf text-white",
};

/** A coloured square with an icon in it. */
export function IconTile({ icon: Icon, tone, className }: { icon: LucideIcon; tone: TileTone; className?: string }) {
  return (
    <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-md", tileTones[tone], className)} aria-hidden="true">
      <Icon className="size-4.5" />
    </span>
  );
}

export type HeroStat = { icon: LucideIcon; tone: TileTone; label: string; value: React.ReactNode; href?: string };

/**
 * The top of a dashboard: a solid box with a drawn landscape on the right and,
 * along the bottom, a row of live numbers or a toolbar.
 */
export function DashboardHero({
  eyebrow,
  title,
  description,
  actions,
  tone = "primary",
  art,
  stats,
  toolbar,
  className,
}: {
  eyebrow: string;
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  tone?: "primary" | "navy";
  art: React.ReactNode;
  stats?: HeroStat[];
  /** Shown under the picture on a light strip, e.g. the dates of the figures. */
  toolbar?: React.ReactNode;
  className?: string;
}) {
  const fill = tone === "primary" ? "bg-primary" : "bg-navy";
  return (
    <section
      style={{ "--scene-sky": `var(--${tone})` } as React.CSSProperties}
      className={cn("flex min-w-0 flex-col overflow-hidden rounded-lg text-white", toolbar ? "" : fill, className)}
    >
      <div className={cn("relative flex-1 md:min-h-60", fill)}>
        <div className="relative z-10 p-5 sm:p-6 md:max-w-[56%] md:local:max-w-[54%]">
          <p className="text-[11px] leading-4 font-semibold tracking-[0.12em] uppercase">{eyebrow}</p>
          <h1 className="mt-1.5 text-2xl font-semibold sm:text-3xl">{title}</h1>
          {description ? <div className="mt-2 text-sm text-white/90">{description}</div> : null}
          {actions ? <div className="mt-5 flex flex-wrap gap-2">{actions}</div> : null}
        </div>
        <div className="pointer-events-none aspect-[48/21] w-full md:absolute md:inset-y-0 md:right-0 md:aspect-auto md:w-[60%] md:local:w-[52%] [&>svg]:block [&>svg]:size-full">
          {art}
        </div>
      </div>
      {stats ? (
        <ul className="grid grid-cols-2 gap-px border-t border-white/15 bg-white/15 sm:grid-cols-4">
          {stats.map((s) => {
            const Icon = s.icon;
            const cell = (
              <>
                <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-md", solidTones[s.tone])} aria-hidden="true">
                  <Icon className="size-4.5" />
                </span>
                <span className="min-w-0 local:beside-icon">
                  <span className="block text-xs whitespace-nowrap text-white/85">{s.label}</span>
                  <span className="block truncate text-base font-semibold tabular-nums">{s.value}</span>
                </span>
              </>
            );
            const box = cn("flex h-full items-center gap-x-2.5 gap-y-1.5 px-3.5 py-3.5 local:flex-wrap", tone === "primary" ? "bg-[color-mix(in_oklab,var(--primary)_82%,var(--navy))]" : "bg-[color-mix(in_oklab,var(--navy)_92%,white)]");
            return (
              <li key={s.label}>
                {s.href ? (
                  <Link
                    href={s.href}
                    className={cn(box, "transition-colors outline-none hover:bg-white/10 focus-visible:ring-3 focus-visible:ring-white/70 focus-visible:ring-inset")}
                  >
                    {cell}
                  </Link>
                ) : (
                  <div className={box}>{cell}</div>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      {toolbar ? <div className="rounded-b-lg border border-t-0 bg-card p-4 text-foreground sm:px-5">{toolbar}</div> : null}
    </section>
  );
}

/** Clickable box with a coloured icon square. */
export function ActionTile({
  href,
  icon,
  tone,
  title,
  description,
  children,
}: {
  href: string;
  icon: LucideIcon;
  tone: TileTone;
  title: string;
  description: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="group flex items-start gap-3 rounded-lg border bg-card p-4 transition-colors outline-none hover:border-primary/50 hover:bg-brand-soft/50 focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <IconTile icon={icon} tone={tone} className="size-10 transition-transform duration-300 ease-spring group-hover:-translate-y-0.5" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-foreground">{title}</span>
        <span className="mt-0.5 block text-sm text-muted-foreground">{description}</span>
        {children}
      </span>
      <ArrowUpRight
        className="size-4.5 shrink-0 text-muted-foreground transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary"
        aria-hidden="true"
      />
    </Link>
  );
}

/** One figure with a coloured icon square. */
export function StatTile({ label, value, tone, icon, note }: { label: string; value: React.ReactNode; tone: TileTone; icon: LucideIcon; note?: React.ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex items-center gap-x-2.5 gap-y-1.5 local:flex-wrap">
        <IconTile icon={icon} tone={tone} />
        <p className="text-sm local:beside-icon font-medium text-muted-foreground">{label}</p>
      </div>
      <p className="mt-3 text-xl font-semibold tracking-tight text-foreground tabular-nums">{value}</p>
      {note ? <p className="mt-1 text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}

/** Steps as boxes that fill up one after the other. */
export function Meter({ value, max, label, note, tone = "primary" }: { value: number; max: number; label: string; note?: React.ReactNode; tone?: "primary" | "urgent" }) {
  const t = useT();
  return (
    <div>
      <div className="flex gap-1" role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-label={label}>
        {Array.from({ length: max }, (_, i) => (
          <span key={i} className="h-2.5 flex-1 overflow-hidden rounded-[3px] bg-muted">
            {i < value ? (
              <span
                className={cn("anim-grow-x block h-full", i === value - 1 && tone === "urgent" ? "bg-urgent" : "bg-primary")}
                style={{ animationDelay: `${i * 90}ms` }}
              />
            ) : null}
          </span>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{note ?? t("{value} of {max} complete", { value, max })}</p>
    </div>
  );
}

/** A percentage as a ring with the figure in the middle. */
export function Ring({ percent, label }: { percent: number; label: string }) {
  return (
    <div role="img" aria-label={`${label}: ${percent}%`} className="relative size-24 shrink-0">
      <svg viewBox="0 0 96 96" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="48" cy="48" r="40" fill="none" strokeWidth="11" className="stroke-muted" />
        <circle cx="48" cy="48" r="40" fill="none" strokeWidth="11" pathLength={100} strokeDasharray={`${percent} 100`} className="stroke-primary" />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-lg font-semibold text-foreground tabular-nums" aria-hidden="true">
        {percent}%
      </span>
    </div>
  );
}

export type PipelineStep = { icon: LucideIcon; label: string; count: number | null; href: string; tone?: "primary" | "urgent" | "navy" };

const stepTones = { primary: "bg-primary text-white", urgent: "bg-urgent text-white", navy: "bg-navy text-white" };

/** Where the work is, as a row of arrows. A step with something in it is filled in. */
export function Pipeline({ label, steps }: { label: string; steps: PipelineStep[] }) {
  return (
    <ol aria-label={label} className="grid grid-cols-1 gap-1.5 sm:grid-cols-[repeat(var(--steps),minmax(0,1fr))] sm:gap-0" style={{ "--steps": steps.length } as React.CSSProperties}>
      {steps.map(({ icon: Icon, label: name, count, href, tone = "primary" }, i) => (
        <li
          key={name}
          className={cn(
            "anim-rise max-sm:overflow-hidden max-sm:rounded-md",
            i === 0
              ? "sm:[clip-path:polygon(0_0,calc(100%-14px)_0,100%_50%,calc(100%-14px)_100%,0_100%)]"
              : "sm:-ml-2.5 sm:[clip-path:polygon(0_0,calc(100%-14px)_0,100%_50%,calc(100%-14px)_100%,0_100%,14px_50%)]",
          )}
          style={{ animationDelay: `${i * 70}ms` }}
        >
          <Link
            href={href}
            className={cn(
              "flex h-full items-center gap-3 px-4 py-3 transition-[filter] outline-none hover:brightness-110 focus-visible:underline sm:flex-col sm:items-start sm:gap-1 sm:py-4 sm:pr-5",
              i > 0 && "sm:pl-7",
              count ? stepTones[tone] : "bg-muted text-muted-foreground hover:brightness-95",
            )}
          >
            <Icon className="size-5 shrink-0" aria-hidden="true" />
            <span className="text-xl font-semibold tabular-nums max-sm:order-last max-sm:ml-auto sm:mt-1">{count ?? "—"}</span>
            <span className="text-xs leading-4 font-medium">{name}</span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

/** Parts of one total as a single bar, with the figures written out underneath. */
export function SplitBar({ label, parts }: { label: string; parts: { label: string; value: number; text: string; tone: "primary" | "urgent" | "navy" | "sand" }[] }) {
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  const fills = { primary: "bg-primary", urgent: "bg-urgent", navy: "bg-navy", sand: "bg-sand-strong" };
  return (
    <figure aria-label={label}>
      <div className="anim-grow-x flex h-7 gap-0.5 overflow-hidden rounded-md bg-muted" aria-hidden="true">
        {parts.map((p) => (p.value > 0 ? <span key={p.label} title={`${p.label}: ${p.text}`} className={cn("h-full min-w-1", fills[p.tone])} style={{ width: `${(p.value / total) * 100}%` }} /> : null))}
      </div>
      <figcaption className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {parts.map((p) => (
          <span key={p.label} className="flex items-center gap-2">
            <span className={cn("size-3 shrink-0 rounded-[3px]", fills[p.tone])} aria-hidden="true" />
            <span className="text-muted-foreground">{p.label}</span>
            <span className="font-semibold text-foreground tabular-nums">{p.text}</span>
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-x-3 gap-y-1 local:flex-wrap">
      <h2 className="text-base local:beside-icon font-semibold text-foreground">{children}</h2>
      {action}
    </div>
  );
}

/** "See all" link at the end of a section title. */
export const MoreLink = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <Link href={href} className="group inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline">
    {children}
    <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-0.5" aria-hidden="true" />
  </Link>
);
