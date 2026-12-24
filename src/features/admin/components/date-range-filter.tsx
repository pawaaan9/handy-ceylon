import { FilterChips } from "@/components/app-shell/filter-chips";
import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DEFAULT_RANGE, rangePresetLabels, rangePresets, rangeText, type DateRange } from "@/lib/date-range";
import { colomboToday } from "@/lib/dates";

/** The dates every figure on the page is counted between. Works without JavaScript; `keep` carries other filters along. */
export function DateRangeFilter({ basePath, range, keep = {} }: { basePath: string; range: DateRange; keep?: Record<string, string | null> }) {
  const kept = Object.fromEntries(Object.entries(keep).filter((e): e is [string, string] => Boolean(e[1])));
  const today = colomboToday();
  return (
    <div className="space-y-3">
      <FilterChips
        label="Dates"
        basePath={basePath}
        params={kept}
        param="range"
        current={range.preset}
        defaultValue={DEFAULT_RANGE}
        options={rangePresets.map((value) => ({ value, label: rangePresetLabels[value] }))}
      />
      <form method="get" action={basePath} className="flex flex-wrap items-end gap-2 text-sm">
        {Object.entries(kept).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <label className="min-w-0 flex-1 space-y-1 text-muted-foreground sm:flex-none">
          <span>From</span>
          <Input key={range.from} type="date" name="from" defaultValue={range.from} max={today} required />
        </label>
        <label className="min-w-0 flex-1 space-y-1 text-muted-foreground sm:flex-none">
          <span>To</span>
          <Input key={range.to} type="date" name="to" defaultValue={range.to} max={today} required />
        </label>
        <Button type="submit" size="lg" variant="outline">
          Show
        </Button>
      </form>
      {range.problem ? <FormAlert tone="error">{range.problem} Showing the last 30 days instead.</FormAlert> : null}
      <p className="text-sm text-muted-foreground">
        Showing <strong className="font-medium text-foreground">{rangeText(range)}</strong>, counted in full Sri Lankan days.
      </p>
    </div>
  );
}
