import { NextResponse } from "next/server";
import { type LibraryTrialCampaign } from "@/lib/campaigns/libraryTrialOffer";
import { readLibraryTrialCampaign } from "@/lib/campaigns/libraryTrialCampaignServer";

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

function answer(campaign: LibraryTrialCampaign | null, now: Date) {
  return NextResponse.json({ campaign, serverNow: now.toISOString() }, { status: 200, headers: HEADERS });
}

// l20 fixer (review F4): the read itself is readLibraryTrialCampaign (shared with /laws-offer)
export async function GET() {
  const now = new Date();
  return answer(await readLibraryTrialCampaign(now), now);
}
