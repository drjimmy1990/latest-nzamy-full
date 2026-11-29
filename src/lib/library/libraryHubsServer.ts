/**
 * libraryHubsServer — the server read behind the library hubs (batch seo1).
 * Server-only. What may be listed: libraryHubs.ts. The reads themselves and
 * their order: libraryHubRead.ts (pure, tested against a fake client).
 * ─────────────────────────────────────────────────────────────────────────────
 * Each read goes through unstable_cache, with the service role:
 *   - the library switch (a minute);
 *   - each kind's document count (HUB_REVALIDATE_SECONDS, keyed per kind — no
 *     page number), which decides the 404 past the last page before any
 *     page is read;
 *   - one page's named columns (id / slug, title, type; for a decree also
 *     its موجز and review status, only to name it as its own page does),
 *     keyed per (kind, page, the "reviewed summaries only" switch). The
 *     switch is read OUTSIDE the cached function (its own 30-second memo),
 *     so turning it on reaches the hub within that time, as on the document
 *     pages.
 * So the database is read at most once per window for each count and each
 * real page, however often a page is asked for. A failed read THROWS —
 * unstable_cache stores no throw — so a passing outage is never kept as an
 * empty list.
 */

import { unstable_cache } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { getLibraryStatus } from "@/lib/access-control";
import { summaryShown } from "@/lib/library/summaryReview";
import { readSummariesReviewedOnly } from "@/lib/library/summaryReviewServer";
import { libraryDocPath, publicDocumentTitle, type LibraryDocKind } from "./libraryMetadata.ts";
import type { HubItem } from "./libraryHubs.ts";
import { loadHubPageWith, readHubRows, readHubTotal, type HubLoad, type HubRow, type HubSchema } from "./libraryHubRead.ts";

export { HubReadError } from "./libraryHubRead.ts";

/** How long one hub page (and each kind's count) is kept before the next read. */
export const HUB_REVALIDATE_SECONDS = 3600;

/** The library switch, kept a minute: closing the library empties the hubs within that minute. */
const STATUS_REVALIDATE_SECONDS = 60;

const str = (v: unknown): string => (typeof v === "string" ? v : "");

function supabaseHost(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").host || "unset";
  } catch {
    return "unset";
  }
}

async function librarySchema(): Promise<HubSchema> {
  const supabase = await createServiceClient();
  return supabase.schema("library") as unknown as HubSchema;
}

/** One row as a listed link: its public name and its reader path. */
export function hubItem(kind: LibraryDocKind, row: HubRow, reviewedOnly: boolean): HubItem | null {
  const id = (kind === "law" ? str(row.slug) : str(row.id)).trim();
  if (!id) return null;
  let summary = "";
  if (kind === "order" && "summary_status" in row && summaryShown(row.summary_status, reviewedOnly)) {
    summary = str(row.summary_brief);
  }
  const name = publicDocumentTitle(kind, { title: str(row.title), type: str(row.type), summary });
  return { href: libraryDocPath(kind, id), name };
}

const readTotal = (host: string, kind: LibraryDocKind): Promise<number> =>
  unstable_cache(async () => readHubTotal(await librarySchema(), kind), ["library-hub-total-v1", host, kind], {
    revalidate: HUB_REVALIDATE_SECONDS,
    tags: ["library-hub"],
  })();

const readHubPage = (host: string, kind: LibraryDocKind, page: number, reviewedOnly: boolean): Promise<HubItem[] | "past-end"> =>
  unstable_cache(
    async (): Promise<HubItem[] | "past-end"> => {
      const rows = await readHubRows(await librarySchema(), kind, page);
      if (rows === "past-end") return rows;
      return rows.map((r) => hubItem(kind, r, reviewedOnly)).filter((x): x is HubItem => x !== null);
    },
    // v3 (batch seo2, owner ٢٥٥): names keep the number and date — no old list served after deploy.
    // v4 (batch l20, LIVE-29-03): the laws in the hub order, file index dropped from the names.
    ["library-hub-v4", host, kind, String(page), reviewedOnly ? "r" : "a"],
    { revalidate: HUB_REVALIDATE_SECONDS, tags: ["library-hub"] },
  )();

const readClosed = (host: string): Promise<boolean> =>
  unstable_cache(async () => (await getLibraryStatus()).closed, ["library-hub-status-v1", host], {
    revalidate: STATUS_REVALIDATE_SECONDS,
    tags: ["library-hub"],
  })();

/** The library switch as the hubs read it (cached a minute): their <head> goes noindex while closed. */
export async function hubLibraryClosed(): Promise<boolean> {
  try {
    return await readClosed(supabaseHost());
  } catch {
    return false;
  }
}

/**
 * One hub page: "closed" while the library is closed, "past-end" for a page
 * past the last one (the route answers 404 — decided from the cached count,
 * before the page is read), else the page. Throws on a failed read — the
 * caller decides between an error page and leaving the list out.
 */
export async function loadHubPage(kind: LibraryDocKind, page: number): Promise<HubLoad> {
  const host = supabaseHost();
  return loadHubPageWith(
    {
      closed: () => readClosed(host),
      total: (k) => readTotal(host, k),
      reviewedOnly: readSummariesReviewedOnly,
      items: (k, p, reviewedOnly) => readHubPage(host, k, p, reviewedOnly),
    },
    kind,
    page,
  );
}
