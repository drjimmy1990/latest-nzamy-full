/**
 * libraryHubRead — the database reads behind one library hub page, and the
 * order they run in (batch seo1 review). The client is passed in, so
 * `node --test` runs this file against a fake one (libraryHubRead.test.ts);
 * libraryHubsServer.ts wires it to the service client and Next's cache.
 * ─────────────────────────────────────────────────────────────────────────────
 * ORDER. The library switch, then the kind's document count (one cached
 * read per kind, no page number in its key), then — only for a page that
 * exists — that page's rows. A page past the last one is answered (a 404)
 * from the count before any per-page read is made or cached, so the cached
 * page reads never outnumber the real pages.
 *
 * PAST THE END. A range that starts past the last row (PostgREST 416,
 * PGRST103 — a count a little older than the rows) is "past-end" too, never
 * a failed read and never an empty list shown as the hub.
 *
 * FAILURE. Any other failed read THROWS (HubReadError).
 *
 * ORDER OF THE LAWS (LIVE-29-03, batch l20). The laws are read from the view
 * library.laws_hub_order (20261215_72) ordered by (hub_group, hub_title,
 * slug): Arabic titles first, the English checklists and annexes last, a
 * leading file index («05 ») ignored, and the slug (the primary key) breaking
 * every tie — one total order, the same on every page. Until that SQL runs
 * (the view missing: 42P01 / PGRST205 / PGRST106) the read falls back to the
 * old (title, slug) order. The other kinds keep (title, key).
 *
 * Pure: relative imports only.
 */

import type { LibraryDocKind } from "./libraryMetadata.ts";
import { isMissingColumnError, type PgErrorLike } from "./optionalColumn.ts";
import { hubPageCount, hubRange, type HubItem, type HubPage } from "./libraryHubs.ts";

export type HubRow = Record<string, unknown>;

export interface HubReadResult {
  data: unknown[] | null;
  error: PgErrorLike | null;
  count?: number | null;
}

/** The part of a PostgREST query builder these reads use. */
export interface HubQuery extends PromiseLike<HubReadResult> {
  order(column: string, options: { ascending: boolean }): HubQuery;
  range(from: number, to: number): HubQuery;
}

/** `supabase.schema("library")`, as far as these reads use it. */
export interface HubSchema {
  from(table: string): { select(columns: string, options?: { count?: "exact"; head?: boolean }): HubQuery };
}

export class HubReadError extends Error {
  constructor(kind: LibraryDocKind, detail: string) {
    super(`library hub read failed (${kind}): ${detail}`);
    this.name = "HubReadError";
  }
}

/** Each kind's table, its key, and the named columns a listed link needs. */
export const HUB_TABLE: Record<LibraryDocKind, { table: string; key: string; columns: string; withoutReview?: string }> = {
  law: { table: "laws", key: "slug", columns: "slug, title, type" },
  // A decree's review status column is optional (as in libraryDocumentSeo):
  // without it no موجز names a decree.
  order: { table: "decrees_circulars", key: "id", columns: "id, title, type, summary_brief, summary_status", withoutReview: "id, title, type" },
  collection: { table: "judicial_collections", key: "id", columns: "id, title" },
  book: { table: "feqh_books", key: "id", columns: "id, title" },
};

/**
 * The kinds read from an ordering view (LIVE-29-03): the view, its columns
 * (the same names as the table's), and its total order — the last column the
 * kind's unique key.
 */
export const HUB_ORDER_VIEW: Partial<Record<LibraryDocKind, { view: string; orders: readonly string[] }>> = {
  law: { view: "laws_hub_order", orders: ["hub_group", "hub_title", "slug"] },
};

/** The view is not there yet (the SQL has not run): Postgres 42P01, PostgREST's schema-cache misses. */
export function isMissingRelationError(error: PgErrorLike | null | undefined): boolean {
  return error?.code === "42P01" || error?.code === "PGRST205" || error?.code === "PGRST106";
}

/** PostgREST's answer to a range past the last row. */
export function isHubRangePastEnd(error: PgErrorLike | null | undefined): boolean {
  return error?.code === "PGRST103";
}

/** How many documents the kind holds (a count, no rows) — or a throw. */
export async function readHubTotal(lib: HubSchema, kind: LibraryDocKind): Promise<number> {
  const { table, key } = HUB_TABLE[kind];
  const { error, count } = await lib.from(table).select(key, { count: "exact", head: true });
  if (error) throw new HubReadError(kind, `${error.code ?? "no-code"} ${error.message ?? ""}`);
  if (typeof count !== "number") throw new HubReadError(kind, "no count");
  return count;
}

/** One page's rows, "past-end" for a range past the last row — or a throw. */
export async function readHubRows(lib: HubSchema, kind: LibraryDocKind, page: number): Promise<HubRow[] | "past-end"> {
  const [from, to] = hubRange(page);
  const { table, key, columns, withoutReview } = HUB_TABLE[kind];
  const run = (cols: string) =>
    lib.from(table).select(cols).order("title", { ascending: true }).order(key, { ascending: true }).range(from, to);
  const ordered = HUB_ORDER_VIEW[kind];
  if (ordered) {
    let q = lib.from(ordered.view).select(columns);
    for (const col of ordered.orders) q = q.order(col, { ascending: true });
    const viewRes = await q.range(from, to);
    if (!isMissingRelationError(viewRes.error)) {
      if (isHubRangePastEnd(viewRes.error)) return "past-end";
      if (viewRes.error) throw new HubReadError(kind, `${viewRes.error.code ?? "no-code"} ${viewRes.error.message ?? ""}`);
      return (viewRes.data ?? []) as HubRow[];
    }
  }
  let res = await run(columns);
  if (withoutReview && isMissingColumnError(res.error, "summary_status")) res = await run(withoutReview);
  if (isHubRangePastEnd(res.error)) return "past-end";
  if (res.error) throw new HubReadError(kind, `${res.error.code ?? "no-code"} ${res.error.message ?? ""}`);
  return (res.data ?? []) as HubRow[];
}

export type HubLoad = { status: "closed" } | { status: "past-end" } | { status: "ok"; hub: HubPage };

/** The reads loadHubPage runs, each already cached by the caller. */
export interface HubLoadDeps {
  closed(): Promise<boolean>;
  total(kind: LibraryDocKind): Promise<number>;
  /** The owner's "reviewed summaries only" switch (Q96) — read for decrees only. */
  reviewedOnly(): Promise<boolean>;
  /** The page's listed links (its cache key carries `reviewedOnly`). */
  items(kind: LibraryDocKind, page: number, reviewedOnly: boolean): Promise<HubItem[] | "past-end">;
}

/** One hub page, in the order above. */
export async function loadHubPageWith(deps: HubLoadDeps, kind: LibraryDocKind, page: number): Promise<HubLoad> {
  if (await deps.closed()) return { status: "closed" };
  const total = await deps.total(kind);
  const pageCount = hubPageCount(total);
  if (!Number.isInteger(page) || page < 1 || page > pageCount) return { status: "past-end" };
  const reviewedOnly = kind === "order" ? await deps.reviewedOnly() : false;
  const items = await deps.items(kind, page, reviewedOnly);
  // A page after the first with no rows is past the end too (a count a
  // little older than the rows: a plain range read past the last row comes
  // back empty). Page 1 is the hub itself: with no rows it is an empty hub.
  if (items === "past-end" || (page > 1 && items.length === 0)) {
    return page === 1 ? { status: "ok", hub: { kind, page, pageCount, total, items: [] } } : { status: "past-end" };
  }
  return { status: "ok", hub: { kind, page, pageCount, total, items } };
}
