import { Search } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { sriLankaDistricts } from "@/features/bookings/schemas";
import { bookingModeLabels, bookingModes } from "@/features/bookings/types";
import { useT } from "#i18n";

import { MAX_SEARCH_LENGTH } from "../filters";

/**
 * Search and narrowing filters for the admin request and job lists. A GET
 * form: the status tab (`status`) is carried along, every result is a URL.
 */
export function AdminSearchForm({
  action,
  status,
  values,
  categories,
  placeholder,
}: {
  action: string;
  status: string | null;
  values: { q: string | null; mode: string | null; district: string | null; categoryId: string | null };
  categories: { id: string; name: string }[];
  placeholder: string;
}) {
  const t = useT();
  const active = Boolean(values.q || values.mode || values.district || values.categoryId);
  return (
    <form method="get" action={action} role="search" className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr]">
      {status ? <input type="hidden" name="status" value={status} /> : null}
      <div className="space-y-1.5 sm:col-span-2 lg:col-span-1">
        <label htmlFor="admin-q" className="text-sm font-medium text-foreground">
          {t("Search")}
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            id="admin-q"
            name="q"
            type="search"
            defaultValue={values.q ?? ""}
            maxLength={MAX_SEARCH_LENGTH}
            placeholder={placeholder}
            className="pl-9"
          />
        </div>
      </div>
      <Field id="admin-mode" label={t("Type")}>
        <NativeSelect id="admin-mode" name="mode" defaultValue={values.mode ?? ""}>
          <option value="">{t("All types")}</option>
          {bookingModes.map((m) => (
            <option key={m} value={m}>
              {t(bookingModeLabels[m])}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="admin-district" label={t("District")}>
        <NativeSelect id="admin-district" name="district" defaultValue={values.district ?? ""}>
          <option value="">{t("All districts")}</option>
          {sriLankaDistricts.map((d) => (
            <option key={d} value={d}>
              {t(d)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="admin-category" label={t("Category")}>
        <NativeSelect id="admin-category" name="category" defaultValue={values.categoryId ?? ""}>
          <option value="">{t("All categories")}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {t(c.name)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-4">
        <Button type="submit">{t("Search")}</Button>
        {active ? (
          <Link
            href={status ? `${action}?status=${status}` : action}
            className="text-sm font-medium text-muted-foreground hover:text-foreground hover:underline"
          >
            {t("Clear search and filters")}
          </Link>
        ) : null}
      </div>
    </form>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}
