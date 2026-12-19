import { NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { readMyTopupOffers } from "@/lib/payments/myTopupOffers";

/**
 * GET /api/v1/pricing/topup-offers/mine → { mine: {pack: {kind, pct, bonus}} }
 *
 * Release 32 (owner v10, 19 Dec 2026): the signed-in account's own discount on
 * the point packs, for the one line under each pack. Read for the session's
 * own id; nothing is taken from the request. A failed read answers 503 and the
 * cards show the general line. Display only: checkout decides again.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store" };
const UNAVAILABLE = { error: "تعذّر التحقق من خصمك على حزم الشحن الآن، حاول بعد قليل" };

export async function GET() {
  try {
    const auth = await requireApiUser(await createClient(), { error: "سجّل الدخول لعرض خصمك على حزم الشحن" });
    if (auth instanceof NextResponse) {
      auth.headers.set("Cache-Control", NO_STORE["Cache-Control"]);
      return auth;
    }
    const mine = await readMyTopupOffers(await createServiceClient(), auth.user.id, new Date());
    if (mine === "failed") return NextResponse.json(UNAVAILABLE, { status: 503, headers: NO_STORE });
    return NextResponse.json({ mine }, { headers: NO_STORE });
  } catch (err) {
    console.error("[pricing/topup-offers/mine] GET failed:", err instanceof Error ? err.message : err);
    return NextResponse.json(UNAVAILABLE, { status: 503, headers: NO_STORE });
  }
}
