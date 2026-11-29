import { NextResponse } from "next/server";
import { loadOfficialProfiles } from "@/lib/publicSeo/officialProfilesServer";

/**
 * GET /api/v1/public/official-profiles — the platform's official accounts the
 * admin has switched on (owner ٢٥٨, batch seo3): `{ profiles: [{platform, url}] }`,
 * [] while none is on (/contact then shows no «تابعنا على» box). Entries that
 * are off never leave the server. Public data, the same for every visitor,
 * rebuilt every 5 minutes.
 */
export const dynamic = "force-static";
export const revalidate = 300;

export async function GET() {
  const profiles = await loadOfficialProfiles();
  return NextResponse.json(
    { profiles },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}
