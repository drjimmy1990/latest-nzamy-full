/**
 * The blog list's cards and its page numbers — pure, so `node --test` loads
 * it, and shared by the server (the first page of /blog, its category pages
 * and their numbered pages) and the client list (./BlogList.tsx), so a card
 * reads the same whichever side built it.
 */

import { BLOG_CATEGORY_FALLBACK, blogCategoryLabel } from "./_categories.ts";
import { resolveBlogAuthor } from "../../constants/authors.ts";

/** Articles per list page — the server's pages and the client's "load more". */
export const BLOG_PAGE_SIZE = 24;

/**
 * The highest page number a list route answers. Past the real page count it
 * is a 404 anyway; this bound only refuses absurd numbers before any read.
 */
export const BLOG_MAX_PAGE = 999;

/** The list's columns — the card needs nothing else (never the body). */
export const BLOG_LIST_COLUMNS =
  "id, slug, title, title_en, excerpt, excerpt_en, category, author_name, cover, read_time, views, featured, published_at";

export interface BlogListRow {
  id?: string;
  slug: string;
  title: string;
  title_en?: string | null;
  excerpt?: string | null;
  excerpt_en?: string | null;
  category?: string | null;
  author_name?: string | null;
  cover?: string | null;
  read_time?: string | null;
  views?: number | null;
  featured?: boolean | null;
  published_at?: string | null;
}

export interface BlogListItem {
  id: number | string;
  slug: string;
  category: string;
  tag: string;
  tagEn: string;
  title: string;
  titleEn: string;
  excerpt: string;
  excerptEn: string;
  cover?: string | null;
  author: string;
  authorSlug: string;
  authorEn: string;
  date: string;
  dateEn: string;
  readTime: string;
  readTimeEn: string;
  views: number;
  featured: boolean;
}

export function formatPublished(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return d.toLocaleDateString("ar-SA", { year: "numeric", month: "short" });
  } catch {
    return "";
  }
}

/**
 * `read_time` is a text column, but the seeded corpus stores the frontmatter's
 * numeric `reading_time` (minutes) in it — a bare "6" rendered as "6 قراءة".
 * Give a bare number its unit; pass any already-worded value through unchanged.
 */
export function formatReadTime(value: string | null | undefined, en: boolean): string {
  const raw = (value ?? "").trim();
  if (!raw) return en ? "5 min" : "٥ دقائق";
  if (!/^\d+$/.test(raw)) return raw;
  return en ? `${raw} min` : `${raw} دقائق`;
}

/**
 * One row as a card. `fallbackAuthor` is the platform's own byline: an
 * article with no author_name is the platform's — never a made-up lawyer.
 */
export function rowToListItem(row: BlogListRow, index: number, fallbackAuthor: string): BlogListItem {
  // His stored spellings print the one profile name (owner ٢٦٠).
  const author = resolveBlogAuthor(row, fallbackAuthor);
  const cat = (row.category || "").trim();
  // Raw `sec_*` section codes are never printed — see ./_categories.ts.
  const tag = blogCategoryLabel(cat) ?? BLOG_CATEGORY_FALLBACK;
  const dateStr = formatPublished(row.published_at);
  return {
    id: index + 1,
    slug: row.slug,
    category: cat,
    tag,
    tagEn: tag,
    title: row.title,
    titleEn: row.title_en || row.title,
    excerpt: row.excerpt || "",
    excerptEn: row.excerpt_en || row.excerpt || "",
    cover: row.cover || null,
    author: author.name,
    authorSlug: author.profile?.slug ?? "",
    authorEn: author.nameEn,
    date: dateStr,
    dateEn: dateStr,
    readTime: formatReadTime(row.read_time, false),
    readTimeEn: formatReadTime(row.read_time, true),
    views: row.views ?? 0,
    featured: Boolean(row.featured),
  };
}

/* ── Page numbers ─────────────────────────────────────────────────────── */

/** Pages a list of `total` articles fills (at least 1: an empty list is page 1). */
export function blogPageCount(total: number): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / BLOG_PAGE_SIZE));
}

/**
 * The page number in a /…/page/<n> URL: digits only, 2 to BLOG_MAX_PAGE.
 * `null` for anything else (→ 404 with no read). Page 1 is the list's own
 * address, so "1" is `null` here too — the route sends it there.
 */
export function parseBlogPageParam(raw: string): number | null {
  if (!/^[1-9]\d{0,2}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 2 && n <= BLOG_MAX_PAGE ? n : null;
}

/** The address of page `n` of the list at `base` ("/blog" or "/blog/category/<slug>"). */
export function blogPagePath(base: string, n: number): string {
  return n <= 1 ? base : `${base}/page/${n}`;
}

/**
 * The page links under the list: the first and last page, and two on each
 * side of the current one; `null` marks a gap («…»).
 */
export function blogPageWindow(page: number, pageCount: number): Array<number | null> {
  const out: Array<number | null> = [];
  for (let n = 1; n <= pageCount; n++) {
    if (n === 1 || n === pageCount || Math.abs(n - page) <= 2) out.push(n);
    else if (out[out.length - 1] !== null) out.push(null);
  }
  return out;
}

/**
 * The most articles a list page's filter can hold, from the category tally:
 * the sum of its categories' counts — or, when the tally is degraded (it
 * read only part of the rows), the exact count of every published article,
 * which no filter exceeds. `values` [] = every article.
 */
export function blogFilterUpperBound(
  tally: { categories: readonly { category: string; count: number }[]; degraded: boolean; allTotal: number },
  values: readonly string[],
): number {
  if (!values.length || tally.degraded) return tally.allTotal;
  return tally.categories.filter((c) => values.includes(c.category)).reduce((s, c) => s + c.count, 0);
}

/** True when page `page` is past the last page of a list holding at most `upper` articles. */
export function blogPagePastEnd(page: number, upper: number): boolean {
  return page > 1 && page > blogPageCount(upper);
}

/**
 * PostgREST's answer to a range that starts past the last row (HTTP 416,
 * PGRST103): the page is past the end, not a failed read.
 */
export function isRangePastEndError(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === "PGRST103";
}

/** Arabic-Indic digits for a page number in Arabic copy. */
export function arabicDigits(n: number): string {
  return String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
}

/* ── When the server's read fails ─────────────────────────────────────── */

/**
 * What a list page does when its read fails. During `next build` (phase
 * "phase-production-build") the page is still built — with no cards, the
 * client list then reads them in the browser as before — and its short
 * `revalidate` replaces that copy within minutes. At run time the error is
 * thrown: the cache keeps the last good copy, and no empty list is stored.
 */
export function blogListReadFailure(nextPhase: string | undefined): "client-list" | "throw" {
  return nextPhase === "phase-production-build" ? "client-list" : "throw";
}

/** Seconds a built list page (and its cached reads) is kept before it is rebuilt. */
export const BLOG_LIST_REVALIDATE = 300;

/* ── What the server hands the client list ────────────────────────────── */

/** The first HTML's list: one page of cards, and what the pills need. */
export interface BlogListSeed {
  items: BlogListItem[];
  /** Articles in this list (filtered by its category). */
  total: number;
  page: number;
  pageCount: number;
  /** The stored `category` values the server filtered on (sorted; [] = all). */
  values: string[];
  /** The category tally the pills are drawn from. */
  categories: { category: string; count: number }[];
  /** True when the tally hit the row cap: names are right, counts are not. */
  categoriesDegraded: boolean;
  /** Every published article. */
  allTotal: number;
}
