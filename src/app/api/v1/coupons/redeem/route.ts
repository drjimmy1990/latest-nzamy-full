import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { frozenAccountResponse, isAuthUnavailable, authUnavailableResponse } from "@/lib/auth/apiAuth";
import { getMoyasarConfig, TIER_RANK } from "@/lib/access-control";
import { readGiftValidDays } from "@/lib/points/pointsSettings";
import { REDEEM_UNAVAILABLE_AR, redeemCouponWith } from "@/lib/payments/couponRedeemCore";
import { readLicenceFacts } from "@/lib/payments/licenceGate";
import { readLibraryAccountAccess } from "@/lib/library/accountAccessServer";
import { recordNotification } from "@/lib/notify";
import { createMoyasarClient, type MoyasarClient } from "@/lib/payments/moyasarClient";
import { parseCheckoutBody } from "@/lib/payments/checkoutRules";

/**
 * POST /api/v1/coupons/redeem — «تفعيل كود» (batch l16, A-08 / A-59 / E-12;
 * owner 25 Nov §7.7.3 and س٢١٣). Body `{ code }`; signed-in only (401); a
 * frozen account (a pending deletion) is refused like every other write.
 * A free-plan or points code is redeemed once (20261206_30) and recorded as
 * full price → 100 % discount → net 0 with a free-activation receipt; a
 * discount code is only recognised (it applies at checkout, or rides on the
 * activation request while online payment is off). The steps and every
 * answer: src/lib/payments/couponRedeemCore.ts (tested there). Works whether
 * or not online payment is on: nothing is charged.
 */

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (isAuthUnavailable(user, authError)) return authUnavailableResponse();
  if (!user) return reply({ error: "سجّل الدخول لتفعيل الكود" }, 401);
  const frozen = frozenAccountResponse(user);
  if (frozen) return frozen;

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    raw = null;
  }
  const body = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const code = body.code;
  // L-30 (owner package 12-10): the activation button at /checkout sends the
  // page's item and billing, so a code for another product is named, not
  // activated; the billing gift box sends the code alone.
  const place = parseCheckoutBody({ itemId: body.itemId, billing: body.billing });

  let admin: Awaited<ReturnType<typeof createServiceClient>>;
  try {
    admin = await createServiceClient();
  } catch {
    return reply({ error: REDEEM_UNAVAILABLE_AR }, 503);
  }

  // l18 review: the gateway's mode — a test account's code is activated only in test mode.
  // Review I2: and its client — an activation cancels the intents of his earlier open orders.
  let gatewayMode: "test" | "live" | null = null;
  let client: MoyasarClient | null = null;
  try {
    const cfg = await getMoyasarConfig();
    gatewayMode = cfg.enabled ? cfg.mode : null;
    if (cfg.enabled) {
      try {
        client = createMoyasarClient(cfg);
      } catch {
        client = null;
      }
    }
  } catch {
    gatewayMode = null;
  }

  try {
    const result = await redeemCouponWith(
      {
        admin,
        ranks: TIER_RANK,
        giftValidDays: () => readGiftValidDays(admin),
        // l18: checkout's gates — the library lock for the account type, and the licence (٢٣٩: a free code needs it verified)
        libraryAccountAllowed: async (userId) => (await readLibraryAccountAccess(userId)).allowed,
        licenceFacts: (userId, userType) => readLicenceFacts(admin, userId, userType),
        gatewayMode,
        // l20 (L20-09): «إشعار فوري» when a code grants points, library days or a plan
        notify: (n) => recordNotification(n),
        client,
      },
      { userId: user.id, code, ...(place.ok ? { context: { itemId: place.itemId, billing: place.billing } } : {}) },
    );
    return reply(result.body, result.status);
  } catch (err) {
    console.error("[coupons/redeem] threw:", err instanceof Error ? err.message : "unknown");
    return reply({ error: REDEEM_UNAVAILABLE_AR }, 503);
  }
}
