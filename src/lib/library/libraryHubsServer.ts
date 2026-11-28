/**
 * libraryHubsServer — the server read behind the library hubs (batch seo1).
 * Server-only. What may be listed: libraryHubs.ts.
 * ─────────────────────────────────────────────────────────────────────────────
 * One page = one read of named columns (id / slug, title, type; for a decree
 * also its موجز and review status, only to name it as its own page does),
 * with the service role, through unstable_cache: the database is read at most
 * once per HUB_REVALIDATE_SECONDS for each (kind, page), however often the
 * page is asked for. A failed read THROWS — unstable_cache stores no throw —
 * so a passing outage is never kept as an empty list.
 *
 * The library switch is read first (its own short cache): while the library
 * is closed nothing is listed.
 */

import { unstable_cache } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { getLibraryStatus } from "@/lib/access-control";
import { summaryShown } from "@/lib/library/summaryReview";
import { readSummariesReviewedOnly } from "@/lib/library/summaryReviewServer";
import { libraryDocPath, publicDocumentTitle, type LibraryDocKind } from "./libraryMetadata.ts";
import { isMissingColumnError } from "./optionalColumn.ts";
import { hubPageCount, hubRange, type HubItem, type HubPage } from "./libraryHubs.ts";

/** How long one hub page is kept before the next read. */
export const HUB_REVALIDATE_SECONDS = 3600;

/** The library switch, kept a minute: closing the library empties the hubs within that minute. */
const STATUS_REVALIDATE_SECONDS = 60;

type Row = Record<string, unknown>;
type Supabase = Awaited<ReturnType<typeof createServiceClient>>;

const str = (v: unknown): string => (typeof v === "string" ? v : "");

function supabaseHost(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").host || "unset";
  } catch {
    return "unset";
  }
}

export class HubReadError extends Error {
  constructor(kind: LibraryDocKind, detail: string) {
    super(`library hub read failed (${kind}): ${detail}`);
    this.name = "HubReadError";
  }
}

/** The rows of one page and the kind's total count — or a throw. */
async function readRows(supabase: Supabase, kind: LibraryDocKind, page: number): Promise<{ rows: Row[]; total: number }> {
  const [from, to] = hubRange(page);
  const lib = supabase.schema("library");
  const run = async (table: string, columns: string, key: string) => {
    const { data, error, count } = await lib
      .from(table)
      .select(columns, { count: "exact" })
      .order("title", { ascending: true })
      .order(key, { ascending: true })
      .range(from, to);
    return { data: (data ?? []) as unknown as Row[], error, count };
  };
  let res =
    kind === "law"
      ? await run("laws", "slug, title, type", "slug")
      : kind === "order"
        ? await run("decrees_circulars", "id, title, type, summary_brief, summary_status", "id")
        : kind === "collection"
          ? await run("judicial_collections", "id, title", "id")
          : await run("feqh_books", "id, title", "id");
  // A decree's review status column is optional (as in libraryDocumentSeo):
  // without it no موجز names a decree.
  if (kind === "order" && isMissingColumnError(res.error, "summary_status")) {
    res = await run("decrees_circulars", "id, title, type", "id");
  }
  if (res.error) throw new HubReadError(kind, `${res.error.code ?? "no-code"} ${res.error.message}`);
  if (typeof res.count !== "number") throw new HubReadError(kind, "no count");
  return { rows: res.data, total: res.count };
}

/** One row as a listed link: its public name and its reader path. */
export function hubItem(kind: LibraryDocKind, row: Row, reviewedOnly: boolean): HubItem | null {
  const id = (kind === "law" ? str(row.slug) : str(row.id)).trim();
  if (!id) return null;
  let summary = "";
  if (kind === "order" && "summary_status" in row && summaryShown(row.summary_status, reviewedOnly)) {
    summary = str(row.summary_brief);
  }
  const name = publicDocumentTitle(kind, { title: str(row.title), type: str(row.type), summary });
  return { href: libraryDocPath(kind, id), name };
}

const readHubPage = (host: string, kind: LibraryDocKind, page: number): Promise<HubPage> =>
  unstable_cache(
    async (): Promise<HubPage> => {
      const supabase = await createServiceClient();
      const reviewedOnly = kind === "order" ? await readSummariesReviewedOnly() : false;
      const { rows, total } = await readRows(supabase, kind, page);
      const items = rows.map((r) => hubItem(kind, r, reviewedOnly)).filter((x): x is HubItem => x !== null);
      return { kind, page, pageCount: hubPageCount(total), total, items };
    },
    ["library-hub-v1", host, kind, String(page)],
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
 * One hub page: "closed" while the library is closed, else the page (whose
 * pageCount may be below `page`: the route answers 404). Throws on a failed
 * read — the caller decides between an error page and leaving the list out.
 */
export async function loadHubPage(kind: LibraryDocKind, page: number): Promise<{ status: "closed" } | { status: "ok"; hub: HubPage }> {
  const host = supabaseHost();
  if (await readClosed(host)) return { status: "closed" };
  return { status: "ok", hub: await readHubPage(host, kind, page) };
}
