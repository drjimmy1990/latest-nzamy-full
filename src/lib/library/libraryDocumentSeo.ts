/**
 * libraryDocumentSeo — the server read behind a library document's <head>,
 * JSON-LD and SSR shell (owner note ١٤, phase 1). Server-only.
 * ─────────────────────────────────────────────────────────────────────────────
 * One read per request (React cache(): generateMetadata and the layout body
 * share it), with the SERVICE ROLE and named columns: summary_brief,
 * latest_update and issue_date_hijri are column-locked for anon (20261004_01,
 * 20261025_20, T28-22). Nothing the read returns leaves this module raw — it
 * is shaped by libraryMetadata.ts as a guest sees the document, whoever asked
 * (no cookie client here, so no tier can reach a shared HTML or cache).
 *
 * Never throws. The library switch (platform_settings.library_status) is read
 * first: while it is closed nothing about a document is read or rendered.
 */

import { cache } from "react";
import type { Metadata } from "next";
import { buildLibraryFallbackMetadata, buildLibraryMetadata } from "@/lib/seo";
import { createServiceClient } from "@/lib/supabase/server";
import { checkLibraryAccess, getLibraryStatus } from "@/lib/access-control";
import { summaryShown } from "@/lib/library/summaryReview";
import { readSummariesReviewedOnly } from "@/lib/library/summaryReviewServer";
import {
  decodeRouteSlug,
  descriptionDocumentName,
  lawDateModified,
  ORDER_TYPE_LABEL,
  publicDescription,
  publicDocumentTitle,
  publicFieldsDescription,
  type LibraryDocKind,
  type LibraryDocSeo,
} from "./libraryMetadata.ts";
import { isMissingColumnError } from "./optionalColumn.ts";
import { effectiveFreeLimit } from "./previewLimit.ts";
import { lawPublicExcerpt } from "./lawPublicExcerpt.ts";
import { legacyTarget } from "./legacyLibrarySlugs.ts";

export type LibraryDocLoad =
  | { status: "ok"; doc: LibraryDocSeo; shell?: LibraryDocShell }
  | { status: "closed" | "not_found" | "error" };

/** What the server-rendered «عن هذا الكتاب / النظام» block may show. */
export interface LibraryDocShell {
  author: string;
  /** Top-level chapter titles, in book order (at most SHELL_TOC_LIMIT). */
  toc: string[];
  tocTruncated: boolean;
  /**
   * A law's first article as a guest's reader shows it, cut short
   * (lawPublicExcerpt.ts; owner 18 Nov, item 4.1) — or null.
   */
  excerpt?: string | null;
}

export const SHELL_TOC_LIMIT = 60;

/** decrees_circulars.id is a uuid: anything else is "no such decree", not a 22P02 error. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isClosed = cache(async (): Promise<boolean> => (await getLibraryStatus()).closed);

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/**
 * Q96 (batch l12): may this document's موجز appear in the <head> / JSON-LD /
 * SSR shell? Only when reviewed, while library_summaries_reviewed_only is on
 * (the default) — the same rule as the library API. The status is its own
 * read, so a missing column (decrees before 20261202_50) or a failed read
 * means "not reviewed": the description falls back to the generic line.
 */
async function summaryAllowed(table: "laws" | "decrees_circulars", key: "slug" | "id", value: string): Promise<boolean> {
  if (!(await readSummariesReviewedOnly())) return true;
  try {
    const supabase = await createServiceClient();
    const { data, error } = await supabase.schema("library").from(table).select("summary_status").eq(key, value).maybeSingle();
    return !error && summaryShown((data as { summary_status?: unknown } | null)?.summary_status, true);
  } catch {
    return false;
  }
}

