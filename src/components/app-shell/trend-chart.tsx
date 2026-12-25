import { cn } from "@/lib/utils";
import { useT } from "#i18n";

const niceTop = (value: number) => {
  if (value <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 4, 6, 8, 10].map((m) => m * step).find((v) => v >= value)!;
};

type Series = { key: string; label: string; fill: string };

/**
 * Columns over time for one or two counts on the same scale. Pointing at a step
 * shows its figures; the table underneath has all of them.
 */
export function TrendChart({ label, series, points }: { label: string; series: readonly Series[]; points: ({ label: string } & Record<string, number | string>)[] }) {
  const t = useT();
  const value = (p: (typeof points)[number], key: string) => Number(p[key]);
  const top = niceTop(Math.max(...points.flatMap((p) => series.map((s) => value(p, s.key)))));
  // As many names under the chart as fit without touching: every second one on phones in Sinhala and Tamil.
  const every = Math.ceil(points.length / 6);
  return (
    <figure aria-label={label}>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-hidden="true">
        {series.map((s) => (
          <li key={s.key} className="flex items-center gap-2 text-muted-foreground">
            <span className={cn("size-3 rounded-[3px]", s.fill)} />
            {t(s.label)}
          </li>
        ))}
      </ul>
      <div className="mt-4 flex gap-2" aria-hidden="true">
        <div className="flex h-44 flex-col justify-between text-right text-xs leading-none text-muted-foreground tabular-nums">
          {[top, top / 2, 0].map((v) => (
            <span key={v}>{v}</span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-44">
            {[0, 50, 100].map((y) => (
              <span key={y} className={cn("absolute inset-x-0 border-t", y === 100 && "border-muted-foreground/40")} style={{ top: `${y}%` }} />
            ))}
            <div className="absolute inset-0 flex">
              {points.map((p, i) => (
                <div key={p.label} className="group relative flex flex-1 min-w-0 items-end justify-center gap-0.5 rounded-t-sm px-px hover:bg-brand-soft sm:px-1.5">
                  {series.map((s) => (
                    <span
                      key={s.key}
                      className={cn("anim-grow-y w-full max-w-4 rounded-t-sm", s.fill)}
                      style={{ height: value(p, s.key) === 0 ? 0 : `max(${(value(p, s.key) / top) * 100}%, 3px)`, animationDelay: `${i * 30}ms` }}
                    />
                  ))}
                  <span
                    className={cn(
                      "pointer-events-none absolute bottom-full z-10 mb-1 hidden w-max rounded-md bg-navy px-3 py-2 text-xs text-white group-hover:block",
                      i < points.length / 3 ? "left-0" : i >= (points.length * 2) / 3 ? "right-0" : "left-1/2 -translate-x-1/2",
                    )}
                  >
                    <span className="block font-semibold">{p.label}</span>
                    {series.map((s) => (
                      <span key={s.key} className="mt-1 flex items-center gap-2">
                        <span className={cn("size-2 rounded-[2px]", s.fill)} />
                        {t(s.label)} <span className="ml-auto pl-3 font-semibold tabular-nums">{value(p, s.key)}</span>
                      </span>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="mt-2 flex text-xs text-muted-foreground max-[22rem]:text-[0.625rem]">
            {points.map((p, i) => (
              <span key={p.label} className="relative h-4 flex-1">
                {i % every === 0 ? <span className={cn("absolute left-0 whitespace-nowrap", i % (every * 2) !== 0 && "max-sm:local:hidden")}>{p.label.split(" – ")[0]}</span> : null}
              </span>
            ))}
          </div>
        </div>
      </div>
      <details className="mt-3 text-sm">
        <summary className="w-fit cursor-pointer font-medium text-primary hover:underline">{t("Show as a table")}</summary>
        <table className="mt-2 w-full">
          <caption className="sr-only">{label}</caption>
          <thead className="border-b text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="py-2 text-left font-medium">{t("When")}</th>
              {series.map((s) => (
                <th key={s.key} scope="col" className="py-2 pl-3 text-right font-medium">{t(s.label)}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y tabular-nums">
            {points.map((p) => (
              <tr key={p.label}>
                <th scope="row" className="py-1.5 text-left font-normal text-foreground">{p.label}</th>
                {series.map((s) => (
                  <td key={s.key} className="py-1.5 pl-3 text-right text-foreground">{value(p, s.key)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
