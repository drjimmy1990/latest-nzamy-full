import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { isMissingColumn, logOutreachDbError } from "@/lib/outreach/campaignCore";
import { parseSettingsPatch, settingsClash } from "./settingsInput";

/**
 * GET /api/v1/admin/outreach/settings → { settings, viewer: { superAdmin } }
 *     — the single outreach_settings row: video / brochure links, the
 *     auto-reply and the stop reply, the stop keywords, the daily limit and the
 *     interval, and (once their migrations ran) the test numbers (20270101_10)
 *     and the auto-reply triggers and per-campaign media replies (20270101_20).
 * PUT /api/v1/admin/outreach/settings — any of those fields → { settings,
 *     viewer }. Checked by parseSettingsPatch. The test numbers (owner's note
 *     4) are changed by a super admin only: anyone else is refused (403)
 *     before the write. A trigger keyword equal to a stop word is refused
 *     (400), checked against the stored lists when only one is saved
 *     (settingsClash); auto_replies is merged per campaign kind into the
 *     stored object.
 *
 * The row is read with select("*"), so the route works before and after the
 * migrations that add columns; a PUT of a field whose column is not there yet
 * is a clear 503 (run the migration), never a 500.
 *
 * outreach.manage; the PUT is audited (before / after of what changed).
 */

export const dynamic = "force-dynamic";

const SCHEMA_MISSING_AR = "هذه الإعدادات تحتاج تشغيل ترحيلة قاعدة البيانات أولاً (20270101_10 / 20270101_20).";

export async function GET() {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;

    const admin = await createServiceClient();
    const { data, error } = await admin.from("outreach_settings").select("*").eq("id", 1).maybeSingle();
    if (error || !data) {
      logOutreachDbError("admin/outreach/settings GET", error);
      return NextResponse.json({ error: "تعذّر تحميل الإعدادات." }, { status: 500 });
    }
    return NextResponse.json({ settings: data, viewer: { superAdmin: gate.role === "super_admin" } });
  } catch (err) {
    console.error("[admin/outreach/settings GET] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر تحميل الإعدادات." }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }
    const parsed = parseSettingsPatch(body);
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    // Owner's note 4: the re-test list is the super admin's alone.
    if ("test_phones" in parsed.patch && gate.role !== "super_admin") {
      return NextResponse.json({ error: "أرقام الاختبار يعدّلها المشرف الأعلى وحده." }, { status: 403 });
    }

    const admin = await createServiceClient();
    const { data: before, error: readError } = await admin.from("outreach_settings").select("*").eq("id", 1).maybeSingle();
    if (readError || !before) {
      logOutreachDbError("admin/outreach/settings PUT read", readError);
      return NextResponse.json({ error: "تعذّر حفظ الإعدادات." }, { status: 500 });
    }
    // §3: a trigger equal to a stop word never fires — checked against the stored lists too.
    const stored = before as Record<string, unknown>;
    const clash = settingsClash(parsed.patch, before as { stop_keywords?: unknown; trigger_keywords?: unknown });
    if (clash) return NextResponse.json({ error: clash }, { status: 400 });
    // one campaign kind saved keeps the other kinds as stored
    const s = stored.auto_replies;
    const storedReplies = s !== null && typeof s === "object" && !Array.isArray(s) ? (s as Record<string, unknown>) : {};
    const write = parsed.patch.auto_replies
      ? { ...parsed.patch, auto_replies: { ...storedReplies, ...parsed.patch.auto_replies } }
      : { ...parsed.patch };
    const { data, error } = await admin
      .from("outreach_settings")
      .update({ ...write, updated_at: new Date().toISOString(), updated_by: gate.userId })
      .eq("id", 1)
      .select("*")
      .maybeSingle();
    if (error || !data) {
      logOutreachDbError("admin/outreach/settings PUT", error);
      if (isMissingColumn(error)) return NextResponse.json({ error: SCHEMA_MISSING_AR, code: "schema_missing" }, { status: 503 });
      return NextResponse.json({ error: "تعذّر حفظ الإعدادات." }, { status: 500 });
    }

    const changed = Object.keys(parsed.patch) as (keyof typeof parsed.patch)[];
    await logAdminAction({
      actorId: gate.userId,
      action: "outreach_settings_updated",
      targetType: "outreach_settings",
      targetId: "1",
      before: Object.fromEntries(changed.map((k) => [k, (before as Record<string, unknown>)[k]])),
      after: Object.fromEntries(changed.map((k) => [k, (data as Record<string, unknown>)[k]])),
    });
    return NextResponse.json({ settings: data, viewer: { superAdmin: gate.role === "super_admin" } });
  } catch (err) {
    console.error("[admin/outreach/settings PUT] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر حفظ الإعدادات." }, { status: 500 });
  }
}