async function readLaw(slug: string): Promise<LibraryDocLoad> {
  const supabase = await createServiceClient();
  let { data, error } = await supabase
    .schema("library")
    .from("laws")
    .select("slug, title, type, status, summary_brief, latest_update, issue_date_hijri")
    .eq("slug", slug)
    .maybeSingle();
  // summary_brief comes with 20261025_20 (as in /api/library/init): before
  // it, the same read without the موجز — a generic description, not a failure.
  if (isMissingColumnError(error, "summary_brief")) {
    console.warn("[library-seo] library.laws.summary_brief is missing — law descriptions fall back to the generic line");
    ({ data, error } = await supabase
      .schema("library")
      .from("laws")
      .select("slug, title, type, status, latest_update, issue_date_hijri")
      .eq("slug", slug)
      .maybeSingle());
  }
  if (error) {
    console.error(`[library-seo] law read failed for "${slug}":`, error.code ?? "no-code", error.message);
    return { status: "error" };
  }
  if (!data) return { status: "not_found" };
  const type = str(data.type);
  const lawSlug = str(data.slug) || slug;
  const showSummary = await summaryAllowed("laws", "slug", lawSlug);
  const name = publicDocumentTitle("law", { title: str(data.title), type });
  const status = str((data as Record<string, unknown>).status) || null;
  const { excerpt, articleCount } = await readLawExcerpt(supabase, lawSlug);
  return {
    status: "ok",
    doc: {
      kind: "law",
      id: lawSlug,
      name,
      // Batch seo1: no reviewed موجز → the law's own line from its public
      // fields (name, article count, status), not one line shared by all.
      // Owner ٢٥٥ opens the number and date in the NAME only: the description
      // is built from the name without them (descriptionDocumentName).
      description: publicDescription("law", showSummary ? str((data as Record<string, unknown>).summary_brief) : "", publicFieldsDescription("law", { name: descriptionDocumentName("law", { title: str(data.title), type }), status, articleCount })),
      dateModified: lawDateModified(data),
      legislationType: type || null,
      status,
    },
    shell: { author: "", toc: [], tocTruncated: false, excerpt },
  };
}

/**
 * The law's first article for the server-rendered block, by the reader's own
 * paywall for a GUEST (checkLibraryAccess(null, …) + effectiveFreeLimit, as
 * /api/library/laws/[slug] computes it) — lawPublicExcerpt.ts decides what
 * is printed. Supplementary: any failure is no excerpt, never a failed page.
 * articles is server-only (20260929_01): read with the service role here, and
 * only id, text and status of ONE row.
 */
async function readLawExcerpt(
  supabase: Awaited<ReturnType<typeof createServiceClient>>,
  slug: string,
): Promise<{ excerpt: string | null; articleCount: number | null }> {
  try {
    const [{ count, error: countError }, { data: rows, error: rowError }, access] = await Promise.all([
      supabase.schema("library").from("articles").select("id", { count: "exact", head: true }).eq("law_slug", slug),
      supabase
        .schema("library")
        .from("articles")
        .select("id, text, status")
        .eq("law_slug", slug)
        .order("order_index", { ascending: true })
        .order("id", { ascending: true })
        .limit(1),
      checkLibraryAccess(null, slug, 0),
    ]);
    const articleCount = !countError && typeof count === "number" && count > 0 ? count : null;
    if (rowError || articleCount === null) return { excerpt: null, articleCount };
    return { excerpt: lawPublicExcerpt((rows ?? [])[0], effectiveFreeLimit(access, articleCount)), articleCount };
  } catch (err) {
    console.warn(`[library-seo] law excerpt read failed for "${slug}":`, err);
    return { excerpt: null, articleCount: null };
  }
}

async function readOrder(id: string): Promise<LibraryDocLoad> {
  if (!UUID.test(id)) return { status: "not_found" };
  const supabase = await createServiceClient();
  const { data, error } = await supabase
    .schema("library")
    .from("decrees_circulars")
    .select("id, title, type, issuer, summary_brief, summary")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    console.error(`[library-seo] decree read failed for "${id}":`, error.code ?? "no-code", error.message);
    return { status: "error" };
  }
  if (!data) return { status: "not_found" };
  // Q96: an unreviewed decree موجز stays out of the title, description and shell.
  const showSummary = await summaryAllowed("decrees_circulars", "id", str(data.id) || id);
  const brief = showSummary ? str(data.summary_brief) : "";
  const full = showSummary ? str(data.summary) : "";
  const summary = brief || full;
  const name = publicDocumentTitle("order", { title: str(data.title), type: str(data.type), summary });
  const typeLabel = ORDER_TYPE_LABEL[str(data.type)] ?? null;
  return {
    status: "ok",
    doc: {
      kind: "order",
      id: str(data.id) || id,
      name,
      // Batch seo1: no reviewed موجز → its own line from the name, the
      // instrument and the issuing body (all shown on the decree's page).
      description: publicDescription("order", brief, full, publicFieldsDescription("order", { name: descriptionDocumentName("order", { title: str(data.title), type: str(data.type), summary }), typeLabel, issuer: str(data.issuer) })),
      // A decree's own date is its issue date — a subscriber's (٣١٨). No
      // visitor-visible legislative-event date exists for decrees yet.
      dateModified: null,
      legislationType: ORDER_TYPE_LABEL[str(data.type)] ?? null,
    },
  };
}

