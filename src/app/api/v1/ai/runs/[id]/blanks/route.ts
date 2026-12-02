import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { blankFillGetWith, blankFillPutWith, BLANK_FILL_COPY } from "@/lib/ai/blankFillCore";

/**
 * /api/v1/ai/runs/<id>/blanks — «تعبئة الفراغات» of one Sayegh v2 memo (owner
 * س١٤, batch l23). The run's owner only: the session's own id filters the run
 * (src/lib/ai/blankFillCore.ts), so anyone else's run is 404.
 *
 * GET  the blanks with their sentences, the saved values, the filled copy.
 * PUT  { values: (string | null)[] } — saved in ai_run_blank_fills (20261223_50);
 *      the original memo is kept; an export is allowed once no blank is left.
 *
 * /api/v1/ai/* gets no 401 from the proxy: the sign-in (and the frozen-account
 * refusal) is requireApiUser here. Never cached.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIGN_IN = { error: "سجّل الدخول لعرض الطلب" };

async function runIdOf(params: Promise<{ id: string }>): Promise<string | null> {
  const { id } = await params;
  return UUID.test(id) ? id.toLowerCase() : null;
}

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await createClient();
    const auth = await requireApiUser(supabase, SIGN_IN);
    if (auth instanceof NextResponse) return auth;
    const id = await runIdOf(params);
    if (!id) return NextResponse.json({ error: BLANK_FILL_COPY.notFound }, { status: 404, headers: NO_STORE });
    const reply = await blankFillGetWith(await createServiceClient(), auth.user.id, id);
    return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
  } catch (err) {
    console.error("[ai/runs/:id/blanks] GET threw:", (err as { name?: string } | null)?.name ?? "error");
    return NextResponse.json({ error: BLANK_FILL_COPY.loadFailed }, { status: 503, headers: NO_STORE });
  }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await createClient();
    const auth = await requireApiUser(supabase, SIGN_IN);
    if (auth instanceof NextResponse) return auth;
    const id = await runIdOf(params);
    if (!id) return NextResponse.json({ error: BLANK_FILL_COPY.notFound }, { status: 404, headers: NO_STORE });
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: BLANK_FILL_COPY.badBody }, { status: 400, headers: NO_STORE });
    }
    const reply = await blankFillPutWith(await createServiceClient(), auth.user.id, id, body);
    return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
  } catch (err) {
    console.error("[ai/runs/:id/blanks] PUT threw:", (err as { name?: string } | null)?.name ?? "error");
    return NextResponse.json({ error: BLANK_FILL_COPY.unavailable }, { status: 503, headers: NO_STORE });
  }
}
