import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { enforceLibraryDevice } from "@/lib/library/deviceLimitServer";
import { libraryGate } from "@/lib/library-gate";
import { libraryAiAccess } from "@/app/api/ai/_libraryAiAccess";
import { SAYEGH_V2_TOOL } from "@/lib/ai/sayeghV2Platform";
import { STAGED_READ_COPY, stagedMemoWith } from "@/lib/ai/sayeghStagedRead";
import { sealText } from "@/lib/ai/sealedTexts";

/**
 * GET /api/v1/ai/drafter-stages/<conversation> — a memo of «الصائغ المرحلي» as its page
 * opens it (src/lib/ai/sayeghStagedRead.ts), for its owner only. It answers library texts,
 * so it asks what a run of the drafter asks, as /runs/<id>/gaps does.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: NextRequest, { params }: { params: Promise<{ conversation: string }> }) {
  try {
    const supabase = await createClient();
    const auth = await requireApiUser(supabase, { error: "سجّل الدخول لفتح مذكرتك" });
    if (auth instanceof NextResponse) return auth;
    const refused =
      (await enforceLibraryDevice(auth.user.id, true)) ??
      (await libraryGate({ accountLock: false })) ??
      (await libraryAiAccess(SAYEGH_V2_TOOL));
    if (refused) return refused;
    const { conversation } = await params;
    if (!UUID.test(conversation)) return NextResponse.json({ error: STAGED_READ_COPY.notFound }, { status: 404, headers: NO_STORE });
    const admin = await createServiceClient();
    const reply = await stagedMemoWith(admin, auth.user.id, conversation.toLowerCase(), (text) => sealText(text, auth.user.id, process.env.NZAMY_AI_KEY ?? ""));
    return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
  } catch (err) {
    console.error("[ai/drafter-stages] GET threw:", (err as { name?: string } | null)?.name ?? "error");
    return NextResponse.json({ error: STAGED_READ_COPY.loadFailed }, { status: 503, headers: NO_STORE });
  }
}
