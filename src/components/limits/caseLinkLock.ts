/**
 * caseLinkLock.ts — A-12 (profile audit 2026-12-10): a link that opens a case
 * page. On the free side the case page opens only a case that reached the
 * lawyer from the market (isMarketClaimedCase); any other case shows the plan
 * teaser. So such a link carries 🔒 + the plan when the summary says the case
 * is NOT a market case. When it cannot say (null), no chip is drawn — the
 * case page still decides. Pure, no imports: `node --test` loads it.
 */

/** The summary's per-row flag; an older server sends none → null. */
export function marketCaseOf(row: unknown): boolean | null {
  const v = row && typeof row === "object" ? (row as { marketCase?: unknown }).marketCase : undefined;
  return typeof v === "boolean" ? v : null;
}

export function caseLinkLocked(locked: boolean, marketCase: boolean | null): boolean {
  return locked && marketCase === false;
}
