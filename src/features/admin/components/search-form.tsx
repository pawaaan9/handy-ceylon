import { Search } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "#i18n";

import { MAX_SEARCH_LENGTH } from "../filters";

/** One search box for a list. A GET form: `keep` carries the page's other filters along. */
export function SearchForm({
  action,
  label,
  placeholder,
  value,
  name = "q",
  keep = {},
}: {
  action: string;
  label: string;
  placeholder: string;
  value: string | null;
  name?: string;
  keep?: Record<string, string | null>;
}) {
  const t = useT();
  const kept = Object.entries(keep).filter((entry): entry is [string, string] => Boolean(entry[1]));
  const clear = kept.length ? `${action}?${new URLSearchParams(kept)}` : action;
  return (
    <form method="get" action={action} role="search" className="flex flex-wrap items-center gap-3">
      {kept.map(([key, v]) => (
        <input key={key} type="hidden" name={key} value={v} />
      ))}
      <div className="relative min-w-0 flex-1 basis-64 sm:max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input name={name} type="search" aria-label={label} defaultValue={value ?? ""} maxLength={MAX_SEARCH_LENGTH} placeholder={placeholder} className="pl-9" />
      </div>
      <Button type="submit" size="lg">
        {t("Search")}
      </Button>
      {value ? (
        <Link href={clear} className="text-sm font-medium text-muted-foreground hover:text-foreground hover:underline">
          {t("Clear search")}
        </Link>
      ) : null}
    </form>
  );
}
