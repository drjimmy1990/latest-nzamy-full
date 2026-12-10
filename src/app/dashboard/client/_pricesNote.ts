/**
 * _pricesNote.ts — the client screens that print catalogue prices say when
 * those prices are the code catalogue's rather than the admin price list's
 * (profile audit 2026-12-10, C-16).
 *
 * useClientPricingCatalog starts from the code catalogue and keeps it when
 * GET /api/client-pricing fails; the server does the same when it cannot
 * read admin_pricing_catalog. Either way `source` stays "admin-seed" — only a
 * read of the admin list answers "backend".
 *
 * Pure and free of "@/" imports so `node --test` can load it.
 */

/** True once loading is over and the admin price list was not the one read. */
export function pricesFromFallback(loading: boolean, source: string): boolean {
  return !loading && source !== "backend";
}

export const PRICES_FALLBACK_AR = "تعذّرت قراءة قائمة الأسعار الحالية، فالأسعار المعروضة إرشادية وقد تتغيّر.";
