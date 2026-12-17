import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { parseAfter, readProgressById } from "@/lib/ai/progressRead";
import { progressBodyFor } from "@/lib/ai/answerPresentation";
import { entityFullAnswersOf } from "@/lib/ai/entityFullAnswersServer";

/**
 * GET /api/v1/ai/runs/<id>/events?after=N — one run's progress for its owner:
 * { status, step, events: [{ id, kind, label }], final }. The session proves
 * who asks; the run and its events are read with the service client inside
 * that user's own rows (a session may not read progress_events since
 * 20270110_10). Someone else's run, or no run, is 404 (src/lib/ai/progressRead.ts).
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: "غير موجود" }, { status: 404, headers: NO_STORE });

    const supabase = await createClient();
    const auth = await requireApiUser(supabase, { error: "سجّل الدخول لعرض الطلب" });
    if (auth instanceof NextResponse) return auth;

    const after = parseAfter(request.nextUrl.searchParams.get("after"));
    const reply = await readProgressById(await createServiceClient(), auth.user.id, id, after);
    // Owner v3 (09 item 3): an individual's waiting screen lists no found article or principle titles.
    const body = await progressBodyFor(supabase, auth.user.id, id, reply.body, entityFullAnswersOf);
    return NextResponse.json(body, { status: reply.status, headers: NO_STORE });
  } catch (err) {
    console.error("[ai/runs/:id/events] threw:", (err as { name?: string } | null)?.name ?? "error");
    return NextResponse.json({ error: "تعذّر تحميل الطلب" }, { status: 503, headers: NO_STORE });
  }
}
