import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { getPaymentGatewayStatus } from "@/lib/access-control";
import { authUnavailableResponse, frozenAccountResponse, isAuthUnavailable } from "@/lib/auth/apiAuth";
import { changeSeat, readManagedSeats, SEATS_UNAVAILABLE_AR, type SeatPriceCtx } from "@/lib/payments/librarySeatManage";

/**
 * /api/v1/library-seats — the «مقاعد المكتبة» screen (release 30, track B;
 * owner v9, 16 Dec 2026: decision 3, file 08). GET: the seats of the entity
 * the signed-in user manages, their holders and end dates, the members a seat
 * may go to, and which price more seats take (seatRate). POST {action, seatId, holderUserId?}: assign, replace or
 * withdraw a holder. The actor is always the session user; every rule is the
 * database's (20270119_60), tested in src/lib/payments/librarySeatManage.ts.
 */

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** A test-mode bundle sets the price only while the gateway is in test mode, as at checkout. */
async function seatPriceCtx(): Promise<SeatPriceCtx> {
  try {
    return { testMode: (await getPaymentGatewayStatus()).status === "test" };
  } catch {
    return { testMode: false };
  }
}

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (isAuthUnavailable(user, error)) return authUnavailableResponse();
    if (!user) return reply({ error: "سجّل الدخول أولاً" }, 401);
    const frozen = frozenAccountResponse(user);
    if (frozen) return frozen;
    const r = await readManagedSeats(await createServiceClient(), user.id, await seatPriceCtx());
    return reply(r.body, r.status);
  } catch {
    console.error("[api/library-seats] GET threw");
    return reply({ error: SEATS_UNAVAILABLE_AR }, 503);
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (isAuthUnavailable(user, error)) return authUnavailableResponse();
    if (!user) return reply({ error: "سجّل الدخول أولاً" }, 401);
    const frozen = frozenAccountResponse(user);
    if (frozen) return frozen;
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      raw = null;
    }
    const r = await changeSeat(await createServiceClient(), user.id, raw, await seatPriceCtx());
    return reply(r.body, r.status);
  } catch {
    console.error("[api/library-seats] POST threw");
    return reply({ error: SEATS_UNAVAILABLE_AR }, 503);
  }
}
