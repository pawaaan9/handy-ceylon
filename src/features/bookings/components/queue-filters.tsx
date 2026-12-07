import Link from "next/link";

import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { timings, urgencyLevels, urgencyOptions } from "@/features/requests/types";

import { timingLabels, type QueueFilters } from "../queue";

type Option = { id: string; name: string };

/**
 * Narrowing filters for the technician's request queue. A plain GET form,
 * so it works without JavaScript and every filtered view has its own URL.
 * Only the technician's own categories, services and districts are offered.
 */
export function QueueFilterForm({
  action,
  filters,
  categories,
  services,
  districts,
}: {
  action: string;
  filters: QueueFilters;
  categories: Option[];
  services: (Option & { categoryId: string })[];
  districts: string[];
}) {
  const shownServices = filters.categoryId ? services.filter((s) => s.categoryId === filters.categoryId) : [];
  const active = Object.entries(filters).some(([key, v]) => key !== "mode" && v);
  return (
    <form method="get" action={action} className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-5">
      {filters.mode ? <input type="hidden" name="type" value={filters.mode} /> : null}
      <Select name="category" label="Category" value={filters.categoryId} any="All my categories">
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Select>
      <Select
        name="service"
        label="Service"
        value={filters.serviceId}
        any={filters.categoryId ? "All services" : "Choose a category first"}
        disabled={!filters.categoryId}
      >
        {shownServices.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </Select>
      <Select name="district" label="District" value={filters.district} any="All my districts">
        {districts.map((d) => (
          <option key={d} value={d}>
            {d}
          </option>
        ))}
      </Select>
      <Select name="urgency" label="Urgency" value={filters.urgency} any="Any urgency">
        {urgencyLevels.map((u) => (
          <option key={u} value={u}>
            {urgencyOptions[u].label}
          </option>
        ))}
      </Select>
      <Select name="timing" label="Timing" value={filters.timing} any="Any timing">
        {timings.map((t) => (
          <option key={t} value={t}>
            {timingLabels[t]}
          </option>
        ))}
      </Select>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-5">
        <Button type="submit" size="lg">
          Apply filters
        </Button>
        {active ? (
          <Link
            href={filters.mode ? `${action}?type=${filters.mode}` : action}
            className="text-sm font-medium text-muted-foreground hover:text-foreground hover:underline"
          >
            Clear filters
          </Link>
        ) : null}
      </div>
    </form>
  );
}

function Select({
  name,
  label,
  value,
  any,
  disabled,
  children,
}: {
  name: string;
  label: string;
  value: string | null;
  any: string;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const id = `queue-${name}`;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      <NativeSelect id={id} name={name} defaultValue={value ?? ""} disabled={disabled}>
        <option value="">{any}</option>
        {children}
      </NativeSelect>
    </div>
  );
}
