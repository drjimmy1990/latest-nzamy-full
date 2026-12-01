import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { healthzUrl, integrationReport, type PingState } from "@/lib/ai/integrationStatus";

/**
 * GET /api/v1/admin/integrations/status[?ping=1] — «حالة الربط» (owner
 * package v4.5, file 02 §3 step 4; batch l21). Super admin only
 * (settings.write). Green / red per link — booleans and variable NAMES only,
 * never a value, URL or host — plus the time the last AI job result came back
 * (ai_runs.finished_at of the newest succeeded job) and points_enforcement.
 * With ?ping=1 it asks the AI workflow server's own GET /healthz on the origin
 * of N8N_AI_BASE_URL (4 s) — no workflow or webhook of ours is called.
 */
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" } as const;

async function ping(): Promise<PingState> {
  const url = healthzUrl(process.env.N8N_AI_BASE_URL);
  if (!url) return "not_configured";
  try {
    const res = await fetch(url, { method: "GET", cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(4000) });
    await res.body?.cancel().catch(() => {});
    return res.ok ? "ok" : "unreachable";
  } catch {
    return "unreachable";
  }
}

export async function GET(request: Request) {
  const gate = await requireStaff("settings.write");
  if (!gate.ok) return gate.response;

  const wantPing = new URL(request.url).searchParams.get("ping") === "1";
  let lastCallbackAt: string | null = null;
  let pointsEnforcement: boolean | null = null;
  try {
    const admin = await createServiceClient();
    const [runs, setting] = await Promise.all([
      admin.from("ai_runs").select("finished_at").eq("class", "job").eq("status", "succeeded")
        .not("finished_at", "is", null).order("finished_at", { ascending: false }).limit(1),
      admin.from("platform_settings").select("value").eq("key", "points_enforcement").maybeSingle(),
    ]);
    if (!runs.error) {
      const at = (runs.data?.[0] as { finished_at?: unknown } | undefined)?.finished_at;
      lastCallbackAt = typeof at === "string" ? at : null;
    }
    if (!setting.error) pointsEnforcement = (setting.data as { value?: unknown } | null)?.value === true;
  } catch {
    // the env half of the report still answers; the DB facts stay unknown
  }

  const report = integrationReport(process.env, {
    lastCallbackAt,
    pointsEnforcement,
    ping: wantPing ? await ping() : "not_checked",
  });
  return NextResponse.json(report, { headers: NO_STORE });
}
