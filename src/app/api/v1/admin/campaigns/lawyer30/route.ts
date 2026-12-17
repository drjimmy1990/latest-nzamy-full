import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { staffCan } from "@/lib/auth/staffRoles";
import { createServiceClient } from "@/lib/supabase/server";
import { selectAllPages } from "@/lib/supabase/selectAllPages";
import { LIBRARY_TRIAL_CAMPAIGN_SLUG } from "@/lib/campaigns/libraryTrialOffer";
import { readLibraryTrialCampaign } from "@/lib/campaigns/libraryTrialCampaignServer";
import { LAWS_OFFER_STAGE_SETTING_KEYS, lawsOfferStageFromSetting, lawsOfferStageSettingsFromRows } from "@/lib/campaigns/lawsOfferStage";
import {
  lawyer30PhaseView,
  lawyer30Stats,
  type Lawyer30ClaimRow,
  type Lawyer30Grant,
  type Lawyer30RedemptionRow,
} from "@/lib/campaigns/lawyer30Admin";
import { readTestAccountIds } from "@/lib/testAccounts/testAccountIds";

/**
 * GET /api/v1/admin/campaigns/lawyer30 → the LAWYER30 card on
 * /dashboard/admin/offers (owner package 2026-12-07 §١ item 7): how many
 * activated, how many passes are running, and where the code and the welcome
 * offer stand. Read-only, counts only; the code itself stays the campaign's
 * (public.verified_library_trial_campaign) and no coupon is created here.
 * Staff with read, the offers page's gate. The counting is lawyer30Admin.ts.
 *
 * Every read that fails is a 503, never a smaller number or a stage the code
 * cannot know (review I4: the stage-1 start is read here, not through
 * readLawsOfferStage, which turns a failed read into «legacy»; l30: with the
 * paid150 and paid300 starts, in one read). Redemptions
 * and claims are read in pages past PostgREST's 1,000-row cap (review I2).
 *
 * Not under /admin/library…: a first segment starting with «library» is the
 * library area's (routeAccess.ts), and this card belongs to the offers page.
 */
const PAGE = { pageSize: 1000, maxRows: 50_000 };
const GRANT_CHUNK = 200;
const UNAVAILABLE = "بيانات حملة LAWYER30 غير متاحة مؤقتاً";
const MISSING_TABLE = new Set(["42P01", "PGRST205"]);

export async function GET() {
  const gate = await requireStaff("read");
  if (!gate.ok) return gate.response;
  try {
    const now = new Date();
    const admin = await createServiceClient();
    const [campaign, setting, row] = await Promise.all([
      readLibraryTrialCampaign(now),
      admin.from("platform_settings").select("key, value").in("key", [...LAWS_OFFER_STAGE_SETTING_KEYS]),
      admin.from("verified_library_trial_campaign").select("id").eq("slug", LIBRARY_TRIAL_CAMPAIGN_SLUG).maybeSingle(),
    ]);
    if (setting.error) return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
    if (row.error && !MISSING_TABLE.has(row.error.code ?? "")) return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
    const stage = lawsOfferStageFromSetting(lawsOfferStageSettingsFromRows(setting.data), now);
    const phase = lawyer30PhaseView(campaign, stage);
    const campaignId = (row.data as { id?: string } | null)?.id ?? null;

    let redemptions: Lawyer30RedemptionRow[] = [];
    let claims: Lawyer30ClaimRow[] = [];
    const grants = new Map<string, Lawyer30Grant>();
    if (campaignId) {
      const [r, c] = await Promise.all([
        selectAllPages<Lawyer30RedemptionRow>(
          (from, to) =>
            admin
              .from("library_trial_coupon_redemptions")
              .select("user_id, grant_id, granted_ends_at, redeemed_at, fallback_points")
              .eq("campaign_id", campaignId)
              .order("id", { ascending: true })
              .range(from, to),
          PAGE,
        ),
        selectAllPages<Lawyer30ClaimRow>(
          (from, to) => admin.from("laws_offer_claims").select("user_id, stage").order("user_id", { ascending: true }).range(from, to),
          PAGE,
        ),
      ]);
      if (r.error || c.error) return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
      redemptions = r.data;
      claims = c.data;
      const grantIds = [...new Set(redemptions.map((x) => x.grant_id).filter((g): g is string => typeof g === "string"))];
      for (let i = 0; i < grantIds.length; i += GRANT_CHUNK) {
        const g = await admin
          .from("library_access_grants")
          .select("id, ends_at, revoked_at")
          .in("id", grantIds.slice(i, i + GRANT_CHUNK));
        if (g.error) return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
        for (const x of (g.data ?? []) as { id: string; ends_at: string | null; revoked_at: string | null }[]) {
          grants.set(x.id, { endsAt: x.ends_at, revoked: x.revoked_at !== null });
        }
      }
    }
    const tests = await readTestAccountIds(admin);
    const stats = lawyer30Stats({ redemptions, grants, claims, testIds: tests.ids, now });
    return NextResponse.json(
      {
        configured: campaignId !== null,
        couponCode: campaign?.couponCode ?? null,
        trialDays: campaign?.trialDays ?? null,
        phase,
        stats,
        testFilterComplete: tests.complete,
        // the card shows a link only to a page the viewer's role may open
        links: {
          memoUsage: staffCan(gate.access, "orders.manage"),
          libraryPasses: staffCan(gate.access, "entitlements.grant") && staffCan(gate.access, "library.admin"),
        },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
}
