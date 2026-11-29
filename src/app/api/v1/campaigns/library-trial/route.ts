import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { LIBRARY_TRIAL_CAMPAIGN_SLUG, libraryTrialFromRow, type LibraryTrialCampaign } from "@/lib/campaigns/libraryTrialOffer";

/**
 * GET /api/v1/campaigns/library-trial → { campaign, serverNow } — public.
 *
 * Batch l20 (LAWYER30 spec v3.4 §2 item ٦, T-LIB30-06): the free library
 * month's dates for the live countdown (<CampaignCountdown />) on /laws-offer
 * and in the guest popup. The row is the campaign builder's
 * public.verified_library_trial_campaign (20261215_10, slug
 * library_30d_launch_v3); only the derived slug, coupon, trial days, dates
 * and state (pre | live | ended, on THIS server's clock) leave the route,
 * plus `serverNow` so the browser counts on the server's clock, not the
 * device's.
 *
 * A route of its own (not GET /api/v1/campaigns/active, the founder
 * campaign's): the two campaigns have separate switches and tables, and a
 * failing read of one must not hide the other.
 *
 * Never an error status: before 20261215_10 runs (42P01 / PGRST205), with no
 * row, or on any read error it answers `{ campaign: null }` with 200 — the
 * popup then stays closed and /laws-offer says the offer is not running; it
 * never counts down to a guessed date. The redeem function checks the same
 * dates again at activation, so this answer is only ever a display.
 * `force-dynamic` + a 10-second public cache (the founder route's rule): the
 * state is computed per request, never baked in at build time.
 */
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "public, max-age=10" };
const COLUMNS = "slug, coupon_code, trial_days, starts_at, ends_at, is_active";

let readFailureLogged = false;

function answer(campaign: LibraryTrialCampaign | null, now: Date) {
  return NextResponse.json({ campaign, serverNow: now.toISOString() }, { status: 200, headers: HEADERS });
}

export async function GET() {
  const now = new Date();
  try {
    const supabase = await createServiceClient();
    const { data, error } = await supabase
      .from("verified_library_trial_campaign")
      .select(COLUMNS)
      .eq("slug", LIBRARY_TRIAL_CAMPAIGN_SLUG)
      .maybeSingle();
    if (error) {
      if (error.code !== "42P01" && error.code !== "PGRST205" && !readFailureLogged) {
        readFailureLogged = true;
        console.error("[campaigns/library-trial GET] read failed:", error.code, error.message);
      }
      return answer(null, now);
    }
    return answer(libraryTrialFromRow(data, now.getTime()), now);
  } catch (err) {
    if (!readFailureLogged) {
      readFailureLogged = true;
      console.error("[campaigns/library-trial GET] unexpected error:", err);
    }
    return answer(null, now);
  }
}
