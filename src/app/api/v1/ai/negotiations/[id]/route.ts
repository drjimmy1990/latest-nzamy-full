import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { deleteNegotiation, mayNegotiate, readNegotiation, saveNegotiation, STORE_COPY, type StoreReply } from "@/lib/ai/negotiationStore";

/**
 * /api/v1/ai/negotiations/<id> — one negotiation of «مفاوض العقود», for its owner only: anyone else's is 404.
 *
 * GET     its sheet and its rounds.
 * PUT     { sheet, rev } — the sheet whole, at the version it was read; an older one is 409.
 * DELETE  the sheet and the words of its rounds, not while one is at work.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Params = { params: Promise<{ id: string }> };

async function handle(verb: string, params: Params["params"], broken: string, act: (admin: SupabaseClient, userId: string, id: string) => Promise<StoreReply<unknown>>) {
  try {
    const supabase = await createClient();
    const auth = await requireApiUser(supabase, { error: "سجّل الدخول لفتح مفاوضاتك" });
    if (auth instanceof NextResponse) return auth;
    const { id } = await params;
    const admin = await createServiceClient();
    if (!UUID.test(id) || !(await mayNegotiate(admin, auth.user.id))) return NextResponse.json({ error: STORE_COPY.notFound }, { status: 404, headers: NO_STORE });
    const reply = await act(admin, auth.user.id, id.toLowerCase());
    return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
  } catch (err) {
    console.error(`[ai/negotiations/:id] ${verb} threw:`, (err as { name?: string } | null)?.name ?? "error");
    return NextResponse.json({ error: broken }, { status: 503, headers: NO_STORE });
  }
}

export const GET = (_request: NextRequest, { params }: Params) => handle("GET", params, STORE_COPY.loadFailed, readNegotiation);

export const PUT = (request: NextRequest, { params }: Params) =>
  handle("PUT", params, STORE_COPY.saveFailed, async (admin, userId, id) => saveNegotiation(admin, userId, id, await request.json().catch(() => null)));

export const DELETE = (_request: NextRequest, { params }: Params) => handle("DELETE", params, STORE_COPY.deleteFailed, deleteNegotiation);
