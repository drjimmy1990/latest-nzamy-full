import "server-only";

/**
 * The blog list's server read — the first HTML of /blog, of every
 * /blog/category/<slug>, and of their numbered pages /…/page/<n> carries the
 * page's cards (title, link, excerpt, date) and the category pills, so the
 * list is readable before any script runs. The browser list
 * (./BlogList.tsx) starts from this and only reads again for a search.
 *
 * CLIENT. A cookie-less service-role client, as the article page and the
 * sitemap use for published articles: the read is the same for every
 * visitor, so it can be cached and shared. Only published rows, and only the
 * card's columns (BLOG_LIST_COLUMNS — never the body).
 *
 * CACHE. Each read is held BLOG_LIST_REVALIDATE seconds (unstable_cache,
 * keyed on the Supabase host, the filter and the offset). So one list page
 * costs the database at most one read per window, however often it is asked
 * for; the category tally (and with it the page count) is one read shared by
 * every list page. A page past the last one is a 404 decided from that tally
 * (blogFilterUpperBound), before any page read is keyed, so the cached page
 * reads never outnumber the real pages. /blog and the category pages are
 * rebuilt on the same window (ISR); the numbered pages are rendered on
 * request from these cached reads.
 *
 * FAILURE. A failed read throws, and unstable_cache does not store a throw.
 * At run time /blog and the category pages then keep their last good copy
 * (ISR); a numbered page answers an error. A range past the last row
 * (PGRST103: a tally a few minutes old) is an empty page, so a 404. During
 * the build it is the client list instead (blogListReadFailure,
 * ./_listItems.ts).
 *
 * ORDER. Newest first, then `id`: many articles share one published_at, and
 * without a unique second key two reads of the same page can disagree.
 */

import { unstable_cache } from "next/cache";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { supabaseServerOptions } from "@/lib/supabase/serverRoute";
import { BLOG_FALLBACK_AUTHOR } from "@/constants/platformContent";
import { blogCategoryBySlug, blogCategoryValues, groupCategoryPills } from "./_categories";
import {
  BLOG_LIST_COLUMNS,
  BLOG_LIST_REVALIDATE,
  BLOG_PAGE_SIZE,
  blogFilterUpperBound,
  blogListReadFailure,
  blogPageCount,
  blogPagePastEnd,
  isRangePastEndError,
  rowToListItem,
  type BlogListItem,
  type BlogListRow,
  type BlogListSeed,
} from "./_listItems";

export type BlogHubLoad =
  | { kind: "ok"; seed: BlogListSeed }
  /** The page number is past the last page: a 404. */
  | { kind: "past-end" }
  /** No read was possible (the build without a database): the client list reads. */
  | { kind: "unavailable" };

interface Tally {
  categories: { category: string; count: number }[];
  degraded: boolean;
  allTotal: number;
}

function supabaseHost(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").host || "unset";
  } catch {
    return "unset";
  }
}

function serviceClient() {
  return createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
    ...supabaseServerOptions(),
  });
}

/** The published articles' categories with counts — the pills, and every page count. */
const readTally = (host: string): Promise<Tally> =>
  unstable_cache(
    async (): Promise<Tally> => {
      const { data, count, error } = await serviceClient()
        .from("articles")
        .select("category", { count: "exact" })
        .eq("status", "published");
      if (error) throw new Error(`[blog list] category tally: ${error.message}`);
      const rows = (data ?? []) as { category: string | null }[];
      const counts = new Map<string, number>();
      for (const row of rows) {
        const c = typeof row.category === "string" ? row.category.trim() : "";
        if (!c) continue;
        counts.set(c, (counts.get(c) ?? 0) + 1);
      }
      const categories = [...counts.entries()]
        .map(([category, n]) => ({ category, count: n }))
        .sort((a, b) => b.count - a.count);
      const allTotal = typeof count === "number" ? count : rows.length;
      return { categories, degraded: allTotal > rows.length, allTotal };
    },
    ["blog-list-tally-v1", host],
    { revalidate: BLOG_LIST_REVALIDATE, tags: ["blog-list"] },
  )();

/** One page of cards for the filter `values` ([] = every article). */
const readPage = (host: string, values: string[], offset: number): Promise<{ rows: BlogListRow[]; total: number }> =>
  unstable_cache(
    async () => {
      let query = serviceClient()
        .from("articles")
        .select(BLOG_LIST_COLUMNS, { count: "exact" })
        .eq("status", "published")
        .order("published_at", { ascending: false, nullsFirst: false })
        .order("id", { ascending: false })
        .range(offset, offset + BLOG_PAGE_SIZE - 1);
      if (values.length === 1) query = query.eq("category", values[0]);
      else if (values.length > 1) query = query.in("category", values);
      const { data, count, error } = await query;
      // Past the last row (the tally was a few minutes old): no rows, a 404.
      if (isRangePastEndError(error)) return { rows: [], total: 0 };
      if (error) throw new Error(`[blog list] page read: ${error.message}`);
      const rows = (data ?? []) as unknown as BlogListRow[];
      return { rows, total: typeof count === "number" ? count : rows.length };
    },
    ["blog-list-page-v2", host, values.join("\u0001"), String(offset)],
    { revalidate: BLOG_LIST_REVALIDATE, tags: ["blog-list"] },
  )();

