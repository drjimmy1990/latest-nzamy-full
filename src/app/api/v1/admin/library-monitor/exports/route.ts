import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { isMigrationMissing } from "@/lib/library/securityLockAdmin";
import { activitySince } from "@/lib/library/monitorAdmin";
import { peopleFor } from "@/lib/library/monitorAdminServer";
import { EXPORT_LOG_MISSING_AR, exportRowDto, exportTopDto, type ExportRow, type ExportTopRow } from "@/lib/library/exportLog";

/**
 * «نشاط المكتبة» — what was taken out of the library (owner v10, 19 Dec 2026,
 * R30 Q22; public.library_export_log, 20270122_30): the totals per account and
 * the latest entries, today (since Riyadh midnight) or over the last 7 days.
 * Read only, and no account is labelled: no number has been set for it. Any
 * admin of the library (requireStaff("read"), as the activity list).
 *
 * GET ?range=today|week
 */

export const dynamic = "force-dynamic";
const TOP = 50;
const LATEST = 100;
const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  try {
    const gate = await requireStaff("read", { area: "library" });
    if (!gate.ok) return gate.response;

    const { range, since } = activitySince(new URL(request.url).searchParams.get("range"), Date.now());
    const service = await createServiceClient();
    const [top, latest] = await Promise.all([
      service.rpc("library_export_top", { p_since: since, p_limit: TOP }),
      service
        .from("library_export_log")
        .select("user_id, kind, source, ref, times, items, chars, last_at")
        .gte("last_at", since)
        .order("last_at", { ascending: false })
        .limit(LATEST),
    ]);
    const error = top.error ?? latest.error;
    if (error) {
      if (isMigrationMissing(error.code)) {
        return NextResponse.json({ range, accounts: [], latest: [], migrationMissing: true, message: EXPORT_LOG_MISSING_AR }, { headers: NO_STORE });
      }
      console.error("[admin/library-monitor/exports GET] failed:", error.code);
      return NextResponse.json({ error: "تعذّر تحميل سجل النسخ والتنزيل." }, { status: 500, headers: NO_STORE });
    }
    const accounts = (Array.isArray(top.data) ? top.data : []) as ExportTopRow[];
    const rows = (latest.data ?? []) as ExportRow[];
    const people = await peopleFor([...accounts, ...rows].map((r) => r.user_id));

    return NextResponse.json(
      {
        range,
        migrationMissing: false,
        accounts: accounts.map((r) => exportTopDto(r, people.get(r.user_id))),
        latest: rows.map((r) => exportRowDto(r, people.get(r.user_id))),
      },
      { headers: NO_STORE },
    );
  } catch (err) {
    console.error("[admin/library-monitor/exports GET] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500, headers: NO_STORE });
  }
}
