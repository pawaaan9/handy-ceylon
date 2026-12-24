import "server-only";

import type { CollectionReference, DocumentSnapshot, Query, QueryDocumentSnapshot } from "firebase-admin/firestore";

import { PAGE_SIZE, type Page } from "@/lib/pagination";

/**
 * Reads one page of an ordered query, starting after `after`, keeping only
 * the documents `keep` maps to an item. Filters Firestore can't express are
 * applied here, a batch at a time, until the page is full, the query ends,
 * or `maxScan` documents have been read (then `partial` is set and the next
 * page continues from the last document read, so no record is skipped).
 */
export async function scanPage<T>({
  query,
  after,
  keep,
  pageSize = PAGE_SIZE,
  batchSize,
  maxScan = 600,
  cursorOf = (doc) => doc.id,
}: {
  query: Query;
  after: DocumentSnapshot | null;
  /** Maps each batch of documents to items (null = filtered out). May read related documents. */
  keep: (docs: QueryDocumentSnapshot[]) => Promise<(T | null)[]> | (T | null)[];
  pageSize?: number;
  batchSize?: number;
  maxScan?: number;
  /** What names a document in the URL. A collection group needs more than the id. */
  cursorOf?: (doc: QueryDocumentSnapshot) => string;
}): Promise<Page<T>> {
  const batch = Math.max(batchSize ?? pageSize + 1, 1);
  const items: T[] = [];
  let lastKept: string | null = null;
  let cursor = after;
  let scanned = 0;

  for (;;) {
    const snap = await (cursor ? query.startAfter(cursor) : query).limit(batch).get();
    const mapped = await keep(snap.docs);
    for (let i = 0; i < snap.docs.length; i++) {
      const item = mapped[i];
      if (item === null || item === undefined) continue;
      if (items.length === pageSize) return { items, nextAfter: lastKept, partial: false };
      items.push(item);
      lastKept = cursorOf(snap.docs[i]);
    }
    scanned += snap.docs.length;
    if (snap.docs.length < batch) return { items, nextAfter: null, partial: false };
    const last = snap.docs[snap.docs.length - 1];
    cursor = last;
    if (scanned >= maxScan) {
      return { items, nextAfter: cursorOf(last), partial: items.length < pageSize };
    }
  }
}

/** The document a cursor names, or null (deleted, or not in this collection) for the first page. */
export async function resolveCursor(collection: CollectionReference, after: string | null): Promise<DocumentSnapshot | null> {
  if (!after) return null;
  const snap = await collection.doc(after).get();
  return snap.exists ? snap : null;
}
