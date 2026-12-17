import { NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { isAuthUnavailable, authUnavailableResponse } from "@/lib/auth/apiAuth";
import {
  activeLibraryTrialView,
  LIBRARY_TRIAL_ARTICLE18_AR,
  LIBRARY_TRIAL_CAMPAIGN_COLUMNS,
  LIBRARY_TRIAL_VERIFY_HREF,
  libraryTrialCampaignOpen,
  libraryTrialPricingHref,
  libraryTrialRowForStage,
  libraryTrialState,
  pickShownCampaign,
  type LibraryTrialCampaignRow,
} from "@/lib/library/libraryTrialCore";
import { readLawsOfferGate, readLawsOfferStage } from "@/lib/campaigns/lawsOfferServer";
import { lawsOfferGateWire } from "@/lib/campaigns/lawsOfferStageCopy";

/**
 * GET /api/v1/library/trial — where the viewer stands with the LAWYER30 free
 * month (the five states of /laws-offer, spec v3.4 §3):
 *
 *   { state, campaign, trialEndsAt?, pricingHref?, verifyHref?, messageAr?, founderSeat? }
 *   founderSeat: true when the viewer holds a founder seat (reserved /
 *   pending_verification / active) — he gets no LAWYER30 free memo credit
 *   (20261220_20), so /laws-offer shows him the founder line instead (l21 fixer);
 *   false when the seat read found none (l24); absent when that read failed.
 *   lawsOffer (l28, Track O): the paid welcome month's gate for this viewer —
 *   laws_offer_paid_check's own answer, the one checkout asks (Article 18,
 *   licence, claimed before, running library) — so /laws-offer's paid card
 *   never offers what checkout refuses; absent when that read failed, and
 *   read only when asked (?lawsOffer=1 — the paid card; the other callers pay
 *   no extra RPC).
 *   state: closed | guest | ineligible | verify | eligible | trial_active
 *          | redeemed | library_active   (libraryTrialCore.libraryTrialState)
 *
 * A display read only: the redemption itself is the checkout's step 2t
 * (redeem_verified_lawyer_trial_coupon decides). Reads with the service role,
 * filtered to the session's own id. Per viewer, never cached. A failed read →
 * 503; the SQL not run → state closed.
 */

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "private, no-store" };
const MISSING = new Set(["42P01", "PGRST205"]);

export async function GET(request: Request) {
  const now = new Date();
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (isAuthUnavailable(user, authError)) {
      const res = authUnavailableResponse();
      res.headers.set("Cache-Control", NO_STORE["Cache-Control"]);
      return res;
    }
    const admin = await createServiceClient();
    const wantsGate = new URL(request.url).searchParams.get("lawsOffer") === "1";
    const [camp, info] = await Promise.all([
      admin
        .from("verified_library_trial_campaign")
        .select(LIBRARY_TRIAL_CAMPAIGN_COLUMNS)
        .eq("is_active", true)
        .order("starts_at", { ascending: false })
        .limit(10),
      readLawsOfferStage(now, admin),
    ]);
    if (camp.error) {
      if (MISSING.has(camp.error.code ?? "")) {
        return NextResponse.json({ state: "closed", campaign: activeLibraryTrialView(null, now) }, { headers: NO_STORE });
      }
      return NextResponse.json({ error: "تعذّر قراءة حالة العرض الآن" }, { status: 503, headers: NO_STORE });
    }
    // l28 fix round 1 (review I3): in paid150 / paid300 the LAWYER30 rows read as closed whatever they say
    const rows = ((camp.data ?? []) as LibraryTrialCampaignRow[]).map((r) => libraryTrialRowForStage(r, info.stage));
    const campaign = pickShownCampaign(rows, now);
    const view = activeLibraryTrialView(campaign, now);
    const open = libraryTrialCampaignOpen(campaign, now);

    if (!user) {
      const state = libraryTrialState(open, { signedIn: false, userType: null, practiceKind: null, verificationStatus: null, redemptionEndsAt: null, libraryActive: false }, now);
      return NextResponse.json({ state, campaign: view }, { headers: NO_STORE });
    }

    const [profile, lawyer, redemption, grants, seat, gate] = await Promise.all([
      admin.from("profiles").select("user_type").eq("id", user.id).maybeSingle(),
      admin.from("lawyer_profiles").select("practice_kind, verification_status").eq("user_id", user.id).maybeSingle(),
      campaign
        ? admin.from("library_trial_coupon_redemptions").select("granted_ends_at").eq("user_id", user.id).eq("campaign_id", campaign.id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      admin.from("library_access_grants").select("id").eq("user_id", user.id).gt("ends_at", now.toISOString()).is("revoked_at", null).limit(1),
      admin.from("founder_seats").select("id").eq("user_id", user.id).eq("campaign_id", "founder-2026").in("status", ["reserved", "pending_verification", "active"]).limit(1),
      wantsGate ? readLawsOfferGate(admin, user.id).catch(() => null) : Promise.resolve(null),
    ]);
    if (profile.error || lawyer.error || redemption.error || grants.error) {
      return NextResponse.json({ error: "تعذّر قراءة حالة العرض الآن" }, { status: 503, headers: NO_STORE });
    }
    const userType = (profile.data as { user_type?: string | null } | null)?.user_type ?? null;
    const lp = lawyer.data as { practice_kind?: string | null; verification_status?: string | null } | null;
    const endsAt = (redemption.data as { granted_ends_at?: string | null } | null)?.granted_ends_at ?? null;
    const state = libraryTrialState(open, {
      signedIn: true,
      userType,
      practiceKind: lp?.practice_kind ?? null,
      verificationStatus: lp?.verification_status ?? null,
      redemptionEndsAt: endsAt,
      libraryActive: Array.isArray(grants.data) && grants.data.length > 0,
    }, now);
    return NextResponse.json(
      {
        state,
        campaign: view,
        ...(endsAt ? { trialEndsAt: endsAt } : {}),
        ...(state === "ineligible" ? { messageAr: LIBRARY_TRIAL_ARTICLE18_AR, pricingHref: libraryTrialPricingHref(userType) } : {}),
        ...(state === "verify" ? { verifyHref: LIBRARY_TRIAL_VERIFY_HREF } : {}),
        // a failed seat read says nothing (the page then shows the general line); l24: a read that found no
        // seat says false explicitly, so the /laws link names the free memo only after a real read
        ...(!seat.error && Array.isArray(seat.data) ? { founderSeat: seat.data.length > 0 } : {}),
        ...(gate ? { lawsOffer: lawsOfferGateWire(gate) } : {}),
      },
      { headers: NO_STORE },
    );
  } catch {
    return NextResponse.json({ error: "تعذّر قراءة حالة العرض الآن" }, { status: 503, headers: NO_STORE });
  }
}
