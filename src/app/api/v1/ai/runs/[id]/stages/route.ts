import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { stagesGetWith, STAGES_COPY } from "@/lib/ai/sayeghV2StagesCore";

/**
 * GET /api/v1/ai/runs/<id>/stages — what each stage of one integrated-drafter
 * run produced (owner 20 Dec 2026, release T1), for the run's owner only: the
 * session's own id filters the run (src/lib/ai/sayeghV2StagesCore.ts), so
 * anyone else's run is 404. Never cached.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await createClient();
    const auth = await requireApiUser(supabase, { error: "سجّل الدخول لعرض الطلب" });
    if (auth instanceof NextResponse) return auth;
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: STAGES_COPY.notFound }, { status: 404, headers: NO_STORE });
    const reply = await stagesGetWith(await createServiceClient(), auth.user.id, id.toLowerCase());
    return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
  } catch (err) {
    console.error("[ai/runs/:id/stages] GET threw:", (err as { name?: string } | null)?.name ?? "error");
    return NextResponse.json({ error: STAGES_COPY.loadFailed }, { status: 503, headers: NO_STORE });
  }
}
