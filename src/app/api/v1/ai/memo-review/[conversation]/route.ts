import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { MEMO_READ_COPY, memoReviewWith } from "@/lib/ai/memoReviewRead";

/**
 * GET /api/v1/ai/memo-review/<conversation> — a memo of «مراجعة المذكرة فقرة فقرة» as its page opens it
 * (src/lib/ai/memoReviewRead.ts), for its owner only. It answers his memo and the notes on it, as
 * GET /api/v1/ai/runs/<id> does, and no text of the library.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: NextRequest, { params }: { params: Promise<{ conversation: string }> }) {
  try {
    const supabase = await createClient();
    const auth = await requireApiUser(supabase, { error: "سجّل الدخول لفتح مراجعتك" });
    if (auth instanceof NextResponse) return auth;
    const { conversation } = await params;
    if (!UUID.test(conversation)) return NextResponse.json({ error: MEMO_READ_COPY.notFound }, { status: 404, headers: NO_STORE });
    const reply = await memoReviewWith(await createServiceClient(), auth.user.id, conversation.toLowerCase());
    return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
  } catch (err) {
    console.error("[ai/memo-review] GET threw:", (err as { name?: string } | null)?.name ?? "error");
    return NextResponse.json({ error: MEMO_READ_COPY.loadFailed }, { status: 503, headers: NO_STORE });
  }
}
