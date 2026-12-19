import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { readAnnualTopupDiscountMap } from "@/lib/payments/annualTopupDiscount";
import { readTopupBonusMap } from "@/lib/payments/topupBonus";
import type { TopupOffers } from "@/lib/payments/topupOffers";

/**
 * GET /api/v1/pricing/topup-offers → { bonus: {pack: pct}, annual: {plan: {pack: pct}} } — public.
 *
 * Owner v9 (16 Dec 2026, decision 12): the cards, the wallet and the top-up
 * dialog say a pack's bonus and the yearly subscriber's discount from the live
 * admin settings, never from a constant. Only the two percent maps leave the
 * server. A failed read answers no bonus and no percent; checkout reads both settings again
 * and freezes what it finds in the order. `no-store`: the answer changes the
 * moment the admin saves, so no proxy or browser may keep it.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  let offers: TopupOffers = { bonus: {}, annual: {} };
  try {
    const db = await createServiceClient();
    const [bonus, annual] = await Promise.all([readTopupBonusMap(db), readAnnualTopupDiscountMap(db)]);
    // a setting unreadable: the packs say nothing of it (checkout refuses the purchase rather than guess)
    offers = { bonus: bonus === "failed" ? {} : bonus, annual: annual === "failed" ? {} : annual };
  } catch {
    // nothing extra shown
  }
  return NextResponse.json(offers, { status: 200, headers: { "Cache-Control": "private, no-store" } });
}
