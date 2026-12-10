/**
 * The admin articles list (profile audit 2026-12-10, F-05 and F-20).
 *
 * A list item carries only what `public.articles` stores: no SEO score and no
 * version number, since the table has neither column. The list has four
 * states — loading, could not load, truly empty, and no match for the search —
 * and a failed read is never filled from the static blog catalogue.
 *
 * A status change or a delete is shown at once and undone when the server
 * refuses it: `withStatus` restores the one article's previous status, and
 * `restoreArticle` puts a deleted article back at its old place.
 *
 * Pure, no imports: `node --test` loads it.
 */

export type ArticleStatus = "published" | "draft" | "review" | "archived";

export interface ArticleListItem {
  id: string;
  slug?: string;
  title: string;
  status: ArticleStatus;
  author: string;
  publishedAt?: string;
}

export interface ArticleListRow {
  id: string;
  slug?: string | null;
  title: string;
  status?: string | null;
  author_name?: string | null;
  published_at?: string | null;
}

const DB_STATUS: Record<string, ArticleStatus> = {
  draft: "draft",
  published: "published",
  archived: "archived",
  review: "review",
};

// Wave 3 (audit 2026-12-10): a row with no author_name shows the byline the
// public blog prints for it (BLOG_FALLBACK_AUTHOR in
// src/constants/platformContent.ts), so the admin sees the name readers see.
export const DEFAULT_ARTICLE_AUTHOR = "فريق نظامي القانوني";

export function rowToListItem(row: ArticleListRow): ArticleListItem {
  const item: ArticleListItem = {
    id: row.id,
    slug: row.slug || row.id,
    title: row.title,
    status: DB_STATUS[row.status ?? "draft"] ?? "draft",
    author: row.author_name || DEFAULT_ARTICLE_AUTHOR,
  };
  if (row.published_at) item.publishedAt = row.published_at;
  return item;
}

export type ArticleListLoad = "loading" | "ready" | "failed";
export type ArticleListView = "loading" | "failed" | "empty" | "no-match" | "rows";

/** What the table shows: `total` is every article read, `shown` those left after search and filter. */
export function articleListView(load: ArticleListLoad, total: number, shown: number): ArticleListView {
  if (load === "loading") return "loading";
  if (load === "failed") return "failed";
  if (total === 0) return "empty";
  return shown === 0 ? "no-match" : "rows";
}

export function statusOf(list: readonly ArticleListItem[], id: string): ArticleStatus | undefined {
  return list.find((article) => article.id === id)?.status;
}

export function withStatus(list: readonly ArticleListItem[], id: string, status: ArticleStatus): ArticleListItem[] {
  return list.map((article) => (article.id === id ? { ...article, status } : article));
}

export interface RemovedArticle {
  item: ArticleListItem;
  index: number;
}

export function withoutArticle(
  list: ArticleListItem[],
  id: string,
): { list: ArticleListItem[]; removed: RemovedArticle | null } {
  const index = list.findIndex((article) => article.id === id);
  if (index < 0) return { list, removed: null };
  return { list: list.filter((article) => article.id !== id), removed: { item: list[index], index } };
}

export function restoreArticle(list: ArticleListItem[], removed: RemovedArticle | null): ArticleListItem[] {
  if (!removed || list.some((article) => article.id === removed.item.id)) return list;
  const at = Math.min(Math.max(removed.index, 0), list.length);
  return [...list.slice(0, at), removed.item, ...list.slice(at)];
}
