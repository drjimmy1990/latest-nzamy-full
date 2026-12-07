import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { logOutreachDbError } from "@/lib/outreach/campaignCore";
import { parseSettingsPatch } from "./settingsInput";

/**
 * GET /api/v1/admin/outreach/settings → { settings } — the single
 *     outreach_settings row: video / brochure links, the auto-reply and the
 *     stop reply, the stop keywords, the daily limit and the interval.
 * PUT /api/v1/admin/outreach/settings — any of video_url, brochure_url (https
 *     only), auto_reply_text, stop_reply_text, stop_keywords, daily_limit,
 *     send_interval_ms → { settings }. Checked by parseSettingsPatch.
 *
 * outreach.manage; the PUT is audited (before / after of what changed).
 */

export const dynamic = "force-dynamic";

const COLUMNS = "video_url, brochure_url, auto_reply_text, stop_reply_text, stop_keywords, daily_limit, send_interval_ms, updated_at, updated_by";

export async function GET() {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;

    const admin = await createServiceClient();
    const { data, error } = await admin.from("outreach_settings").select(COLUMNS).eq("id", 1).maybeSingle();
    if (error || !data) {
      logOutreachDbError("admin/outreach/settings GET", error);
      return NextResponse.json({ error: "تعذّر تحميل الإعدادات." }, { status: 500 });
    }
    return NextResponse.json({ settings: data });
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

    const admin = await createServiceClient();
    const { data: before, error: readError } = await admin.from("outreach_settings").select(COLUMNS).eq("id", 1).maybeSingle();
    if (readError || !before) {
      logOutreachDbError("admin/outreach/settings PUT read", readError);
      return NextResponse.json({ error: "تعذّر حفظ الإعدادات." }, { status: 500 });
    }
    const { data, error } = await admin
      .from("outreach_settings")
      .update({ ...parsed.patch, updated_at: new Date().toISOString(), updated_by: gate.userId })
      .eq("id", 1)
      .select(COLUMNS)
      .maybeSingle();
    if (error || !data) {
      logOutreachDbError("admin/outreach/settings PUT", error);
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
    return NextResponse.json({ settings: data });
  } catch (err) {
    console.error("[admin/outreach/settings PUT] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر حفظ الإعدادات." }, { status: 500 });
  }
}
