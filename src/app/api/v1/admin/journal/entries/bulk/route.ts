import { NextRequest, NextResponse } from "next/server";
import { DB_ERROR_AR } from "@/lib/api/dbError";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { ENTRY_COLUMNS, shiftMonthStart } from "@/lib/journal/journal";
import { isJournalSchemaMissing } from "@/lib/journal/journalServer";
import { approveUpdate, parseAgentMonth, planBulk, type BulkAction, type BulkRow } from "@/lib/journal/journalAgent";
import { issueStatusByEntry } from "@/lib/journal/journalAgentServer";
import { AUTO_FIRST_PERIOD } from "@/lib/journal/journalAuto";
import { bulkApproveExcluded } from "@/lib/journal/journalAutoApprove";
import { readGateRows } from "@/lib/journal/journalAutoServer";

/**
 * /api/v1/admin/journal/entries/bulk — the owner's one press for a month's
 * drafts (batch l22: «اعتماد الكل» / «حذف الكل», nobody reviews item by item).
 *
 * GET  ?month=YYYY-MM → {drafts, approvable, deletable} counted on the server
 *      (the page shows them on the buttons and in the confirm dialog).
 * POST {action:"approve_drafts"|"delete_drafts", month:"YYYY-MM"}
 *      approve: every draft of the month (published_on inside it) except one
 *               inside an approved / sent issue — the same lock (409 there),
 *               the same write (approveUpdate: approved_by / approved_at) and
 *               the same audit action (journal_entry_approve) as the single
 *               approve, row by row, each guarded on status = 'draft';
 *      l26: approve leaves out a draft of December 2026 on that the journal
 *               gate HELD or an admin ever returned to draft
 *               (bulkApproveExcluded) — those are approved one by one;
 *               "held" counts them (the page says so). GET's approvable
 *               leaves them out too; the write re-checks it (a sweep may
 *               hold the item after the read). November stays as before;
 *      delete:  only drafts in NO issue (journal_entry_delete audited).
 * Staff role content.delete — the same as the single approve / delete.
 */
export const dynamic = "force-dynamic";

const SCHEMA_MISSING_BODY = { error: "جداول المجلة غير موجودة بعد", code: "schema_missing" };

type Db = Awaited<ReturnType<typeof createServiceClient>>;

async function monthRows(db: Db, month: string) {
  const start = `${month}-01`;
  const { data, error } = await db
    .from("journal_entries").select(ENTRY_COLUMNS)
    .eq("status", "draft").gte("published_on", start).lt("published_on", shiftMonthStart(start, 1)).limit(2000);
  if (error) return { error } as const;
  const rows = (data ?? []) as unknown as Array<Record<string, unknown> & { id: string; status: string; published_on: string }>;
  const st = await issueStatusByEntry(db, rows.map((r) => r.id));
  if ("error" in st) return { error: st.error } as const;
  // issue_id: only whether there is one matters to planBulk.
  const bulk: BulkRow[] = rows.map((r) => ({
    id: r.id,
    status: r.status,
    published_on: r.published_on,
    issue_id: st.map.has(r.id) ? "linked" : null,
    issue_status: st.map.get(r.id) ?? null,
  }));
  // l26: the gate's columns, read apart (before 20261226_20: none excluded)
  const gate = await readGateRows(db, rows.map((r) => r.id));
  if (gate === "error") return { error: { code: "gate_read" } } as const;
  const gateHeld = new Set<string>();
  const dateOf = new Map(rows.map((r) => [r.id, r]));
  if (gate !== "schema_missing") {
    for (const [id, g] of gate) {
      const r = dateOf.get(id);
      if (r && bulkApproveExcluded({ ...g, published_on: r.published_on })) gateHeld.add(id);
    }
  }
  return { rows, bulk, gateHeld, gateReady: gate !== "schema_missing" } as const;
}

function dbFail(where: string, err: { code?: string | null } | null | undefined) {
  if (isJournalSchemaMissing(err)) return NextResponse.json(SCHEMA_MISSING_BODY, { status: 503 });
  console.error(`[admin/journal/entries/bulk ${where}]`, err?.code ?? "no-code");
  return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
}

