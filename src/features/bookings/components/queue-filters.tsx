import Link from "next/link";

import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { timings, urgencyLevels, urgencyOptions } from "@/features/requests/types";
import { useT } from "#i18n";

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
  const t = useT();
  const shownServices = filters.categoryId ? services.filter((s) => s.categoryId === filters.categoryId) : [];
  const active = Object.entries(filters).some(([key, v]) => key !== "mode" && v);
  return (
    <form method="get" action={action} className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-2 lg:grid-cols-5">
      {filters.mode ? <input type="hidden" name="type" value={filters.mode} /> : null}
      <Select name="category" label={t("Category")} value={filters.categoryId} any={t("All my categories")}>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {t(c.name)}
          </option>
        ))}
      </Select>
      <Select
        name="service"
        label={t("Service")}
        value={filters.serviceId}
        any={filters.categoryId ? t("All services") : t("Choose a category first")}
        disabled={!filters.categoryId}
      >
        {shownServices.map((s) => (
          <option key={s.id} value={s.id}>
            {t(s.name)}
          </option>
        ))}
      </Select>
      <Select name="district" label={t("District")} value={filters.district} any={t("All my districts")}>
        {districts.map((d) => (
          <option key={d} value={d}>
            {t(d)}
          </option>
        ))}
      </Select>
      <Select name="urgency" label={t("Urgency")} value={filters.urgency} any={t("Any urgency")}>
        {urgencyLevels.map((u) => (
          <option key={u} value={u}>
            {t(urgencyOptions[u].label)}
          </option>
        ))}
      </Select>
      <Select name="timing" label={t("Timing")} value={filters.timing} any={t("Any timing")}>
        {timings.map((each) => (
          <option key={each} value={each}>
            {t(timingLabels[each])}
          </option>
        ))}
      </Select>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-5">
        <Button type="submit" size="lg">
          {t("Apply filters")}
        </Button>
        {active ? (
          <Link
            href={filters.mode ? `${action}?type=${filters.mode}` : action}
            className="text-sm font-medium text-muted-foreground hover:text-foreground hover:underline"
          >
            {t("Clear filters")}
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
