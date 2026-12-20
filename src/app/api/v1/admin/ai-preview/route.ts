import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { PROMPTS_COPY } from "@/lib/ai/aiPromptsAdmin";
import { AI_TOOLS } from "@/lib/ai/tools";
import { previewRows, previewSettingKeys, type PreviewRun } from "@/lib/ai/adminToolPreview";

/**
 * GET /api/v1/admin/ai-preview — «معاينة الورك فلوز والأدوات» (owner v10,
 * 19 Dec 2026, OWN19-01): every tool of the registry with its stored mode,
 * daily limit, who may run it, price rule and last run. Read only: nothing is
 * started here.
 *
 * The super_admin alone, by the stage-texts page's check (/api/v1/admin/
 * ai-prompts): requireStaff("settings.write") AND the role itself.
 *
 * A failed settings read is 503, never the defaults shown as if saved (R7-1).
 * Each tool's last run is its state and time only: not who ran it nor what he
 * wrote. Unreadable runs leave the rows and say so (runsUnknown).
 */

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET() {
  const gate = await requireStaff("settings.write");
  if (!gate.ok) return gate.response;
  if (gate.role !== "super_admin") {
    return NextResponse.json({ error: PROMPTS_COPY.superAdminOnly, code: "forbidden_for_role" }, { status: 403, headers: NO_STORE });
  }

  try {
    const admin = await createServiceClient();
    const { data: settings, error } = await admin.from("platform_settings").select("key, value").in("key", previewSettingKeys());
    if (error) {
      console.error("[admin/ai-preview] settings read failed:", error.code);
      return NextResponse.json({ error: "تعذّرت قراءة إعدادات الأدوات الآن. أعد المحاولة بعد قليل." }, { status: 503, headers: NO_STORE });
    }
    const byKey = new Map((settings ?? []).map((s: { key: string; value: unknown }) => [s.key, s.value]));

    const runs = new Map<string, PreviewRun>();
    let runsUnknown = false;
    await Promise.all(
      Object.keys(AI_TOOLS).map(async (tool) => {
        const last = await admin
          .from("ai_runs")
          .select("status, error_code, created_at")
          .eq("tool", tool)
          .order("created_at", { ascending: false })
          .limit(1);
        if (last.error) {
          runsUnknown = true;
          console.error("[admin/ai-preview] last run read failed:", tool, last.error.code);
          return;
        }
        const row = (last.data ?? [])[0] as PreviewRun | undefined;
        if (row) runs.set(tool, row);
      }),
    );

    return NextResponse.json(
      { tools: previewRows(byKey, runs), charging: byKey.get("points_enforcement") === true, runsUnknown },
      { headers: NO_STORE },
    );
  } catch (err) {
    console.error("[admin/ai-preview] threw:", err instanceof Error ? err.name : "unknown");
    return NextResponse.json({ error: "تعذّر تحميل قائمة الأدوات" }, { status: 503, headers: NO_STORE });
  }
}
