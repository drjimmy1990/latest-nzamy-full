import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import {
  AI_HISTORY_COLUMNS,
  AI_HISTORY_PAGE,
  AI_HISTORY_RECENT,
  AI_RUN_HIDE_CLEARS,
  HISTORY_ONE_LINE_A_MEMO,
  MEMO_TOOLS,
  historyCursor,
  historyDetail,
  historyItem,
  historyToolFilter,
  historyToolsFilter,
  isMissingHiddenColumn,
  isRunId,
  type AiHistoryItem,
} from "@/lib/ai/aiHistory";
import { deleteSheet, NEGOTIATION_TOOL, STORE_COPY } from "@/lib/ai/negotiationStore";
import { presentRunFor, readViewerPresentation } from "@/lib/ai/answerPresentation";
import { entityFullAnswersOf } from "@/lib/ai/entityFullAnswersServer";

/**
 * /api/v1/ai/history — «سجلّي» (L11-log, owner file 03 ل11, batch l12).
 *
 * GET     the signed-in user's own runs, newest first: ?tool=<id> to filter,
 *         ?before=<ISO> for the next page, ?recent=1 for a tool page's last
 *         five. Each row: date, tool, question, the start of the answer and
 *         its link, points charged (aiHistory.ts historyItem).
 *         l28 Track H: ?tools=a,b — the tools of one page (the drawer «سجل
 *         أعمالك السابقة في هذه الأداة»); each id is checked against the
 *         labels, and a list of only bad ids lists nothing. ?id=<run> — ONE
 *         own, non-hidden run with its whole question and answer
 *         (historyDetail), or 404. Both are filters of the same read below.
 * DELETE  ?id=<run>: the user's own delete. Stamps user_hidden_at and clears
 *         the question, the answer and the sources at once; the price, the
 *         charge and the dates stay. A running run cannot be deleted (its
 *         result is still on the way). A memo written stage by stage is one
 *         line, so all its stages go together, or none while one is at work.
 *         So is a negotiation, whose sheet goes first (negotiationStore.ts).
 *
 * WHOSE ROWS: ai_runs.input is column-locked from the session roles
 * (20261027_10), so both verbs use the service role and EVERY query carries
 * `.eq("user_id", auth.user.id)` — the session's user, never a value from
 * the request. That filter is the access rule (aiHistory.test.ts pins it).
 */

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };
/** No run has this id: the read for a ?tools= list with no good id matches nothing. */
const NO_RUN_ID = "00000000-0000-0000-0000-000000000000";
const SIGN_IN = { error: "سجّل الدخول لعرض سجلّك" };

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const auth = await requireApiUser(supabase, SIGN_IN);
    if (auth instanceof NextResponse) return auth;
    const userId = auth.user.id;

    const params = request.nextUrl.searchParams;
    const oneParam = params.get("id");
    const one = isRunId(oneParam) ? oneParam : null;
    if (oneParam !== null && !one) return NextResponse.json({ error: "غير موجود" }, { status: 404, headers: NO_STORE });
    const tool = historyToolFilter(params.get("tool"));
    const tools = historyToolsFilter(params.get("tools"));
    // ?tools= with no good id: an empty list, never every tool. It goes through the same read, matching no row
    // (review minor 10), so deleteAvailable still says whether 20261202_40 ran.
    const none = tools !== null && tools.length === 0;
    const before = historyCursor(params.get("before"));
    const recent = params.get("recent") === "1";
    const limit = one ? 1 : recent ? AI_HISTORY_RECENT : AI_HISTORY_PAGE;

    const admin = await createServiceClient();
    const read = (withHiddenFilter: boolean) => {
      let q = admin
        .from("ai_runs")
        .select(AI_HISTORY_COLUMNS)
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(limit + 1);
      if (withHiddenFilter) q = q.is("user_hidden_at", null);
      if (one) q = q.eq("id", one);
      if (!one) q = q.or(HISTORY_ONE_LINE_A_MEMO);
      if (none) q = q.eq("id", NO_RUN_ID);
      else if (tools) q = q.in("tool", tools);
      else if (tool) q = q.eq("tool", tool);
      if (before) q = q.lt("created_at", before);
      return q;
    };
    let deleteAvailable = true;
    let { data, error } = await read(true);
    if (error && isMissingHiddenColumn(error)) {
      // 20261202_40 not run yet: list without the filter, no delete.
      deleteAvailable = false;
      ({ data, error } = await read(false));
    }
    if (error) {
      if (error.code === "42P01" || error.code === "PGRST205") {
        if (one) return NextResponse.json({ error: "غير موجود" }, { status: 404, headers: NO_STORE });
        return NextResponse.json({ runs: [], hasMore: false, deleteAvailable: false }, { headers: NO_STORE });
      }
      console.error("[ai/history] read failed:", error.code, error.message);
      return NextResponse.json({ error: "تعذّر تحميل السجل" }, { status: 503, headers: NO_STORE });
    }
    const stored = (Array.isArray(data) ? data : []) as unknown as Array<Record<string, unknown>>;
    // Owner v3 (09 item 3): an individual's whole answer (?id=) and its clip carry no [S…] markers (fails closed).
    const presentation = await readViewerPresentation(supabase, userId, entityFullAnswersOf);
    const rows = stored.map((r) => presentRunFor(r, r.tool, presentation));
    if (one) {
      const run = rows.length > 0 ? historyDetail(rows[0]) : null;
      if (!run) return NextResponse.json({ error: "غير موجود" }, { status: 404, headers: NO_STORE });
      return NextResponse.json({ run, deleteAvailable }, { headers: NO_STORE });
    }
    const runs = rows.slice(0, limit).map(historyItem).filter((r): r is AiHistoryItem => r !== null);
    return NextResponse.json({ runs, hasMore: rows.length > limit, deleteAvailable }, { headers: NO_STORE });
  } catch (err) {
    console.error("[ai/history] GET threw:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر تحميل السجل" }, { status: 503, headers: NO_STORE });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const supabase = await createClient();
    const auth = await requireApiUser(supabase, SIGN_IN);
    if (auth instanceof NextResponse) return auth;
    const userId = auth.user.id;

    const id = request.nextUrl.searchParams.get("id");
    if (!isRunId(id)) return NextResponse.json({ error: "غير موجود" }, { status: 404, headers: NO_STORE });

    const admin = await createServiceClient();
    const staged = await admin.from("ai_runs").select("tool, conversation_id").eq("id", id).eq("user_id", userId).in("tool", MEMO_TOOLS).maybeSingle();
    const memo = (staged.data as { conversation_id?: string | null } | null)?.conversation_id ?? null;
    const negotiation = (staged.data as { tool?: string } | null)?.tool === NEGOTIATION_TOOL;
    const working = memo
      ? await admin.from("ai_runs").select("id").eq("conversation_id", memo).eq("user_id", userId).eq("status", "running").limit(1)
      : null;
    if (staged.error || working?.error) {
      console.error("[ai/history] reading the run before its delete failed:", (staged.error ?? working?.error)?.code);
      return NextResponse.json({ error: "تعذّر الحذف — حاول مرة أخرى" }, { status: 503, headers: NO_STORE });
    }
    if (working?.data?.length) {
      return NextResponse.json({ error: negotiation ? STORE_COPY.working : "مرحلة من هذه المذكرة قيد العمل — احذفها بعد اكتمالها" }, { status: 409, headers: NO_STORE });
    }
    if (memo && negotiation && !(await deleteSheet(admin, userId, memo))) {
      return NextResponse.json({ error: STORE_COPY.deleteFailed }, { status: 503, headers: NO_STORE });
    }
    const hide = admin
      .from("ai_runs")
      .update({ user_hidden_at: new Date().toISOString(), ...AI_RUN_HIDE_CLEARS })
      .eq("user_id", userId)
      .neq("status", "running")
      .is("user_hidden_at", null);
    const { data, error } = await (memo ? hide.eq("conversation_id", memo) : hide.eq("id", id)).select("id");
    if (error) {
      if (isMissingHiddenColumn(error)) {
        return NextResponse.json({ error: "الحذف غير متاح بعد — حاول لاحقاً" }, { status: 503, headers: NO_STORE });
      }
      console.error("[ai/history] delete failed:", error.code, error.message);
      return NextResponse.json({ error: "تعذّر الحذف — حاول مرة أخرى" }, { status: 503, headers: NO_STORE });
    }
    if (!Array.isArray(data) || data.length === 0) {
      return NextResponse.json({ error: "لا يمكن حذف هذا الطلب الآن (غير موجود أو ما زال قيد التنفيذ)" }, { status: 404, headers: NO_STORE });
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (err) {
    console.error("[ai/history] DELETE threw:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر الحذف — حاول مرة أخرى" }, { status: 503, headers: NO_STORE });
  }
}
