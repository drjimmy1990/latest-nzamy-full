/**
 * What the admin article editor may send on save (audit 2026-12-10, F-01).
 *
 * The list GET omits the heavy columns, so editing an existing article first
 * fetches its full row. The editor used to open with EMPTY content and, when
 * that fetch failed or the admin saved before it returned, PATCH
 * `body/cover/excerpt/category: null` — erasing the stored article. Two rules
 * close that:
 *   1. an existing article is saved only once its content has loaded
 *      (canSaveArticle);
 *   2. only the content fields the admin actually changed are sent, diffed
 *      against what was loaded (changedContentPatch).
 */

export interface ArticleContent {
  slug: string;
  cover: string;
  excerpt: string;
  category: string;
  body: string;
}

export const EMPTY_ARTICLE_CONTENT: ArticleContent = { slug: "", cover: "", excerpt: "", category: "", body: "" };

export type ArticleContentLoad = "loading" | "ready" | "failed";

export function canSaveArticle(state: { isNew: boolean; load: ArticleContentLoad }): boolean {
  return state.isNew || state.load === "ready";
}

type NullableField = "cover" | "excerpt" | "category" | "body";
const NULLABLE_FIELDS: readonly NullableField[] = ["cover", "excerpt", "category", "body"];

export type ArticleContentPatch = Partial<Record<NullableField, string | null>>;

export function changedContentPatch(baseline: ArticleContent, current: ArticleContent): ArticleContentPatch {
  const patch: ArticleContentPatch = {};
  for (const field of NULLABLE_FIELDS) {
    if (current[field] === baseline[field]) continue;
    // A field the admin deliberately emptied is cleared, as the editor always did.
    patch[field] = current[field].trim() ? current[field] : null;
  }
  // The slug is never sent on an edit: it is the article's published address,
  // and changing it would break every link already shared (the editor shows it
  // read-only for an existing article). A new article gets one on creation.
  return patch;
}
