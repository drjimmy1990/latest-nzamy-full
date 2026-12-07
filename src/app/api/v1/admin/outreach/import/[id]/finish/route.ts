import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { isUuid, logOutreachDbError } from "@/lib/outreach/campaignCore";
import { finishCounts, parseFinishInput } from "../../importInput";

/**
 * POST /api/v1/admin/outreach/import/<id>/finish — { rowsInvalid, dupInFile,
 * invalidSamples } → { import }. Closes a running import (status done,
 * finished_at) with the page's own counts: the rows it found invalid (plus the
 * ones the server rejected, already on the row — see finishCounts), the
 * duplicate phones it folded, and up to 20 samples of { line, reason } (no
 * phone, no name). An import that is not running → 409.
 *
 * outreach.manage; audited.
 */

export const dynamic = "force-dynamic";

const IMPORT_COLUMNS =
  "id, file_name, format, status, rows_total, rows_valid, rows_invalid, dup_in_file, inserted, updated, invalid_samples, started_by, started_at, finished_at";
const FAILED_AR = "تعذّر إغلاق الاستيراد.";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: "معرّف غير صالح" }, { status: 400 });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }
    const input = parseFinishInput(body);
    if ("error" in input) return NextResponse.json({ error: input.error }, { status: 400 });

    const admin = await createServiceClient();
    const { data: current, error: readError } = await admin
      .from("outreach_imports")
      .select("id, status, rows_invalid, dup_in_file")
      .eq("id", id)
      .maybeSingle();
    if (readError) {
      logOutreachDbError("admin/outreach/import/[id]/finish POST read", readError);
      return NextResponse.json({ error: FAILED_AR }, { status: 500 });
    }
    if (!current) return NextResponse.json({ error: "الاستيراد غير موجود" }, { status: 404 });
    if (current.status !== "running") return NextResponse.json({ error: "هذا الاستيراد مُغلق من قبل" }, { status: 409 });

    const counts = finishCounts(current, input);
    // conditional on status = running: two finishes cannot both close it
    const { data: row, error } = await admin
      .from("outreach_imports")
      .update({
        status: "done",
        finished_at: new Date().toISOString(),
        rows_invalid: counts.rows_invalid,
        dup_in_file: counts.dup_in_file,
        invalid_samples: input.invalidSamples,
      })
      .eq("id", id)
      .eq("status", "running")
      .select(IMPORT_COLUMNS)
      .maybeSingle();
    if (error) {
      logOutreachDbError("admin/outreach/import/[id]/finish POST", error);
      return NextResponse.json({ error: FAILED_AR }, { status: 500 });
    }
    if (!row) return NextResponse.json({ error: "هذا الاستيراد مُغلق من قبل" }, { status: 409 });

    await logAdminAction({
      actorId: gate.userId,
      action: "outreach_import_finished",
      targetType: "outreach_import",
      targetId: id,
      after: {
        format: row.format,
        rows_total: row.rows_total,
        rows_valid: row.rows_valid,
        rows_invalid: row.rows_invalid,
        dup_in_file: row.dup_in_file,
        inserted: row.inserted,
        updated: row.updated,
      },
    });
    return NextResponse.json({ import: row });
  } catch (err) {
    console.error("[admin/outreach/import/[id]/finish POST] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: FAILED_AR }, { status: 500 });
  }
}