async function readCollection(id: string): Promise<LibraryDocLoad> {
  const supabase = await createServiceClient();
  const { data, error } = await supabase
    .schema("library")
    .from("judicial_collections")
    .select("id, title, court, description, ruling_count")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    console.error(`[library-seo] collection read failed for "${id}":`, error.code ?? "no-code", error.message);
    return { status: "error" };
  }
  if (!data) return { status: "not_found" };
  const title = str(data.title);
  const court = str(data.court);
  return {
    status: "ok",
    doc: {
      kind: "collection",
      id: str(data.id) || id,
      name: publicDocumentTitle("collection", { title }),
      description: publicDescription("collection", str(data.description), court ? `${title} — ${court}` : ""),
      dateModified: null,
      collectionSize: typeof data.ruling_count === "number" ? data.ruling_count : null,
    },
  };
}

async function readBook(id: string): Promise<LibraryDocLoad> {
  const supabase = await createServiceClient();
  const { data, error } = await supabase
    .schema("library")
    .from("feqh_books")
    .select("id, title, author, description")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    console.error(`[library-seo] book read failed for "${id}":`, error.code ?? "no-code", error.message);
    return { status: "error" };
  }
  if (!data) return { status: "not_found" };
  const title = str(data.title);
  const author = str(data.author);
  // The TOC is supplementary: a failed read is no TOC, never a failed page.
  const { data: chapters, error: tocError } = await supabase
    .schema("library")
    .from("feqh_chapters")
    .select("title")
    .eq("book_id", id)
    .order("order_index", { ascending: true })
    .order("id", { ascending: true })
    .limit(SHELL_TOC_LIMIT + 1);
  if (tocError) console.warn(`[library-seo] book TOC read failed for "${id}":`, tocError.message);
  const titles = (chapters ?? []).map((c: { title?: unknown }) => str(c.title).trim()).filter(Boolean);
  return {
    status: "ok",
    doc: {
      kind: "book",
      id: str(data.id) || id,
      name: publicDocumentTitle("book", { title }),
      description: publicDescription("book", str(data.description), author ? `${title} — ${author}` : ""),
      dateModified: null,
      author: author || null,
    },
    shell: { author, toc: titles.slice(0, SHELL_TOC_LIMIT), tocTruncated: titles.length > SHELL_TOC_LIMIT },
  };
}

const READERS: Record<LibraryDocKind, (id: string) => Promise<LibraryDocLoad>> = {
  law: readLaw,
  order: readOrder,
  collection: readCollection,
  book: readBook,
};

/**
 * The document behind a reader route, as a guest may see it. `rawSlug` is the
 * route param; it is decoded once here (the database stores ids decoded).
 */
export const loadLibraryDocSeo = cache(async (kind: LibraryDocKind, rawSlug: string): Promise<LibraryDocLoad> => {
  try {
    if (await isClosed()) return { status: "closed" };
    const id = decodeRouteSlug(rawSlug).trim();
    if (!id) return { status: "not_found" };
    return await READERS[kind](id);
  } catch (err) {
    console.error(`[library-seo] ${kind} read threw:`, err);
    return { status: "error" };
  }
});

/** A legacy collection / book slug: the reader redirects or explains it (legacyLibrarySlugs.ts). */
function isLegacySlug(kind: LibraryDocKind, rawSlug: string): boolean {
  if (kind !== "collection" && kind !== "book") return false;
  return legacyTarget(kind, decodeRouteSlug(rawSlug)) !== null;
}

/**
 * Owner file 20 §2, file 15 row 42 (batch l9): the document does not exist —
 * the reader layouts then call notFound() in their BODY (a metadata-only
 * notFound() was streamed as a 200 in a production build). Only a definite
 * miss: the read is the same exact-id match the reader's API makes (which
 * answers 404 too); "closed" and "error" are never a miss, nor a legacy
 * collection / book slug the reader redirects or explains.
 */
export function isMissingLibraryDoc(kind: LibraryDocKind, rawSlug: string, load: LibraryDocLoad): boolean {
  return load.status === "not_found" && !isLegacySlug(kind, rawSlug);
}

/**
 * generateMetadata for a reader route: the document's own <head> when it
 * reads; noindex with no database value when the library is closed; the
 * section's generic, indexable <head> when the read failed (a passing outage
 * must not de-index a real page).
 *
 * A document that does not exist (isMissingLibraryDoc) gets the noindex,
 * canonical-less head here and a 404 from its layout's body (batch l9).
 */
export async function libraryDocMetadata(kind: LibraryDocKind, rawSlug: string): Promise<Metadata> {
  const load = await loadLibraryDocSeo(kind, rawSlug);
  if (load.status === "ok") {
    return buildLibraryMetadata({ kind, id: load.doc.id, name: load.doc.name, description: load.doc.description });
  }
  // A failed read of what may be a real page keeps its own canonical (never
  // the section's /laws or /precedents, which a child would otherwise inherit).
  const id = load.status === "error" ? decodeRouteSlug(rawSlug).trim() : "";
  return buildLibraryFallbackMetadata(kind, { noIndex: load.status !== "error", id: id || undefined });
}
