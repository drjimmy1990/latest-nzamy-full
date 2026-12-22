import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { createNegotiation, listNegotiations, mayNegotiate, STORE_COPY } from "@/lib/ai/negotiationStore";

/**
 * /api/v1/ai/negotiations — the negotiations of «مفاوض العقود» (src/lib/ai/negotiationStore.ts), the session's
 * own only, and the super admin's alone until the owner opens them.
 *
 * GET   their list, without their texts.
 * POST  { sheet } — a new one; its id is the conversation its rounds run in. Nothing is charged here.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store" };
const SIGN_IN = { error: "سجّل الدخول لفتح مفاوضاتك" };

export async function GET() {
  try {
    const supabase = await createClient();
    const auth = await requireApiUser(supabase, SIGN_IN);
    if (auth instanceof NextResponse) return auth;
    const admin = await createServiceClient();
    if (!(await mayNegotiate(admin, auth.user.id))) return NextResponse.json({ error: STORE_COPY.notFound }, { status: 404, headers: NO_STORE });
    const reply = await listNegotiations(admin, auth.user.id);
    return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
  } catch (err) {
    console.error("[ai/negotiations] GET threw:", (err as { name?: string } | null)?.name ?? "error");
    return NextResponse.json({ error: STORE_COPY.loadFailed }, { status: 503, headers: NO_STORE });
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const auth = await requireApiUser(supabase, SIGN_IN);
    if (auth instanceof NextResponse) return auth;
    const admin = await createServiceClient();
    if (!(await mayNegotiate(admin, auth.user.id))) return NextResponse.json({ error: STORE_COPY.notFound }, { status: 404, headers: NO_STORE });
    const reply = await createNegotiation(admin, auth.user.id, await request.json().catch(() => null));
    return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
  } catch (err) {
    console.error("[ai/negotiations] POST threw:", (err as { name?: string } | null)?.name ?? "error");
    return NextResponse.json({ error: STORE_COPY.saveFailed }, { status: 503, headers: NO_STORE });
  }
}
