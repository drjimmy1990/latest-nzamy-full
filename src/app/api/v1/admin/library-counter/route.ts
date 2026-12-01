import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { createServiceClient } from "@/lib/supabase/server";
import {
  LIBRARY_COUNTER_SETTING_KEYS,
  libraryCounterSettingsIssue,
  type LibraryCounterName,
} from "@/lib/marketing/libraryCounter";

/**
 * /api/v1/admin/library-counter — the counters' settings (owner file 04 §1 ب:
 * «حكرٌ على super_admin فقط، ممنوع على partner_ops»; batch l21).
 * Both methods need settings.write, which only super_admin holds.
 *
 * GET → library_counter_admin() (20261220_40): per counter the real count, the
 *   number shown, the current cycle, the steps' sum, crossed_at and the parsed
 *   settings. Reads only (the shown number moves only on a public read).
 * PATCH { counter: "library" | "founder", settings: { base_offset, step_days,
 *   step_min, step_max, crossover_threshold, launch_at } } → replaces that
 *   counter's platform_settings row (all six fields, validated), one audit
 *   row. The shown number never goes down whatever is saved (SQL).
 */
export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET() {
  const gate = await requireStaff("settings.write", { area: "library" });
  if (!gate.ok) return gate.response;
  try {
    const admin = await createServiceClient();
    const { data, error } = await admin.rpc("library_counter_admin");
    if (error) {
      console.error("[admin/library-counter GET] failed:", error.code, error.message);
      return NextResponse.json(
        { error: "تعذّر قراءة العدّاد — تأكد من تشغيل ملف قاعدة البيانات 20261220_40." },
        { status: 500, headers: NO_STORE },
      );
    }
    return NextResponse.json({ data }, { headers: NO_STORE });
  } catch (err) {
    console.error("[admin/library-counter GET] failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "تعذّر قراءة العدّاد." }, { status: 500, headers: NO_STORE });
  }
}

export async function PATCH(request: NextRequest) {
  const gate = await requireStaff("settings.write", { area: "library" });
  if (!gate.ok) return gate.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "بيانات غير صالحة." }, { status: 400 });
  }
  const counter = (body as { counter?: unknown } | null)?.counter;
  if (counter !== "library" && counter !== "founder") {
    return NextResponse.json({ error: "العدّاد يجب أن يكون المكتبة أو المؤسس." }, { status: 400 });
  }
  const settings = (body as { settings?: unknown }).settings;
  const issue = libraryCounterSettingsIssue(settings);
  if (issue) return NextResponse.json({ error: issue }, { status: 400 });

  const key = LIBRARY_COUNTER_SETTING_KEYS[counter as LibraryCounterName];
  try {
    const admin = await createServiceClient();
    const { data: before } = await admin.from("platform_settings").select("value").eq("key", key).maybeSingle();
    const { error } = await admin
      .from("platform_settings")
      .upsert({ key, value: settings, updated_by: gate.userId, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (error) {
      console.error("[admin/library-counter PATCH] failed:", error.code, error.message);
      return NextResponse.json({ error: "تعذّر الحفظ." }, { status: 500 });
    }
    await logAdminAction({
      actorId: gate.userId,
      action: "library_counter_settings_updated",
      targetType: "platform_setting",
      targetId: key,
      before: before?.value ?? null,
      after: settings,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[admin/library-counter PATCH] failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "تعذّر الحفظ." }, { status: 500 });
  }
}
