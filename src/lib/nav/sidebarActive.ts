/**
 * sidebarActive.ts — which sidebar row is lit for the current address.
 *
 * Pure (no React, no `@/` imports) so node tests load it directly.
 *
 * Profile review 2026-12-10, item E-08: a row whose address carries a query
 * (/ai/draft?mode=notary, /settings?tab=entity) is lit only when the current
 * address carries the same values. A row without a query keeps the path rule.
 */

/** Dashboard homes: lit on their own address only, never on a sub-page. */
export const ROOT_EXACT_PATHS: readonly string[] = [
  "/dashboard/business",
  "/dashboard/client",
  "/dashboard/lawyer",
  "/dashboard/firm",
  "/dashboard/provider",
  "/dashboard/micro",
  "/dashboard/admin",
  "/dashboard/government",
  "/dashboard/ngo",
  "/ai",
];

/** The path rule alone: the row's path is the address, or a parent of it (non-root rows). */
export function sidebarPathActive(itemHref: string, pathname: string): boolean {
  const itemPath = itemHref.split("?")[0];
  if (pathname === itemPath) return true;
  if (ROOT_EXACT_PATHS.includes(itemPath)) return false;
  if (itemPath === "/" || itemPath === "#recent") return false;
  return pathname.startsWith(itemPath + "/");
}

/**
 * The path rule, then — for a row with a query — every value of the row's
 * query must be in the current one. `search` is the current query without the
 * "?" (URLSearchParams#toString), or null while it is not known yet: a query
 * row is then not lit, rather than lighting every sibling at once.
 */
export function sidebarItemActive(itemHref: string, pathname: string, search: string | null): boolean {
  if (!sidebarPathActive(itemHref, pathname)) return false;
  const q = itemHref.indexOf("?");
  if (q < 0) return true;
  if (search === null) return false;
  const want = new URLSearchParams(itemHref.slice(q + 1));
  const have = new URLSearchParams(search);
  for (const [key, value] of want) {
    if (have.get(key) !== value) return false;
  }
  return true;
}
