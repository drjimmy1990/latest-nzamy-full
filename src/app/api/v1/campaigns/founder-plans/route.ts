import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { founderPlanSeatsFromRpc } from "@/lib/membership/founderCampaigns";
import { readFounderPlanSeats } from "@/lib/membership/founderPlanSale";
import { founderPlanOffersToApi } from "@/lib/pricing/founderPlanCards";

/**
 * GET /api/v1/campaigns/founder-plans → { plans: { "client-founder-2026":
 * {state, seatsLeft, capacity, endsOn}, "business-founder-2026": … } | null }
 * — public (release 30; owner v9, 16 Dec 2026, file 10 §4).
 *
 * The sale state and the seats on the database's clock (founder_plan_seats,
 * service role only); no other count leaves this route. Before the campaigns
 * are set up every plan answers «closed»; a failed read answers `plans: null`
 * with 200, and the screens say the state could not be checked — never that
 * the sale ended. Checkout reserves the seat and decides again.
 */
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "public, max-age=10" };

export async function GET() {
  try {
    const read = await readFounderPlanSeats(await createServiceClient());
    const seats = read.ok ? read.seats : read.missing ? founderPlanSeatsFromRpc(null) : null;
    return NextResponse.json(founderPlanOffersToApi(seats), { headers: HEADERS });
  } catch (err) {
    console.error("[campaigns/founder-plans GET]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json(founderPlanOffersToApi(null), { headers: HEADERS });
  }
}