export async function GET(request: NextRequest) {
  const gate = await requireStaff("read", { area: "library" });
  if (!gate.ok) return gate.response;
  const month = parseAgentMonth(request.nextUrl.searchParams.get("month"));
  if (!month) return NextResponse.json({ error: "اختر الشهر بالصيغة الصحيحة" }, { status: 400 });
  try {
    const db = await createServiceClient();
    const read = await monthRows(db, month);
    if ("error" in read) return dbFail("GET", read.error);
    return NextResponse.json({
      data: {
        month,
        drafts: read.bulk.length,
        approvable: planBulk(read.bulk, month, "approve_drafts").act.filter((id) => !read.gateHeld.has(id)).length,
        // l26 final review: as POST counts it — a held draft inside an approved /
        // sent issue is locked (409 one by one too), never «approve it alone»
        held: planBulk(read.bulk, month, "approve_drafts").act.filter((id) => read.gateHeld.has(id)).length,
        deletable: planBulk(read.bulk, month, "delete_drafts").act.length,
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[admin/journal/entries/bulk GET] threw:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const gate = await requireStaff("content.delete");
  if (!gate.ok) return gate.response;
  const body = (await request.json().catch(() => null)) as { action?: unknown; month?: unknown } | null;
  const action: BulkAction | null = body?.action === "approve_drafts" || body?.action === "delete_drafts" ? body.action : null;
  const month = parseAgentMonth(body?.month);
  if (!action) return NextResponse.json({ error: "إجراء غير معروف" }, { status: 400 });
  if (!month) return NextResponse.json({ error: "اختر الشهر بالصيغة الصحيحة" }, { status: 400 });

  try {
    const db = await createServiceClient();
    const read = await monthRows(db, month);
    if ("error" in read) return dbFail("POST read", read.error);
    const plan = planBulk(read.bulk, month, action);
    const act = action === "approve_drafts" ? plan.act.filter((id) => !read.gateHeld.has(id)) : plan.act;
    const held = plan.act.length - act.length;
    const byId = new Map(read.rows.map((r) => [r.id, r]));
    let done = 0;
    let skipped = plan.skipped.length;

    for (const id of act) {
      const before = byId.get(id);
      if (action === "approve_drafts") {
        let approve = db
          .from("journal_entries")
          .update(approveUpdate(gate.userId, new Date().toISOString()))
          .eq("id", id)
          .eq("status", "draft");
        // l26: not held by a sweep, nor returned, since the read (December 2026 on, once 20261226_20 ran)
        if (read.gateReady && before && String(before.published_on) >= AUTO_FIRST_PERIOD) approve = approve.or("auto_review_state.is.null,auto_review_state.neq.held").is("returned_at", null);
        const { data, error } = await approve.select(ENTRY_COLUMNS).maybeSingle();
        if (error || !data) {
          if (error) console.error("[admin/journal/entries/bulk approve]", error.code ?? "no-code");
          skipped++;
          continue;
        }
        done++;
        await logAdminAction({
          actorId: gate.userId,
          action: "journal_entry_approve",
          targetType: "journal_entry",
          targetId: id,
          before,
          after: data,
          metadata: { bulk: true, month },
        });
      } else {
        // A link added since the read makes the delete fail (on delete restrict): skipped, never forced.
        const { data, error } = await db.from("journal_entries").delete().eq("id", id).eq("status", "draft").select("id");
        if (error || !(data ?? []).length) {
          if (error) console.error("[admin/journal/entries/bulk delete]", error.code ?? "no-code");
          skipped++;
          continue;
        }
        done++;
        await logAdminAction({
          actorId: gate.userId,
          action: "journal_entry_delete",
          targetType: "journal_entry",
          targetId: id,
          before,
          metadata: { bulk: true, month },
        });
      }
    }
    return NextResponse.json({ data: { action, month, done, skipped, held } });
  } catch (err) {
    console.error("[admin/journal/entries/bulk POST] threw:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
  }
}
