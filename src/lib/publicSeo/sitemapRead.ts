/**
 * sitemapRead.ts — what a sitemap does when its database read fails (batch
 * seo1, rule 3: a failure must not cache an empty list for a whole window).
 *
 * The sitemaps are ISR. At run time a failed read THROWS: Next keeps serving
 * the previous copy and tries again on the next request after the window.
 * During `next build` there may be no database at all (the dummy-env build),
 * so there a failed read gives an empty list and the file still renders its
 * static part.
 *
 * Pure: no imports, so `node --test` loads it.
 */

/** True while `next build` prerenders (Next sets NEXT_PHASE to this value). */
export function isBuildPhase(phase: string | undefined = process.env.NEXT_PHASE): boolean {
  return phase === "phase-production-build";
}

/** A failed read: [] during the build, a throw at run time. */
export function sitemapReadFailed<T>(what: string, reason: string, phase: string | undefined = process.env.NEXT_PHASE): T[] {
  console.error(`[sitemap] ${what} read failed:`, reason);
  if (isBuildPhase(phase)) return [];
  throw new Error(`sitemap: ${what} read failed (${reason})`);
}
