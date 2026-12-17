import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { readSeatsAsStaff, SEATS_UNAVAILABLE_AR } from "@/lib/payments/librarySeatManage";

/**
 * /api/v1/admin/library-seats?user=<owner id> — staff read of the named
 * library seats of the entity a user owns (release 30, track B): seats,
 * holders, periods, the orders they came from. Read only (payments.read, the
 * library area as every library administration route).
 */
export async function GET(request: NextRequest) {
  try {
    const gate = await requireStaff("payments.read", { area: "library" });
    if (!gate.ok) return gate.response;
    const r = await readSeatsAsStaff(await createServiceClient(), request.nextUrl.searchParams.get("user"));
    return NextResponse.json(r.body, { status: r.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("[api/admin/library-seats] GET threw");
    return NextResponse.json({ error: SEATS_UNAVAILABLE_AR }, { status: 503 });
  }
}
