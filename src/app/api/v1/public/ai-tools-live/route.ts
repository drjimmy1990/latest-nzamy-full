import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { readAiToolsSetting } from "@/lib/ai/runCore";
import { aiToolsLiveFrom } from "@/lib/ai/aiToolsLive";
import { PRICED_AI_TOOL_IDS } from "@/lib/ai/toolPointsDisplay";

/**
 * GET /api/v1/public/ai-tools-live — which priced AI tools customers can run
 * now: `{ live: { "<tool>": boolean } }`, true only when the tool's effective
 * mode is "live" (W-08 follow-up, owner package 12-10: «لا تُباع ميزة «قريباً»»).
 * The /pricing price list labels a contract row «قريباً» while it is false.
 *
 * The run path's own reading: platform_settings.ai_tools (readAiToolsSetting)
 * merged with the registry defaults (resolveToolRuntime, in aiToolsLive.ts).
 * The same for every visitor and nothing private (what the price list shows),
 * rebuilt every 5 minutes like the other public routes. FAILS CLOSED: no env
 * (a build without the key) or a failed read is the registry defaults, which
 * are never "live".
 */
export const dynamic = "force-static";
export const revalidate = 300;

export async function GET() {
  let setting: unknown = null;
  try {
    setting = await readAiToolsSetting(await createServiceClient());
  } catch {
    setting = null;
  }
  return NextResponse.json(
    { live: aiToolsLiveFrom(setting, PRICED_AI_TOOL_IDS) },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}
