/**
 * officialProfilesServer.ts — reads the official accounts setting
 * (./officialProfiles.ts, owner ٢٥٨) for the home page's Organization JSON-LD
 * and GET /api/v1/public/official-profiles (the /contact icons).
 *
 * The same plain cached fetch as platformRegistryServer.ts: cached by Next
 * for 5 minutes (`next.revalidate`), NOT `no-store`, so the home page stays
 * a 5-minute ISR page. An admin's save clears the tag at once
 * (revalidateOfficialProfiles, PATCH /api/v1/admin/settings); otherwise a
 * change shows within about five minutes.
 *
 * FAILS TO EMPTY: no env, a timeout, no row or any error answers [] —
 * nothing the admin has not switched on is ever printed.
 * Server-only (reads the service-role key).
 */
import "server-only";
import { revalidateTag } from "next/cache";
import { OFFICIAL_PROFILES_KEY, officialProfilesFromRows, type OfficialProfile } from "./officialProfiles";
import { supabaseServerUrl } from "@/lib/supabase/serverRoute";

export const OFFICIAL_PROFILES_REVALIDATE_SECONDS = 300;
/** The cache tag of the read below (the home page and the public API carry it). */
export const OFFICIAL_PROFILES_CACHE_TAG = "official-profiles";
const TIMEOUT_MS = 1_500;

export async function loadOfficialProfiles(): Promise<OfficialProfile[]> {
  const url = supabaseServerUrl();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return [];
  try {
    const res = await fetch(
      `${url.replace(/\/+$/, "")}/rest/v1/platform_settings?select=key,value&key=eq.${OFFICIAL_PROFILES_KEY}`,
      {
        headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        next: { revalidate: OFFICIAL_PROFILES_REVALIDATE_SECONDS, tags: [OFFICIAL_PROFILES_CACHE_TAG] },
      },
    );
    if (!res.ok) return [];
    return officialProfilesFromRows(await res.json());
  } catch {
    return [];
  }
}

/**
 * After the admin saves the setting: the next home page and API answer read it
 * again (immediate expiry). Never throws; without a request store the normal
 * five-minute window applies.
 */
export function revalidateOfficialProfiles(): void {
  try {
    revalidateTag(OFFICIAL_PROFILES_CACHE_TAG, { expire: 0 });
  } catch (err) {
    console.error("[official profiles] cache clear skipped:", err instanceof Error ? err.message : String(err));
  }
}
