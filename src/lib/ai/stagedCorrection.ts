/**
 * stagedCorrection.ts — a second try for a stage of «الصائغ المرحلي» whose only fault is a reference the
 * library does not confirm (23 Dec 2026): one wrong name of a bylaw threw a whole refined memo away.
 *
 * The stage is sent its own answer and the reference, as when the lawyer asks for it again with a comment
 * (sayeghStaged.ts), inside the same run: same texts, same case, same deadline, nothing charged. The second
 * answer goes through the same checks, and one more wrong reference refuses the run as before.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { withBlankFills } from "./blankFillCore.ts";
import { readCarried, sentTexts } from "./carriedSources.ts";
import type { N8nCall, N8nOutcome } from "./n8nClient.ts";
import { isStagedInput, STAGED_RUNS_MAX, stagedAnswer, stagedCarry, stagedPrior, withinSources, type PriorRun } from "./sayeghStaged.ts";
import { promptsPackage, readActivePrompts, SAYEGH_V2_TOOL } from "./sayeghV2Platform.ts";
import { todayLine } from "./todayLine.ts";

/** A refined memo takes about a minute and a half; with less than this left the run is refused at once. */
export const CORRECTION_MIN_MS = 4 * 60_000;

/** The line on the lawyer's waiting screen. */
export const CORRECTION_LABEL_AR = "إحالة لم نجدها في المكتبة: نعيد كتابتها ثم نتحقق منها مرة أخرى";

export interface CorrectionDeps {
  callbackUrl: string;
  n8n: (call: Pick<N8nCall, "path" | "mode" | "body" | "timeoutMs">) => Promise<N8nOutcome>;
  now?: () => Date;
}

export interface CorrectedRun {
  id: string;
  user_id: string;
  conversation_id?: unknown;
  deadline_at?: unknown;
  source_ids: unknown;
  usage?: unknown;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** What the stage is asked to put right, in the words of a comment on it. */
export const correctionText = (refs: readonly string[]): string =>
  `لم نجد في المكتبة الإحالات الآتية كما كُتبت في نسختك السابقة: ${refs.join("؛ ")}. صحّح كل إحالة منها باسم النظام أو اللائحة ورقم المادة كما وردا في المصادر أو في ملف القضية، فإن لم ترد فيهما فاحذفها. لا تغيّر غيرها، ولا تذكر هذا التصحيح في النص ولا في الملاحظات`;

/**
 * «sent»: the run goes on and its next answer is the corrected one. «stale»: this answer was dealt with already
 * (n8n may deliver one twice). «no»: refuse the run as it stands.
 */
export async function sendCorrection(
  admin: SupabaseClient,
  deps: CorrectionDeps,
  spec: { id: string; n8nPath: string; class: string; tier: string },
  run: CorrectedRun,
  input: Record<string, unknown>,
  refused: { answer: unknown; output: Record<string, unknown>; refs: readonly string[]; usage: Record<string, unknown> | null; model: string },
): Promise<"sent" | "stale" | "no"> {
  // The reading stage has the files to read, which are sent once.
  if (spec.id !== SAYEGH_V2_TOOL || !isStagedInput(input) || input.stage === "intake" || refused.refs.length === 0) return "no";
  const mark = createHash("sha256").update(JSON.stringify(refused.answer) ?? "").digest("hex").slice(0, 16);
  const corrected = isObject(run.usage) ? run.usage.corrected : undefined;
  if (corrected !== undefined) return corrected === mark ? "stale" : "no";
  const now = deps.now?.() ?? new Date();
  if (!deps.callbackUrl || !(Date.parse(String(run.deadline_at ?? "")) - now.getTime() >= CORRECTION_MIN_MS)) return "no";
  const answer = stagedAnswer(input.stage, refused.output);
  // The list of what the refining changed is the lawyer's to read: sent too, or the corrected answer writes a shorter one.
  const notes = isObject(refused.output.lawyer_notes) ? refused.output.lawyer_notes.refine : null;
  const previous = answer && input.stage === "refine" && isObject(notes) ? { ...answer, changes: notes.changes } : answer;
  if (!previous || typeof run.conversation_id !== "string") return "no";
  try {
    // A stage that searched keeps its texts; one written from the approved texts reads them where they are kept.
    const plan = stagedCarry(input);
    const [sources, read, prompts] = await Promise.all([
      plan && !plan.search ? readCarried(admin, run.user_id, plan).then((sent) => sent?.sources ?? null) : sentTexts(run.source_ids),
      admin.from("ai_runs").select("id, input, output, status").eq("user_id", run.user_id).eq("tool", spec.id)
        .eq("conversation_id", run.conversation_id).in("status", ["succeeded"]).order("created_at", { ascending: true }).limit(STAGED_RUNS_MAX),
      readActivePrompts(admin, SAYEGH_V2_TOOL),
    ]);
    if (!sources || read.error) return "no";
    const rows = await withBlankFills(admin, run.user_id, (read.data ?? []) as unknown as (PriorRun & { id: unknown })[]);
    if (!rows) return "no";
    // Whoever writes the mark sends it; the sweeper refunds the run if it never comes back.
    const claimed = await admin.from("ai_runs").update({ usage: { ...refused.usage, corrected: mark } })
      .eq("id", run.id).eq("status", "running").is("usage->>corrected", null).select("id");
    if (claimed.error) return "no";
    if (!Array.isArray(claimed.data) || claimed.data.length === 0) return "stale";
    const extras = promptsPackage(prompts ?? []);
    const comment = typeof input.feedback === "string" && input.feedback ? `${input.feedback}\n` : "";
    const outcome = await deps.n8n({
      path: spec.n8nPath,
      mode: "async",
      timeoutMs: 20_000,
      body: {
        v: 1, run_id: run.id, tool: spec.id, variant: null, class: spec.class, model_tier: spec.tier, model: refused.model, locale: "ar",
        input: { ...input, feedback: comment + correctionText(refused.refs) },
        sources, case: null, history: [], files: [],
        respond: { mode: "async", callback_url: deps.callbackUrl },
        deadline_at: String(run.deadline_at),
        today: todayLine(now),
        prior: withinSources({ ...stagedPrior(input, rows), previous }, new Set(sources.map((s) => s.sid))),
        ...(Object.keys(extras.prompts).length ? { prompts: extras.prompts } : {}),
        ...(Object.keys(extras.models).length ? { models: extras.models } : {}),
      },
    });
    if (outcome.kind === "accepted") return "sent";
    console.error("[ai] a correction was not taken for", run.id, outcome.kind);
  } catch (err) {
    console.error("[ai] sending a correction threw for", run.id, (err as { name?: string } | null)?.name ?? "error");
  }
  return "no";
}
