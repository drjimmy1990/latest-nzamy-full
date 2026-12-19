import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { runForViewer, viewerIsAdmin } from "@/lib/ai/runVisibility";
import { isMissingHiddenColumn } from "@/lib/ai/aiHistory";
import { presentRunFor, readViewerPresentation } from "@/lib/ai/answerPresentation";
import { entityFullAnswersOf } from "@/lib/ai/entityFullAnswersServer";

/**
 * GET /api/v1/ai/runs/<id> — one run of the signed-in user (the job tools'
 * poll): status, the step n8n reported, the output and citations once it
 * succeeded, and what was charged. The session proves who asks; the row is
 * read with the service client by its id AND that user's id, because a session
 * may not read output / citations (20270110_10: an individual must not reach
 * his answers' sources through /rest/v1). The columns below are the reply
 * (conversation_id, 19 Dec 2026: a chat whose first reply was lost goes on in
 * its conversation); input / usage / model / source_ids never leave. Someone
 * else's run, or no run, is 404.
 *
 * A "review" row (stored before review mode was retired; Wave 3 releases or
 * refunds them) keeps its output from its owner, never from an admin.
 */

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: "غير موجود" }, { status: 404, headers: NO_STORE });

    const supabase = await createClient();
    const auth = await requireApiUser(supabase, { error: "سجّل الدخول لعرض الطلب" });
    if (auth instanceof NextResponse) return auth;

    // L11-log (l12): a run the user deleted from «سجلّي» is gone for him (404).
    // Before 20261202_40 runs there is no column: read without the filter.
    const admin = await createServiceClient();
    const read = (skipHidden: boolean) => {
      let q = admin
        .from("ai_runs")
        .select(
          "id, tool, conversation_id, variant, class, status, price_points, charged_points, charged, output, citations, error_code, progress_step, created_at, finished_at, refunded_at",
        )
        .eq("id", id)
        .eq("user_id", auth.user.id);
      if (skipHidden) q = q.is("user_hidden_at", null);
      return q.maybeSingle();
    };
    let { data, error } = await read(true);
    if (error && isMissingHiddenColumn(error)) ({ data, error } = await read(false));
    if (error) {
      console.error("[ai/runs/:id] read failed:", error.code, error.message);
      return NextResponse.json({ error: "تعذّر تحميل الطلب" }, { status: 503, headers: NO_STORE });
    }
    if (!data) return NextResponse.json({ error: "غير موجود" }, { status: 404, headers: NO_STORE });
    // Owner v3 (09 item 3): /ai/runs/<id>'s server path. An individual's run —
    // an old one with its sources stored included — reaches him with no
    // markers, no citations and no source lists; the row itself is not changed.
    const presentation = await readViewerPresentation(supabase, auth.user.id, entityFullAnswersOf);
    const presentedRow = presentRunFor(data, data.tool, presentation);
    const run = data.status === "review" ? runForViewer(presentedRow, await viewerIsAdmin(supabase, auth.user.id)) : presentedRow;
    return NextResponse.json({ run }, { headers: NO_STORE });
  } catch (err) {
    console.error("[ai/runs/:id] threw:", err);
    return NextResponse.json({ error: "تعذّر تحميل الطلب" }, { status: 503, headers: NO_STORE });
  }
}
