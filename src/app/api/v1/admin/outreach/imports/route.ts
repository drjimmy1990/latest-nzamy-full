import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logOutreachDbError } from "@/lib/outreach/campaignCore";

/**
 * GET /api/v1/admin/outreach/imports → { imports } — the latest 50 imports,
 * newest first. A row still `running` is an upload that never finished
 * («لم يكتمل» on the page). Counts and { line, reason } samples only.
 *
 * outreach.manage.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;

    const admin = await createServiceClient();
    const { data, error } = await admin
      .from("outreach_imports")
      .select(
        "id, file_name, format, status, rows_total, rows_valid, rows_invalid, dup_in_file, inserted, updated, invalid_samples, started_by, started_at, finished_at",
      )
      .order("started_at", { ascending: false })
      .limit(50);
    if (error) {
      logOutreachDbError("admin/outreach/imports GET", error);
      return NextResponse.json({ error: "تعذّر تحميل سجل الاستيراد." }, { status: 500 });
    }
    return NextResponse.json({ imports: data ?? [] });
  } catch (err) {
    console.error("[admin/outreach/imports GET] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر تحميل سجل الاستيراد." }, { status: 500 });
  }
}
