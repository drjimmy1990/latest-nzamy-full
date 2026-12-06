import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { getMoyasarConfig } from "@/lib/access-control";
import { publicVatAnswer, readVatRegistered } from "@/lib/payments/vatStatus";
import { vatPercentFor } from "@/lib/payments/catalog";
import { buildLawsOfferStageReply } from "@/lib/campaigns/lawsOfferCheckout";
import { readLawsOfferSetting } from "@/lib/campaigns/lawsOfferServer";

/**
 * GET /api/v1/campaigns/laws-offer-stage → { stage, endsAt, net, vatPercent,
 * total, serverNow } — public.
 *
 * Batch l28 Track O: the /laws-offer welcome offer's stage on THIS server's
 * clock (legacy | free | paid150 | paid300 — src/lib/campaigns/lawsOfferStage.ts),
 * when it ends (free / paid150), and in a paid stage the price checkout
 * charges now (halalas; VAT 15 % once the VAT number is saved — always in
 * live mode — else 0; an unreadable VAT state shows 15, never a lower price
 * than checkout may charge). `serverNow` lets the browser count down on the
 * server's clock. Every surface that shows the offer's price, end or
 * countdown on a cached page (the guest popup on `/` and `/laws`, the
 * counter) reads it here on the client.
 *
 * Never an error status: a failed read answers `legacy` (what the page says
 * today). Checkout never relies on it: it asks laws_offer_paid_check again.
 * `force-dynamic` + `no-store`: the stage changes on a boundary and the
 * moment the admin sets the start, so no proxy or browser may keep it.
 */
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "private, no-store" };

export async function GET() {
  const now = new Date();
  let read: boolean | null = null;
  let admin: Awaited<ReturnType<typeof createServiceClient>> | undefined;
  try {
    admin = await createServiceClient();
    read = await readVatRegistered(admin);
  } catch {
    read = null;
  }
  let mode: "test" | "live" | null = null;
  if (read !== true) {
    try {
      const cfg = await getMoyasarConfig();
      mode = cfg.enabled ? cfg.mode : null;
    } catch {
      mode = null;
    }
  }
  const vat = publicVatAnswer(read, mode);
  const setting = await readLawsOfferSetting(admin);
  // null (unknown) → 15: the page never shows less than checkout may charge
  const body = buildLawsOfferStageReply(setting, now, vatPercentFor(vat !== false));
  return NextResponse.json(body, { status: 200, headers: HEADERS });
}
