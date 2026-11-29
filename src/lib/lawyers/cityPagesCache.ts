import "server-only";

/**
 * cityPagesCache.ts — clears the city pages' one cached read (owner ٢٦١,
 * batch seo3 review, S2) after a write that can change who they list: a
 * lawyer's own profile save (name, city, «الظهور في الدليل», specialties,
 * years, link), a verification decision, an account-type or practice-kind
 * change, an instant approval at sign-up, an admin type change or a deletion.
 *
 * `{ expire: 0 }` expires the tag at once (not stale-while-revalidate), so the
 * next visit to /lawyers/in, any /lawyers/in/<city> or the sitemap reads the
 * list again; the ISR copies of those pages carry the same tag
 * (src/app/lawyers/in/_cityData.ts).
 *
 * Call it only after the write succeeded. It never throws: a clear that
 * cannot run (no request store, e.g. a script) leaves the pages on their
 * normal CITY_PAGES_REVALIDATE window, and the write's answer is unchanged.
 */
import { revalidateTag } from "next/cache";
import { LAWYER_CITIES_CACHE_TAG } from "./cityPages";

export function revalidateLawyerCityPages(): void {
  try {
    revalidateTag(LAWYER_CITIES_CACHE_TAG, { expire: 0 });
  } catch (err) {
    console.error("[lawyer cities] cache clear skipped:", err instanceof Error ? err.message : String(err));
  }
}
