import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { enforceLibraryDevice } from "@/lib/library/deviceLimitServer";
import { libraryGate } from "@/lib/library-gate";
import { rateLimit } from "@/lib/rateLimit";
import { libraryAiAccess } from "@/app/api/ai/_libraryAiAccess";
import { SAYEGH_V2_TOOL } from "@/lib/ai/sayeghV2Platform";
import { GAP_LIMITS, gapQueries, gapQuestion, gapsPostWith, GAPS_COPY } from "@/lib/ai/sayeghGaps";
import { retrieveLibrary } from "@/lib/ai/retrieval";
import { embedQueryWithin, graphRagEnabled } from "@/lib/ai/graphRagSwitch";
import { withGraphCallLog } from "@/lib/ai/graphCallLog";
import { sealText } from "@/lib/ai/sealedTexts";

/**
 * POST /api/v1/ai/runs/<id>/gaps { gap: <index> } — the library's texts on one
 * gap an integrated-drafter run recorded (R9, owner 20 Dec 2026), for the run's
 * owner only (src/lib/ai/sayeghGaps.ts).
 *
 * It answers library texts, so it asks what a run of the drafter asks: the
 * account's device, the library's closed switch, and the drafter's own library
 * rule — a run made under a plan that has since ended opens nothing. No model
 * and no charge; 20 searches a minute per account.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await createClient();
    const auth = await requireApiUser(supabase, { error: "سجّل الدخول للبحث في المكتبة" });
    if (auth instanceof NextResponse) return auth;
    const refused =
      (await enforceLibraryDevice(auth.user.id, true)) ??
      (await libraryGate({ accountLock: false })) ??
      (await libraryAiAccess(SAYEGH_V2_TOOL));
    if (refused) return refused;
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: GAPS_COPY.notFound }, { status: 404, headers: NO_STORE });
    const limited = rateLimit(`ai-gaps:${auth.user.id}`, { limit: 20, windowMs: 60_000 });
    if (!limited.ok) {
      return NextResponse.json({ error: "طلبات كثيرة — انتظر دقيقة" }, { status: 429, headers: { ...NO_STORE, "Retry-After": String(limited.retryAfterSec || 60) } });
    }
    const body = (await request.json().catch(() => null)) as { gap?: unknown } | null;

    const admin = await createServiceClient();
    const reply = await gapsPostWith(admin, auth.user.id, id.toLowerCase(), body?.gap, async (gap) => {
      const graphOn = graphRagEnabled();
      const embedded = graphOn ? await embedQueryWithin(gapQuestion(gap)).catch(() => null) : null;
      const options = graphOn ? { useGraph: true, ...(embedded ? { queryEmbedding: embedded.literal, modelId: embedded.modelId } : {}) } : undefined;
      return retrieveLibrary(admin, gapQueries(gap), GAP_LIMITS, { question: gapQuestion(gap) }, undefined, withGraphCallLog(options, admin, "ai_run"));
    }, undefined, (text) => sealText(text, auth.user.id, process.env.NZAMY_AI_KEY ?? ""));
    return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
  } catch (err) {
    console.error("[ai/runs/:id/gaps] POST threw:", (err as { name?: string } | null)?.name ?? "error");
    return NextResponse.json({ error: GAPS_COPY.searchFailed }, { status: 503, headers: NO_STORE });
  }
}
