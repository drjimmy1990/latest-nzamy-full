import { NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { CLAIM_FAILED_AR, claimReply } from "@/lib/offers/targetedOffers";
import { giftExpiry, readGiftValidDays } from "@/lib/points/pointsSettings";

/**
 * POST /api/v1/offers/[id]/claim — the signed-in account takes what the
 * management gave it (owner v9 OWN16-04, 16 Dec 2026).
 *
 * The request carries nothing but the offer's id: the account is the
 * session's, and the days or points are the ones stored with the offer.
 * offer_target_claim (20270119_30) locks the account's row, checks the window
 * and gives through the platform's own grant function with an audit row, so
 * two clicks, or two devices, give once. Points last the platform's gift
 * period, as every point the admin gives.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const supabase = await createClient();
    const auth = await requireApiUser(supabase, { error: "سجّل الدخول لاستلام المنحة" });
    if (auth instanceof NextResponse) return auth;
    if (!UUID.test(id)) {
      const unknown = claimReply({ status: "not_target" });
      return NextResponse.json(unknown.body, { status: unknown.status, headers: NO_STORE });
    }

    const db = await createServiceClient();
    const { data, error } = await db.rpc("offer_target_claim", {
      p_offer: id.toLowerCase(),
      p_user: auth.user.id,
      p_points_expires: giftExpiry(new Date(), await readGiftValidDays(db)).toISOString(),
    });
    if (error) console.error("[offers claim POST] offer_target_claim failed:", error.code, error.message);
    const reply = claimReply(error ? null : data);
    return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
  } catch (err) {
    console.error("[offers claim POST] failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: CLAIM_FAILED_AR }, { status: 503, headers: NO_STORE });
  }
}