/**
 * Page `page` (1-based) of /blog, or of the category page `categorySlug`
 * (the route has already checked the slug).
 */
export async function loadBlogHub({ categorySlug, page }: { categorySlug?: string; page: number }): Promise<BlogHubLoad> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { kind: "unavailable" };
  }
  try {
    const host = supabaseHost();
    const tally = await readTally(host);
    const fixed = categorySlug ? blogCategoryBySlug(categorySlug) : null;
    const label = fixed ? fixed.label : "all";
    // The same values the client list filters on (./BlogList.tsx), so its
    // first render matches this one and it does not read again.
    const fromTally = groupCategoryPills(tally.categories).find((p) => p.id === label)?.values ?? [];
    const values = blogCategoryValues(label, fromTally);

    // A page past the end is a 404 without reading its rows. The bound is
    // never below the filtered count, so this never refuses a real page.
    if (blogPagePastEnd(page, blogFilterUpperBound(tally, values))) return { kind: "past-end" };

    const offset = (page - 1) * BLOG_PAGE_SIZE;
    const { rows, total } = await readPage(host, values, offset);
    const pageCount = blogPageCount(total);
    if (page > pageCount) return { kind: "past-end" };
    return {
      kind: "ok",
      seed: {
        items: rows.map((row, i) => rowToListItem(row, offset + i, BLOG_FALLBACK_AUTHOR)),
        total,
        page,
        pageCount,
        values,
        categories: tally.categories,
        categoriesDegraded: tally.degraded,
        allTotal: tally.allTotal,
      },
    };
  } catch (err) {
    if (blogListReadFailure(process.env.NEXT_PHASE) === "client-list") {
      console.error("[blog list] read failed during the build; the page lists in the browser:", err);
      return { kind: "unavailable" };
    }
    throw err;
  }
}

/* ── An author's page (/team/<slug>, owner ٢٦٠) ────────────────────────── */

export type AuthorArticlesLoad =
  | { kind: "ok"; items: BlogListItem[]; total: number }
  /** No read was possible (the build without a database): the page shows no list. */
  | { kind: "unavailable" };

/** The newest BLOG_PAGE_SIZE articles stored under one of `names`, and their count. */
const readAuthorPage = (host: string, names: readonly string[]): Promise<{ rows: BlogListRow[]; total: number }> =>
  unstable_cache(
    async () => {
      const { data, count, error } = await serviceClient()
        .from("articles")
        .select(BLOG_LIST_COLUMNS, { count: "exact" })
        .eq("status", "published")
        .in("author_name", [...names])
        .order("published_at", { ascending: false, nullsFirst: false })
        .order("id", { ascending: false })
        .range(0, BLOG_PAGE_SIZE - 1);
      if (error) throw new Error(`[author page] article read: ${error.message}`);
      const rows = (data ?? []) as unknown as BlogListRow[];
      return { rows, total: typeof count === "number" ? count : rows.length };
    },
    ["author-articles-v1", host, names.join("\u0001")],
    { revalidate: BLOG_LIST_REVALIDATE, tags: ["blog-list"] },
  )();

/**
 * One writer's newest articles for his page: a single cached read (one per
 * BLOG_LIST_REVALIDATE window, whoever asks), at most BLOG_PAGE_SIZE cards —
 * the rest are in /blog. Only rows whose byline is his (isAuthor) are kept.
 * A failed read throws at run time (the page keeps its last good copy); during
 * the build the page is built without the list (blogListReadFailure).
 */
export async function loadAuthorArticles(
  names: readonly string[],
  isAuthor: (name: string | null | undefined) => boolean,
): Promise<AuthorArticlesLoad> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { kind: "unavailable" };
  }
  try {
    const { rows, total } = await readAuthorPage(supabaseHost(), names);
    const mine = rows.filter((row) => isAuthor(row.author_name));
    return {
      kind: "ok",
      items: mine.map((row, i) => rowToListItem(row, i, BLOG_FALLBACK_AUTHOR)),
      total,
    };
  } catch (err) {
    if (blogListReadFailure(process.env.NEXT_PHASE) === "client-list") {
      console.error("[author page] read failed during the build; the page is built without the list:", err);
      return { kind: "unavailable" };
    }
    throw err;
  }
}
