import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { logOutreachDbError } from "@/lib/outreach/campaignCore";
import { auditFileExt, parseStartInput } from "../importInput";

/**
 * POST /api/v1/admin/outreach/import/start — { fileName, format, rowsTotal }
 * → { importId }. Opens an import (status running) that the page then fills
 * chunk by chunk (import/[id]/chunk) and closes (import/[id]/finish). The file
 * itself never comes here: the browser parses it (src/lib/outreach/contactImport.ts).
 *
 * outreach.manage; audited — with the file's extension and row count only, never
 * its name (review M9); the import row itself keeps the name for the imports table.
 */

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }
    const input = parseStartInput(body);
    if ("error" in input) return NextResponse.json({ error: input.error }, { status: 400 });

    const admin = await createServiceClient();
    const { data, error } = await admin
      .from("outreach_imports")
      .insert({ file_name: input.fileName, format: input.format, rows_total: input.rowsTotal, started_by: gate.userId })
      .select("id")
      .single();
    if (error || !data) {
      logOutreachDbError("admin/outreach/import/start POST", error);
      return NextResponse.json({ error: "تعذّر بدء الاستيراد." }, { status: 500 });
    }

    await logAdminAction({
      actorId: gate.userId,
      action: "outreach_import_started",
      targetType: "outreach_import",
      targetId: data.id,
      after: { format: input.format, rows_total: input.rowsTotal, file_ext: auditFileExt(input.fileName) },
    });
    return NextResponse.json({ importId: data.id });
  } catch (err) {
    console.error("[admin/outreach/import/start POST] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر بدء الاستيراد." }, { status: 500 });
  }
}
