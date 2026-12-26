"use client";

import { ArrowRight, LayoutGrid, Search, SearchX, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

import { searchCatalogue } from "../search";
import type { Catalogue } from "../types";
import { CategoryMedia } from "./category-media";

/**
 * Instant search and category filter over the (cached, active-only)
 * catalogue. State is mirrored to ?q= and ?category= so results are shareable.
 */
export function CatalogueBrowser({ catalogue }: { catalogue: Catalogue }) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const searchId = useId();
  const initialCategory = params.get("category");
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [category, setCategory] = useState<string | null>(
    catalogue.categories.some((c) => c.id === initialCategory) ? initialCategory : null,
  );
  const deferredQuery = useDeferredValue(query);
  const resultsRef = useRef<HTMLParagraphElement>(null);

  const results = useMemo(
    () => searchCatalogue(catalogue, deferredQuery, category, t),
    [catalogue, deferredQuery, category, t],
  );
  const serviceCount = results.reduce((n, r) => n + r.services.length, 0);
  // While searching, only the categories with a match keep their tile, so the results stay close to the search box.
  const tiles = useMemo(() => {
    if (!deferredQuery.trim()) return catalogue.categories;
    const found = new Set(searchCatalogue(catalogue, deferredQuery, null, t).map((r) => r.category.id));
    return catalogue.categories.filter((c) => found.has(c.id) || c.id === category);
  }, [catalogue, deferredQuery, category, t]);

  useEffect(() => {
    const next = new URLSearchParams();
    if (deferredQuery.trim()) next.set("q", deferredQuery.trim());
    if (category) next.set("category", category);
    const qs = next.toString();
    if (qs === window.location.search.replace(/^\?/, "")) return;
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [deferredQuery, category, pathname, router]);

  /** The results are below all the tiles, so a choice also brings them into view. */
  const choose = (id: string | null) => {
    setCategory(id);
    requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };

  const clear = () => {
    setQuery("");
    setCategory(null);
  };

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <div className="relative max-w-xl">
          <label htmlFor={searchId} className="sr-only">
            {t("Search services")}
          </label>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            id={searchId}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Search, e.g. leaking tap, AC service, sofa cleaning")}
            className="h-11 pr-10 pl-10 text-base [&::-webkit-search-cancel-button]:appearance-none"
            autoComplete="off"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={t("Clear search")}
              className="absolute top-1/2 right-2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {tiles.length > 0 ? (
          <div
            role="group"
            aria-label={t("Filter by category")}
            className="grid grid-cols-2 gap-2 min-[360px]:grid-cols-3 sm:grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] sm:gap-2.5"
          >
            <CategoryTile name={t("All services")} active={category === null} onSelect={() => choose(null)}>
              <span className={cn(tileIcon(category === null), "flex shrink-0 items-center justify-center")}>
                <LayoutGrid className="size-5" aria-hidden="true" />
              </span>
            </CategoryTile>
            {tiles.map((c) => (
              <CategoryTile key={c.id} name={t(c.name)} active={category === c.id} onSelect={() => choose(c.id)}>
                <CategoryMedia category={c} className={tileIcon(category === c.id)} />
              </CategoryTile>
            ))}
          </div>
        ) : null}
      </div>

      <p ref={resultsRef} className="scroll-mt-4 text-sm text-muted-foreground" aria-live="polite">
        {results.length === 0
          ? t("No matching services")
          : t("{services} in {categories}", {
              services: t.n(serviceCount, "{n} service", "{n} services"),
              categories: t.n(results.length, "{n} category", "{n} categories"),
            })}
      </p>

      {results.length === 0 ? (
        <div className="flex flex-col items-center rounded-lg border border-dashed bg-card px-6 py-14 text-center">
          <SearchX className="size-8 text-muted-foreground" aria-hidden="true" />
          <p className="mt-3 font-semibold text-foreground">{t("No services match “{query}”", { query })}</p>
          <p className="mt-1 text-sm text-muted-foreground">{t("Try a different word, or browse all categories.")}</p>
          <Button variant="outline" size="lg" className="mt-5" onClick={clear}>
            {t("Clear search and filters")}
          </Button>
        </div>
      ) : (
        <ul className="space-y-4">
          {results.map(({ category: c, services }) => (
            <li key={c.id} className="rounded-lg border bg-card p-5 sm:p-6">
              <div className="flex items-start gap-4">
                <CategoryMedia category={c} />
                <div className="min-w-0 flex-1">
                  <h2 className="text-base font-semibold text-foreground">
                    <Link href={`/services/${c.id}`} className="hover:text-primary">
                      {t(c.name)}
                    </Link>
                  </h2>
                  <p className="mt-0.5 text-sm text-muted-foreground">{t(c.description)}</p>
                </div>
                <Link
                  href={`/services/${c.id}`}
                  className="hidden shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline sm:inline-flex"
                  aria-label={t("View all {name} services", { name: t(c.name) })}
                >
                  {t("View all")}{" "}<ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </div>
              {services.length > 0 ? (
                <ul className="mt-4 grid gap-x-6 gap-y-2 border-t pt-4 sm:grid-cols-2">
                  {services.map((s) => (
                    <li key={s.id} className="text-sm">
                      <span className="font-medium text-foreground">{t(s.name)}</span>
                      <span className="block text-muted-foreground">{t(s.description)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The icon of a tile: soft teal, and solid teal under the pointer. */
const tileIcon = (active: boolean) =>
  cn(
    "size-10 rounded-lg transition-colors duration-200",
    active ? "bg-white/15 text-primary-foreground" : "bg-brand-soft text-primary group-hover:bg-primary group-hover:text-primary-foreground",
  );

function CategoryTile({ name, active, onSelect, children }: { name: string; active: boolean; onSelect: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onSelect}
      className={cn(
        "group flex min-w-0 flex-col items-center gap-2 rounded-lg border px-1 py-3 text-center text-xs leading-snug font-medium transition duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:px-0.5 sm:text-[0.8125rem] sm:tracking-tight",
        active
          ? "border-primary bg-primary text-primary-foreground shadow-md"
          : "bg-card text-foreground shadow-xs hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md motion-reduce:hover:translate-y-0",
      )}
    >
      {children}
      <span className="w-full break-words">{name}</span>
    </button>
  );
}
