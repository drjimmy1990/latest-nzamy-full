import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { isUuid, logOutreachDbError } from "@/lib/outreach/campaignCore";
import { parseChunkRows } from "../../importInput";

/**
 * POST /api/v1/admin/outreach/import/<id>/chunk — { rows: OutreachContactInput[] }
 * (≤ 1000) → { inserted, updated, rejected }.
 *
 * Every row is re-validated here (sanitizeContactInput: the phone
 * re-normalized, city / region re-derived, texts and `extra` capped); a row
 * that fails is counted in `rejected`, never stored. The rest go to
 * public.outreach_merge_contacts (migration 20261230_10), which merges by
 * phone — so re-sending a chunk after a dropped connection is safe — and adds
 * the counts to the import row. An import that is no longer running → 409.
 *
 * outreach.manage. Not audited per chunk: import/start and import/finish are,
 * and the import row carries the counts (ruling, builder A report).
 */

export const dynamic = "force-dynamic";

const FAILED_AR = "تعذّر حفظ هذه الدفعة.";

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
    const parsed = parseChunkRows(body);
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const admin = await createServiceClient();
    const { data, error } = await admin.rpc("outreach_merge_contacts", {
      p_rows: parsed.rows,
      p_import: id,
      p_rejected: parsed.rejected,
    });
    if (error) {
      if (error.code === "P0002") {
        return NextResponse.json({ error: "هذا الاستيراد غير موجود أو أُغلق. ابدأ استيراداً جديداً." }, { status: 409 });
      }
      logOutreachDbError("admin/outreach/import/[id]/chunk POST", error);
      return NextResponse.json({ error: FAILED_AR }, { status: error.code === "22023" ? 400 : 500 });
    }

    const r = (data ?? {}) as { inserted?: unknown; updated?: unknown; invalid?: unknown };
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    return NextResponse.json({
      inserted: n(r.inserted),
      updated: n(r.updated),
      rejected: parsed.rejected + n(r.invalid),
    });
  } catch (err) {
    console.error("[admin/outreach/import/[id]/chunk POST] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: FAILED_AR }, { status: 500 });
  }
}
