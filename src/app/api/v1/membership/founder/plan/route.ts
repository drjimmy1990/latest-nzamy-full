import { NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { FOUNDER_PLAN_CAMPAIGN_IDS } from "@/lib/membership/founderCampaigns";
import { founderPlanStatusOf, NO_FOUNDER_PLAN_STATUS } from "@/lib/membership/founderPlanStatus";
import { founderDiscountBps } from "@/lib/payments/founderDiscount";

/**
 * GET /api/v1/membership/founder/plan — release 30 (owner v9, 16 Dec 2026):
 * the signed-in user's client / company founder status, for the badge beside
 * his name and the wallet's discount line:
 *
 *   { status: { campaignId, labelAr, labelEn, endsAt } | null, discountBps }
 *
 * Reads his own founder_seats rows with the USER client under RLS
 * (20261101_10 "founder seats: owner reads own"), filtered to the session's
 * own id. A database without the table answers no status; any other failed
 * read answers 503, so a founder is never told he is not one. Never cached.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store" };
const UNAVAILABLE = { error: "تعذّر تحميل صفة المؤسس الآن — حاول بعد قليل" };

export async function GET() {
  try {
    const supabase = await createClient();
    const auth = await requireApiUser(supabase, { error: "سجّل الدخول لعرض صفتك" });
    if (auth instanceof NextResponse) {
      auth.headers.set("Cache-Control", NO_STORE["Cache-Control"]);
      return auth;
    }
    const { data, error } = await supabase
      .from("founder_seats")
      .select("campaign_id, status, ends_at")
      .eq("user_id", auth.user.id)
      .in("campaign_id", [...FOUNDER_PLAN_CAMPAIGN_IDS])
      .eq("status", "active")
      .limit(5);
    if (error) {
      if (error.code === "42P01" || error.code === "PGRST205") return NextResponse.json(NO_FOUNDER_PLAN_STATUS, { headers: NO_STORE });
      console.error("[membership/founder/plan] seat read failed:", error.code, error.message);
      return NextResponse.json(UNAVAILABLE, { status: 503, headers: NO_STORE });
    }
    const status = founderPlanStatusOf(data, new Date());
    if (!status) return NextResponse.json(NO_FOUNDER_PLAN_STATUS, { headers: NO_STORE });
    // the rate is a platform setting: the same reader as checkout
    return NextResponse.json({ status, discountBps: await founderDiscountBps(await createServiceClient()) }, { headers: NO_STORE });
  } catch (err) {
    console.error("[membership/founder/plan] GET failed:", err instanceof Error ? err.message : err);
    return NextResponse.json(UNAVAILABLE, { status: 503, headers: NO_STORE });
  }
}
