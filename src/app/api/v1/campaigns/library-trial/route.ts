import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import {
  activeLibraryTrialView,
  LIBRARY_TRIAL_CAMPAIGN_COLUMNS,
  pickShownCampaign,
  type LibraryTrialCampaignRow,
} from "@/lib/library/libraryTrialCore";

/**
 * GET /api/v1/campaigns/library-trial — the running LAWYER30 free-month
 * campaign for the countdown (<CampaignCountdown />, spec v3.4 §2.6: the end
 * comes from the SERVER, Riyadh time, never the device clock) and the landing
 * page. (/api/v1/campaigns/active stays the founder campaign's, unchanged.)
 *
 *   { active: true, slug, couponCode, planRef, trialDays, endsAt, serverNow, checkoutHref }
 *   { active: false, serverNow }   no open campaign, the SQL not run, or a failed read
 *
 * Public (the code is advertised); nothing per viewer. `serverNow` lets the
 * browser correct its own clock. Never cached: the countdown and the «closed»
 * state must flip on the server's clock.
 */

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

export async function GET() {
  const now = new Date();
  try {
    const admin = await createServiceClient();
    const { data, error } = await admin
      .from("verified_library_trial_campaign")
      .select(LIBRARY_TRIAL_CAMPAIGN_COLUMNS)
      .eq("is_active", true)
      .order("starts_at", { ascending: false })
      .limit(10);
    if (error) {
      if (!["42P01", "PGRST205"].includes(error.code ?? "")) console.error("[campaigns/library-trial] read failed:", error.code);
      return NextResponse.json({ active: false, serverNow: now.toISOString() }, { headers: NO_STORE });
    }
    const row = pickShownCampaign((data ?? []) as LibraryTrialCampaignRow[], now);
    return NextResponse.json(activeLibraryTrialView(row, now), { headers: NO_STORE });
  } catch {
    return NextResponse.json({ active: false, serverNow: now.toISOString() }, { headers: NO_STORE });
  }
}
