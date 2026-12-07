import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { LIBRARY_TRIAL_CAMPAIGN_SLUG, libraryTrialFromRow, type LibraryTrialCampaign } from "@/lib/campaigns/libraryTrialOffer";
import { readLawsOfferStage } from "@/lib/campaigns/lawsOfferServer";
import { libraryTrialRowForStage } from "@/lib/library/libraryTrialCore";

/**
 * The LAWYER30 campaign row as a visitor may see it (slug, coupon, trial
 * days, dates, pre | live | ended on THIS server's clock) — the one reader
 * of public.verified_library_trial_campaign for display (batch l20). Used by
 * GET /api/v1/campaigns/library-trial (the countdown) and, since the l20
 * fixer (review F4), by /laws-offer itself, so the landing page never
 * presents a live offer while the campaign is not open.
 *
 * Never throws: before 20261215_10 runs (42P01 / PGRST205), with no row, or
 * on any read error → null («not running»), logged once per process. The
 * redeem function checks the same dates again at activation, so this answer
 * is only ever a display.
 *
 * l28 fix round 1 (review I3): in paid150 / paid300 the row reads as ended
 * whatever it says (libraryTrialRowForStage) — the stage is the single source
 * of truth, as in the redeem function. An unreadable stage is legacy (the row
 * as it is: the redeem function still refuses in a paid stage).
 */
const COLUMNS = "slug, coupon_code, trial_days, starts_at, ends_at, is_active";

let readFailureLogged = false;

export async function readLibraryTrialCampaign(now: Date): Promise<LibraryTrialCampaign | null> {
  try {
    const supabase = await createServiceClient();
    const [{ data, error }, info] = await Promise.all([
      supabase.from("verified_library_trial_campaign").select(COLUMNS).eq("slug", LIBRARY_TRIAL_CAMPAIGN_SLUG).maybeSingle(),
      readLawsOfferStage(now, supabase),
    ]);
    if (error) {
      if (error.code !== "42P01" && error.code !== "PGRST205" && !readFailureLogged) {
        readFailureLogged = true;
        console.error("[library-trial campaign] read failed:", error.code, error.message);
      }
      return null;
    }
    return libraryTrialFromRow(libraryTrialRowForStage(data, info.stage), now.getTime());
  } catch (err) {
    if (!readFailureLogged) {
      readFailureLogged = true;
      console.error("[library-trial campaign] unexpected error:", err instanceof Error ? err.message : "unknown");
    }
    return null;
  }
}
