/**
 * Cursor pagination shared by every list. A page is addressed by the id of
 * the last item on the previous page (`after`); `trail` keeps the earlier
 * cursors so "Previous" works without counting from the start. Both live in
 * the URL, so pages are linkable and work without JavaScript.
 */
export const PAGE_SIZE = 20;
const MAX_TRAIL = 50;
/** Document ids; `~` joins a parent's id to its child's in lists across parents. */
const cursorPattern = /^[A-Za-z0-9_-]{1,128}(~[A-Za-z0-9_-]{1,128})?$/;

export type PageRequest = { after: string | null; trail: string[] };

export type Page<T> = {
  items: T[];
  /** Cursor for the next page, or null on the last page. */
  nextAfter: string | null;
  /**
   * True when the server stopped looking before filling the page (filters
   * matched few of the records it scanned). The next page continues the search.
   */
  partial: boolean;
};

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Reads `after` and `trail` from search params; anything malformed means the first page. */
export function parsePageRequest(params: Params): PageRequest {
  const after = one(params.after);
  if (!after || !cursorPattern.test(after)) return { after: null, trail: [] };
  const trail = (one(params.trail) ?? "")
    .split(".")
    .filter((c) => cursorPattern.test(c))
    .slice(-MAX_TRAIL);
  return { after, trail };
}

/** 1-based page number, for "Page 3" labels. */
export const pageNumber = (page: PageRequest) => (page.after ? page.trail.length + 2 : 1);

function hrefWith(basePath: string, params: Params, cursor: PageRequest | null): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === "after" || key === "trail") continue;
    const v = one(value);
    if (v) query.set(key, v);
  }
  if (cursor?.after) {
    query.set("after", cursor.after);
    if (cursor.trail.length) query.set("trail", cursor.trail.join("."));
  }
  const qs = query.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

/** Links for the previous and next pages, keeping every other search param (filters). */
export function pageLinks(
  basePath: string,
  params: Params,
  page: PageRequest,
  nextAfter: string | null,
): { previous: string | null; next: string | null } {
  let previous: string | null = null;
  if (page.after) {
    const trail = page.trail.slice(0, -1);
    const prevAfter = page.trail.at(-1) ?? null;
    previous = hrefWith(basePath, params, prevAfter ? { after: prevAfter, trail } : null);
  }
  const next = nextAfter
    ? hrefWith(basePath, params, {
        after: nextAfter,
        trail: page.after ? [...page.trail, page.after].slice(-MAX_TRAIL) : [],
      })
    : null;
  return { previous, next };
}

/** A filter link that always starts again from the first page. */
export function filterHref(basePath: string, params: Params, changes: Record<string, string | null>): string {
  const merged: Params = { ...params };
  for (const [key, value] of Object.entries(changes)) merged[key] = value ?? undefined;
  return hrefWith(basePath, merged, null);
}
