import type { MetadataRoute } from "next";
import { unstable_cache } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { getLibraryStatus } from "@/lib/access-control";
import { selectAllPages } from "@/lib/supabase/selectAllPages";
import {
  LIBRARY_SITEMAP_IDS,
  SITEMAP_KIND,
  librarySitemapEntry,
  rowUpdatedDay,
  type LibrarySitemapEntry,
  type LibrarySitemapId,
} from "@/lib/library/libraryMetadata";
import { hubPageUrl } from "@/lib/library/libraryHubs";

/**
 * The library's segmented sitemaps (owner note ١٤ §٢ item ١٠ / §٣): one per
 * document type, at /library-sitemaps/sitemap/<id>.xml, each listed in
 * robots.txt. Documents only — laws, decrees / circulars, judicial
 * collections, fiqh books — never the 13k articles (they live inside their
 * law's page) and never /precedents/judgment (a noindex «قريباً» screen).
 * The root /sitemap.xml keeps the static routes and the blog.
 *
 * Batch seo1: each file also lists its kind's hub (libraryHubs.ts) — except
 * /laws, which the root sitemap lists. A row's lastModified is the day its
 * row last changed (updated_at): the page's own date, not the law's legal
 * date; a row without one carries none. No changeFrequency / priority.
 *
 * Every list is walked with selectAllPages, ordered by the table's primary
 * key (laws.slug, the other three .id), as the service role, through
 * unstable_cache (SITEMAP_REVALIDATE_SECONDS per file). Rendered on request,
 * never at build: a failed read THROWS (a 500 the crawler retries) — it is
 * never cached as an empty list. A closed library yields an empty sitemap.
 */

export const dynamic = "force-dynamic";

const SITEMAP_REVALIDATE_SECONDS = 21600;

export async function generateSitemaps() {
  return LIBRARY_SITEMAP_IDS.map((id) => ({ id }));
}

type Row = Record<string, unknown>;
type Paged = Promise<{ data: Row[] | null; error: { message: string } | null }>;

const TABLE: Record<LibrarySitemapId, { table: string; key: string }> = {
  laws: { table: "laws", key: "slug" },
  orders: { table: "decrees_circulars", key: "id" },
  collections: { table: "judicial_collections", key: "id" },
  books: { table: "feqh_books", key: "id" },
};

export async function readEntries(id: LibrarySitemapId): Promise<LibrarySitemapEntry[]> {
  const supabase = await createServiceClient();
  const kind = SITEMAP_KIND[id];
  const { table, key } = TABLE[id];
  const { data, error } = await selectAllPages<Row>((from, to) =>
    supabase
      .schema("library")
      .from(table)
      .select(`${key}, updated_at`)
      .order(key, { ascending: true })
      .range(from, to) as unknown as Paged);
  if (error) throw new Error(`[library-sitemap] ${id} read failed: ${error.message}`);
  const out: LibrarySitemapEntry[] = [];
  // The hub first. The laws hub's page 1 is /laws/page/1 since l21 (§2.2ن);
  // /laws itself stays in the root sitemap.
  out.push({ url: hubPageUrl(kind, 1) });
  for (const row of data) {
    const value = row[key];
    const entry = librarySitemapEntry(kind, typeof value === "string" ? value : "", rowUpdatedDay(row.updated_at));
    if (entry) out.push(entry);
  }
  return out;
}

const cachedEntries = (id: LibrarySitemapId) =>
  unstable_cache(() => readEntries(id), ["library-sitemap-v2", id], {
    revalidate: SITEMAP_REVALIDATE_SECONDS,
    tags: ["library-sitemap"],
  })();

export default async function sitemap(props: { id: Promise<string> }): Promise<MetadataRoute.Sitemap> {
  const id = await props.id;
  if (!(LIBRARY_SITEMAP_IDS as readonly string[]).includes(id)) return [];
  if ((await getLibraryStatus()).closed) return [];
  return cachedEntries(id as LibrarySitemapId);
}
