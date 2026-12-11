import "server-only";

/**
 * The one server read behind /lawyers/in, every /lawyers/in/<city> and their
 * sitemap entries (owner decision ٢٦١, batch seo3). Rules and copy:
 * src/lib/lawyers/cityPages.ts.
 *
 * GATE. The same rules as GET /api/v1/lawyers (src/app/api/v1/lawyers/route.ts):
 * `user_type = 'lawyer'`, `verification_status = 'verified'`,
 * `marketplace_visible = true`, `practice_kind <> 'consultant'`. The gate
 * columns are projected so publicCityLawyer() checks them again in code.
 * The projection is an allow-list of public columns: no licence number, bar
 * association, rate, phone or e-mail is ever read here.
 *
 * CLIENT. A cookie-less service-role client (the blog's list read does the
 * same): the answer is the same for every visitor, and cookies() may not be
 * called inside unstable_cache.
 *
 * CACHE. One read for every city page, the cities page and the sitemap, held
 * CITY_PAGES_REVALIDATE seconds (unstable_cache keyed on the Supabase host),
 * bounded by CITY_LAWYERS_READ_CAP rows. The pages are a fixed list
 * (dynamicParams = false), so no address triggers any other read.
 *
 * FAILURE. At run time a failed read THROWS: unstable_cache stores no throw,
 * and the pages and the sitemap keep their last good copy (ISR). During the
 * build (no database behind it), or without the environment at all, the
 * load is "unavailable": the page says the list could not be loaded, is noindex, and
 * is rebuilt on the same short window; the sitemap lists no city page.
 */

import { unstable_cache } from "next/cache";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { supabaseServerOptions } from "@/lib/supabase/serverRoute";
import { isBuildPhase, sitemapReadFailed } from "@/lib/publicSeo/sitemapRead";
import { BETA_MONOPOLY_MODE } from "@/lib/betaConfig";
import { onlyCompleteProfiles } from "@/lib/lawyers/profileComplete";
import {
  CITY_LAWYERS_READ_CAP,
  CITY_PAGES_REVALIDATE,
  LAWYER_CITIES_CACHE_TAG,
  citySitemapPathsFor,
  groupLawyersByCity,
  type CityDirectoryLoad,
} from "@/lib/lawyers/cityPages";

/** Public columns + the gate columns (re-checked in code). Nothing else. */
export const CITY_LAWYER_COLUMNS =
  "id, display_name, display_name_en, city, user_type, " +
  "lawyer_profiles!inner(slug, specialties, years_experience, verification_status, marketplace_visible, practice_kind)";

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

const readListedLawyers = (host: string): Promise<unknown[]> =>
  unstable_cache(
    async (): Promise<unknown[]> => {
      // L-36: and only a complete profile (profileComplete.ts) — the same
      // filters as GET /api/v1/lawyers; publicCityLawyer() re-checks the rule.
      const { data, error } = await onlyCompleteProfiles(
        serviceClient()
          .from("profiles")
          .select(CITY_LAWYER_COLUMNS)
          .eq("user_type", "lawyer")
          .eq("lawyer_profiles.verification_status", "verified")
          .eq("lawyer_profiles.marketplace_visible", true)
          .neq("lawyer_profiles.practice_kind", "consultant"),
      )
        .order("id")
        .limit(CITY_LAWYERS_READ_CAP);
      if (error) throw new Error(`[lawyer cities] read: ${error.message}`);
      return (data ?? []) as unknown[];
    },
    ["lawyer-cities-v1", host],
    { revalidate: CITY_PAGES_REVALIDATE, tags: [LAWYER_CITIES_CACHE_TAG] },
  )();

/** The listed lawyers per city — see the header for the failure policy. */
export async function loadCityDirectory(): Promise<CityDirectoryLoad> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { kind: "unavailable" };
  }
  try {
    const rows = await readListedLawyers(supabaseHost());
    return { kind: "ok", byCity: groupLawyersByCity(rows) };
  } catch (err) {
    if (isBuildPhase()) {
      console.error("[lawyer cities] read failed during the build:", err instanceof Error ? err.message : String(err));
      return { kind: "unavailable" };
    }
    throw err;
  }
}

/**
 * The beta gate (src/lib/lawyers/cityPages.ts cityPageNoIndex): the same flag
 * that keeps /lawyers/browse closed (src/app/lawyers/browse/layout.tsx).
 */
export const CITY_DIRECTORY_CLOSED: boolean = BETA_MONOPOLY_MODE;

/**
 * The sitemap's city entries (paths): only pages that pass the thin-page
 * guard and the beta gate (citySitemapPathsFor). While the directory is
 * closed nothing is read. A failed read is sitemapReadFailed's: nothing
 * during the build, a throw at run time (the previous sitemap stays served).
 */
export async function lawyerCitySitemapPaths(): Promise<string[]> {
  if (CITY_DIRECTORY_CLOSED) return [];
  let load: CityDirectoryLoad;
  try {
    load = await loadCityDirectory();
  } catch (err) {
    return sitemapReadFailed<string>("lawyer cities", err instanceof Error ? err.message : String(err));
  }
  if (load.kind !== "ok") return sitemapReadFailed<string>("lawyer cities", "unavailable");
  return citySitemapPathsFor(load, CITY_DIRECTORY_CLOSED);
}
