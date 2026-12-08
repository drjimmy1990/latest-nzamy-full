import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { LIBRARY_TRIAL_CAMPAIGN_SLUG } from "@/lib/campaigns/libraryTrialOffer";
import { readLibraryTrialCampaign } from "@/lib/campaigns/libraryTrialCampaignServer";
import { readLawsOfferStage } from "@/lib/campaigns/lawsOfferServer";
import { lawyer30PhaseView, lawyer30Stats, type Lawyer30ClaimRow, type Lawyer30RedemptionRow } from "@/lib/campaigns/lawyer30Admin";
import { readTestAccountIds } from "@/lib/testAccounts/testAccountIds";

/**
 * GET /api/v1/admin/campaigns/lawyer30 → the LAWYER30 card on
 * /dashboard/admin/offers (owner package 2026-12-07 §١ item 7): how many
 * activated, how many passes are running, and where the code and the welcome
 * offer stand. Read-only, counts only; the code itself stays the campaign's
 * (public.verified_library_trial_campaign) and no coupon is created here.
 * Staff with read, the offers page's gate. The counting is lawyer30Admin.ts.
 *
 * Not under /admin/library…: a first segment starting with «library» is the
 * library area's (routeAccess.ts), and this card belongs to the offers page.
 */
const MAX_ROWS = 5000;
const GRANT_CHUNK = 200;
const UNAVAILABLE = "بيانات حملة LAWYER30 غير متاحة مؤقتاً";
const MISSING_TABLE = new Set(["42P01", "PGRST205"]);

export async function GET() {
  const gate = await requireStaff("read");
  if (!gate.ok) return gate.response;
  try {
    const now = new Date();
    const admin = await createServiceClient();
    const [campaign, stage, row] = await Promise.all([
      readLibraryTrialCampaign(now),
      readLawsOfferStage(now, admin),
      admin.from("verified_library_trial_campaign").select("id").eq("slug", LIBRARY_TRIAL_CAMPAIGN_SLUG).maybeSingle(),
    ]);
    const phase = lawyer30PhaseView(campaign, stage);
    if (row.error && !MISSING_TABLE.has(row.error.code ?? "")) return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
    const campaignId = (row.data as { id?: string } | null)?.id ?? null;

    let redemptions: Lawyer30RedemptionRow[] = [];
    let claims: Lawyer30ClaimRow[] = [];
    const revoked = new Set<string>();
    if (campaignId) {
      const [r, c] = await Promise.all([
        admin
          .from("library_trial_coupon_redemptions")
          .select("user_id, grant_id, granted_ends_at, redeemed_at, followups_stopped_at, fallback_points")
          .eq("campaign_id", campaignId)
          .order("redeemed_at", { ascending: false })
          .limit(MAX_ROWS),
        admin.from("laws_offer_claims").select("user_id, stage").limit(MAX_ROWS),
      ]);
      if (r.error || c.error) return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
      redemptions = (r.data ?? []) as Lawyer30RedemptionRow[];
      claims = (c.data ?? []) as Lawyer30ClaimRow[];
      const grantIds = [...new Set(redemptions.map((x) => x.grant_id).filter((g): g is string => typeof g === "string"))];
      for (let i = 0; i < grantIds.length; i += GRANT_CHUNK) {
        const g = await admin
          .from("library_access_grants")
          .select("id")
          .in("id", grantIds.slice(i, i + GRANT_CHUNK))
          .not("revoked_at", "is", null);
        if (g.error) return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
        for (const x of (g.data ?? []) as { id: string }[]) revoked.add(x.id);
      }
    }
    const tests = await readTestAccountIds(admin);
    const stats = lawyer30Stats({ redemptions, revokedGrantIds: revoked, claims, testIds: tests.ids, now });
    return NextResponse.json(
      {
        configured: campaignId !== null,
        couponCode: campaign?.couponCode ?? null,
        trialDays: campaign?.trialDays ?? null,
        phase,
        stats,
        testFilterComplete: tests.complete,
        truncated: redemptions.length >= MAX_ROWS || claims.length >= MAX_ROWS,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
}
