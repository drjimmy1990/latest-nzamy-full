import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { parseStatusFilter, LIBRARY_ISSUE_STATUSES } from "@/lib/services/feedbackInput";
import { LIBRARY_ISSUE_REPORT_SELECT, toLibraryIssueReportDto, type LibraryIssueReportRow } from "@/app/api/v1/library/issue-reports/_shared";

/**
 * GET /api/v1/admin/library-issue-reports?status=all|new|reviewed|fixed|rejected
 * — every «أبلغ عن خطأ في هذه المادة» report, newest first, with `userName`
 * from `profiles.display_name` — skipped for reports whose reporter account was
 * deleted (`user_id` is nullable on this table). Read with the service client
 * after the permission check (release 30, L1): the row policy leaves a whole role
 * out, so a member given «فتح إدارة المكتبة» saw an empty list.
 */
export async function GET(request: NextRequest) {
  try {
    // l16 (C35): the staff-role gate (every role may read), not admin-only.
    const auth = await requireStaff("read", { area: "library" });
    if (!auth.ok) return auth.response;
    const supabase = await createServiceClient();

    const { searchParams } = new URL(request.url);
    const filter = parseStatusFilter(searchParams.get("status"), LIBRARY_ISSUE_STATUSES);
    if (!filter.ok) {
      return NextResponse.json({ error: `status يجب أن يكون all أو أحد: ${LIBRARY_ISSUE_STATUSES.join(", ")}` }, { status: 400 });
    }

    let query = supabase
      .from("library_issue_reports")
      .select(LIBRARY_ISSUE_REPORT_SELECT, { count: "exact" })
      .order("created_at", { ascending: false });
    if (filter.value) query = query.eq("status", filter.value);

    const { data, error, count } = await query;
    if (error) {
      console.error("[admin/library-issue-reports GET] query failed:", error.message, error.code);
      return NextResponse.json({ error: "تعذّر تحميل بلاغات المكتبة." }, { status: 500 });
    }

    const rows = (data ?? []) as LibraryIssueReportRow[];
    const userIds = [...new Set(rows.map((row) => row.user_id).filter((id): id is string => !!id))];
    const names = new Map<string, string | null>();
    if (userIds.length > 0) {
      try {
        const { data: profiles, error: profilesError } = await supabase.from("profiles").select("id, display_name").in("id", userIds);
        if (profilesError) {
          console.error("[admin/library-issue-reports GET] profile lookup failed:", profilesError.message, profilesError.code);
        } else {
          for (const p of (profiles ?? []) as Array<{ id: string; display_name: string | null }>) {
            names.set(p.id, p.display_name ?? null);
          }
        }
      } catch (err) {
        console.error("[admin/library-issue-reports GET] profile lookup threw:", err);
      }
    }

    return NextResponse.json({
      data: rows.map((row) => toLibraryIssueReportDto(row, row.user_id ? names.get(row.user_id) ?? null : null)),
      total: count ?? rows.length,
    });
  } catch (err) {
    console.error("[admin/library-issue-reports GET] Unexpected error:", err);
    return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500 });
  }
}
