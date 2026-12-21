/**
 * sayeghV2StagesCore.ts — the reader behind GET /api/v1/ai/runs/<id>/stages
 * (owner 20 Dec 2026, release T1): each stage of one integrated-drafter run, for
 * the run's owner only (the session's own id filters the run, so anyone else's
 * run is 404, as /blanks).
 *
 *   - any state: a running run answers the stages so far, a failed one the
 *     stages it reached (the owner judges where it stopped);
 *   - the rows are read with the service client (ai_run_stages has no policy);
 *     a platform without the table answers the notes only;
 *   - the super_admin also reads which stage texts are loaded NOW (ai_prompts):
 *     a note about today, never a claim about which texts an older run used.
 *
 * Never throws; every failure is a 503 with an Arabic line.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { AI_PROMPT_STAGES, promptsPackage, readActivePrompts, readStaffRoleSafe, SAYEGH_V2_TOOL, STAGE_LABEL_AR, type AiPromptStage } from "./sayeghV2Platform.ts";
import { sayeghV2StagesView, type StageRow, type StagesView } from "./sayeghV2Stages.ts";

export const STAGES_COPY = {
  notFound: "غير موجود",
  loadFailed: "تعذّر تحميل مراحل الصياغة — حاول بعد قليل",
  allTemp: "تعمل المراحل الآن بنصوص المنصة المؤقتة؛ لم تُحمَّل نصوصكم بعد.",
} as const;

export interface StagesReply {
  status: number;
  body: (StagesView & { running: boolean; textsNote?: string }) | { error: string };
}

const isMissingHidden = (e: { code?: string | null; message?: string | null } | null) =>
  !!e && (e.code === "42703" || e.code === "PGRST204") && /user_hidden_at/.test(e.message ?? "user_hidden_at");
const MISSING_TABLE = new Set(["42P01", "PGRST205"]);

/** ai_prompts.stage «draft» is the write stage on the screen. */
const PROMPT_STAGE_LABEL = (s: AiPromptStage) => STAGE_LABEL_AR[s === "draft" ? "write" : s];

function textsNoteOf(loaded: readonly AiPromptStage[]): string {
  if (!loaded.length) return STAGES_COPY.allTemp;
  const ordered = AI_PROMPT_STAGES.filter((s) => loaded.includes(s)).map(PROMPT_STAGE_LABEL);
  return loaded.length === AI_PROMPT_STAGES.length
    ? `نصوصكم محمّلة الآن لكل المراحل: ${ordered.join("، ")}.`
    : `نصوصكم محمّلة الآن لمراحل: ${ordered.join("، ")}. وبقية المراحل تعمل بنصوص المنصة المؤقتة.`;
}

export async function stagesGetWith(admin: SupabaseClient, userId: string, runId: string): Promise<StagesReply> {
  try {
    const read = (hidden: boolean) =>
      admin
        .from("ai_runs")
        .select(hidden ? "id, tool, status, output, user_hidden_at" : "id, tool, status, output")
        .eq("id", runId)
        .eq("user_id", userId)
        .maybeSingle();
    let { data, error } = await read(true);
    if (error && isMissingHidden(error)) ({ data, error } = await read(false));
    if (error) {
      console.error("[ai/runs/:id/stages] run read failed:", error.code);
      return { status: 503, body: { error: STAGES_COPY.loadFailed } };
    }
    const run = data as { tool?: unknown; status?: unknown; output?: unknown; user_hidden_at?: unknown } | null;
    if (!run || run.user_hidden_at || run.tool !== SAYEGH_V2_TOOL) return { status: 404, body: { error: STAGES_COPY.notFound } };

    const stages = await admin.from("ai_run_stages").select("stage, skipped, output").eq("run_id", runId);
    if (stages.error && !MISSING_TABLE.has(stages.error.code ?? "")) {
      console.error("[ai/runs/:id/stages] stages read failed:", stages.error.code);
      return { status: 503, body: { error: STAGES_COPY.loadFailed } };
    }
    // A held run ("review", retired) keeps its output from its owner on GET /runs/<id>; its stages too.
    const held = run.status === "review";
    const rows = (held || stages.error || !Array.isArray(stages.data) ? [] : stages.data) as StageRow[];

    const prompts = await readActivePrompts(admin, SAYEGH_V2_TOOL);
    const pkg = promptsPackage(prompts);
    const view = sayeghV2StagesView(rows, run.status === "succeeded" ? run.output : null, { bodies: Object.values(pkg.prompts) as string[] });
    const superAdmin = (await readStaffRoleSafe(admin, userId)) === "super_admin";
    return {
      status: 200,
      body: {
        ...view,
        running: run.status === "running",
        ...(superAdmin ? { textsNote: textsNoteOf(Object.keys(pkg.prompts) as AiPromptStage[]) } : {}),
      },
    };
  } catch (err) {
    console.error("[ai/runs/:id/stages] threw:", (err as { name?: string } | null)?.name ?? "error");
    return { status: 503, body: { error: STAGES_COPY.loadFailed } };
  }
}
