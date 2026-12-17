import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  LIBRARY_TRIAL_CAMPAIGN_COLUMNS,
  type LibraryTrialCampaignRow,
} from "@/lib/library/libraryTrialCore";
import { readLawsOfferGate, readLawsOfferSetting, readLawsOfferVatPercent } from "@/lib/campaigns/lawsOfferServer";
import { lawsOfferStageFromSetting } from "@/lib/campaigns/lawsOfferStage";
import { FOUNDER_OFFER_SLUG, OFFER_COLUMNS, type OfferRow } from "@/lib/offers/offerRules";
import { isMissingTable, readFounderCampaignState, readViewer } from "@/lib/offers/offersServer";
import { readFounderCounter } from "@/lib/marketing/libraryCounterServer";
import { welcomeOfferFactsFromRows, type LadderFacts, type WelcomeOfferFacts } from "@/lib/campaigns/campaignLadder";

/**
 * campaignLadderServer.ts — the server reads behind GET
 * /api/v1/campaigns/ladder (owner package v3, N-07). Every read is the
 * service client's, filtered to the session's own id, on the ONE clock the
 * route passes in; nothing is written. Any failed read answers null (the
 * route says 503 and the card shows nothing) — never a guessed state.
 *
 *   step 1 (welcome library offer): the stage settings (readLawsOfferSetting —
 *     undefined means the read FAILED; only absent keys mean legacy), the
 *     gate (readLawsOfferGate: laws_offer_paid_check, STABLE, photo-adjusted),
 *     the LAWYER30 rows (as GET /api/v1/library/trial), the claim facts
 *     (readWelcomeOfferFacts), a founder seat of any live status (the free
 *     memo wording), the VAT (paid stages and the free stage's price line);
 *   step 2 (founder-2026): its offers row, readViewer and
 *     readFounderCampaignState (offersServer — the offers system's own
 *     reads), the founder counter (display only).
 *
 * A new campaign adds its reads here, next to these, and its adapter and
 * registry line in campaignLadder.ts.
 */

/**
 * The welcome offer's claim facts — his laws_offer_claims row, his LAWYER30
 * redemptions, his library grants not ended and not revoked — or null on a
 * failed read. Shared with /checkout's free-month note.
 */
export async function readWelcomeOfferFacts(admin: SupabaseClient, userId: string, now: Date): Promise<WelcomeOfferFacts | null> {
  try {
    const [claim, redemptions, grants] = await Promise.all([
      admin.from("laws_offer_claims").select("redemption_id, order_id").eq("user_id", userId).maybeSingle(),
      admin.from("library_trial_coupon_redemptions").select("grant_id, granted_ends_at").eq("user_id", userId).limit(20),
      admin
        .from("library_access_grants")
        .select("id, order_id, ends_at")
        .eq("user_id", userId)
        .gt("ends_at", now.toISOString())
        .is("revoked_at", null)
        .limit(50),
    ]);
    if (claim.error || redemptions.error || grants.error) {
      console.error("[campaigns/ladder] claim facts:", claim.error?.code ?? redemptions.error?.code ?? grants.error?.code);
      return null;
    }
    return welcomeOfferFactsFromRows(
      {
        claim: (claim.data as { redemption_id: string | null; order_id: string | null } | null) ?? null,
        redemptions: (redemptions.data ?? []) as Array<{ grant_id: string | null; granted_ends_at: string | null }>,
        grants: (grants.data ?? []) as Array<{ id: string; order_id: string | null; ends_at: string }>,
      },
      now.getTime(),
    );
  } catch {
    return null;
  }
}

/**
 * The viewer's ladder facts on `now`: `{ applies: false }` for an account
 * that is not a lawyer (the ladder is the lawyer's), the facts for a lawyer
 * (a consultant included — the steps decide he is not eligible), or null on
 * any failed read.
 */
export async function readLadderFacts(admin: SupabaseClient, userId: string, now: Date): Promise<LadderFacts | { applies: false } | null> {
  try {
    const profile = await admin.from("profiles").select("user_type").eq("id", userId).maybeSingle();
    if (profile.error) return null;
    const userType = (profile.data as { user_type?: string | null } | null)?.user_type ?? null;
    if (userType !== "lawyer") return { applies: false };

    const [setting, gate, rows, welcome, seats, offerRead] = await Promise.all([
      readLawsOfferSetting(admin),
      readLawsOfferGate(admin, userId).catch(() => null),
      admin
        .from("verified_library_trial_campaign")
        .select(LIBRARY_TRIAL_CAMPAIGN_COLUMNS)
        .eq("is_active", true)
        .order("starts_at", { ascending: false })
        .limit(10),
      readWelcomeOfferFacts(admin, userId, now),
      admin.from("founder_seats").select("id").eq("user_id", userId).eq("campaign_id", "founder-2026").in("status", ["reserved", "pending_verification", "active"]).limit(1),
      admin.from("offers").select(OFFER_COLUMNS).eq("slug", FOUNDER_OFFER_SLUG).maybeSingle(),
    ]);
    // review: readLawsOfferSetting answers undefined only when the read FAILED — not `legacy` on a guess
    if (setting === undefined || !gate || !welcome) return null;
    if (rows.error && !isMissingTable(rows.error.code)) return null;
    if (seats.error && !isMissingTable(seats.error.code)) return null;
    if (offerRead.error && !isMissingTable(offerRead.error.code)) return null;

    const stage = lawsOfferStageFromSetting(setting, now);
    const offer = offerRead.error ? null : ((offerRead.data ?? null) as OfferRow | null);
    const linked = Boolean(offer?.campaign_id);
    const [viewer, campaign, counter, vatPercent] = await Promise.all([
      readViewer(admin, userId, offer?.plan_ref ? [offer.plan_ref] : [], linked),
      linked ? readFounderCampaignState(admin, now, true) : Promise.resolve(null),
      linked ? readFounderCounter().catch(() => null) : Promise.resolve(null),
      stage.stage === "legacy" ? Promise.resolve(15) : readLawsOfferVatPercent(admin),
    ]);

    return {
      nowMs: now.getTime(),
      welcome: {
        ...welcome,
        gate,
        stage,
        campaignRows: rows.error ? [] : ((rows.data ?? []) as LibraryTrialCampaignRow[]),
        founderSeat: !seats.error && Array.isArray(seats.data) && seats.data.length > 0,
        vatPercent,
      },
      founder: { offer, viewer, campaign, counter },
    };
  } catch (err) {
    // readViewer throws OffersReadError on a failed read
    console.error("[campaigns/ladder] read failed:", err instanceof Error ? err.message : "unknown");
    return null;
  }
}
