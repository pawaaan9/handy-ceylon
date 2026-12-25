import type { Catalogue, CategoryView, ServiceView } from "./types";

export type CatalogueMatch = { category: CategoryView; services: ServiceView[]; categoryMatched: boolean };

function normalise(value: string): string {
  return value.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").trim();
}

/** "leaking" finds "leak" and "paint" finds "painting". Short words say too little to go on. */
const alike = (word: string, text: string) =>
  word.length > 2 && text.split(/[^\p{L}\p{M}\p{N}]+/u).some((other) => other.length > 2 && (other.startsWith(word) || word.startsWith(other)));

/**
 * Filters the catalogue by free-text query and an optional category. A
 * category matching the query keeps all its services; otherwise only the
 * services that match are kept. Every query word must match. When nothing
 * matches all of a sentence ("kitchen tap is leaking"), the categories that
 * match most of it are shown instead. `translate` also finds words in the
 * visitor's own language.
 */
export function searchCatalogue(
  { categories, services }: Catalogue,
  query: string,
  categoryId: string | null,
  translate: (text: string) => string = (text) => text,
): CatalogueMatch[] {
  const words = normalise(query).split(/\s+/).filter(Boolean);
  const wanted = categories.filter((c) => !categoryId || c.id === categoryId);
  const own = (category: CategoryView) => services.filter((s) => s.categoryId === category.id);
  if (words.length === 0) return wanted.map((category) => ({ category, services: own(category), categoryMatched: true }));

  const searchable = (texts: string[]) => normalise(texts.flatMap((text) => [text, translate(text)]).join(" "));
  const categoryText = (c: CategoryView) => searchable([c.name, c.description, ...c.keywords, ...c.subcategories.map((s) => s.name)]);
  const serviceText = (s: ServiceView) => searchable([s.name, s.description]);

  const exact = wanted.flatMap((category): CatalogueMatch[] => {
    const matches = (text: string) => words.every((w) => text.includes(w));
    if (matches(categoryText(category))) return [{ category, services: own(category), categoryMatched: true }];
    const found = own(category).filter((s) => matches(serviceText(s)));
    return found.length > 0 ? [{ category, services: found, categoryMatched: false }] : [];
  });
  if (exact.length > 0 || words.length === 1) return exact;

  const scored = wanted.map((category) => {
    const text = [categoryText(category), ...own(category).map(serviceText)].join(" ");
    return { category, score: words.filter((w) => alike(w, text)).length };
  });
  const best = Math.max(0, ...scored.map((s) => s.score));
  if (best === 0) return [];
  return scored.filter((s) => s.score === best).map(({ category }) => ({ category, services: own(category), categoryMatched: true }));
}
