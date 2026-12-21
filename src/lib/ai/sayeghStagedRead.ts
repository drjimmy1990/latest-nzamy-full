/**
 * sayeghStagedRead.ts — one memo of «الصائغ المرحلي» as its page opens it, days later or
 * after a reload: each stage's current result, what the lawyer had approved for it, the texts
 * the memo stands on, and the stage still at work. Behind GET /api/v1/ai/drafter-stages/<id>.
 *
 * The session's own id filters every read, so another's memo is 404, as is one deleted from
 * the history. Never throws.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { SAYEGH_V2_TOOL } from "./sayeghV2Platform.ts";
import type { SealedText } from "./sealedTexts.ts";
import {
  approvedDefenses, currentRuns, decidedIn, STAGE_REPEATS_MAX, STAGED_RUNS_MAX, STAGED_STAGES, stagedRuns,
  type PriorRun, type StagedStage,
} from "./sayeghStaged.ts";

export const STAGED_READ_COPY = {
  notFound: "غير موجود",
  loadFailed: "تعذّر تحميل مراحل المذكرة — حاول بعد قليل",
} as const;

type Fields = Record<string, unknown>;
export interface StagedMemo {
  conversationId: string;
  stages: Partial<Record<StagedStage, { runId: string; output: Fields; citations: unknown[] }>>;
  /** How many times each stage may still be written. */
  left: Record<StagedStage, number>;
  running: { runId: string; stage: StagedStage } | null;
  /** What he approved, by the screen he approved it on. */
  approved: { case: Fields; analysis?: Fields; write?: Fields; adversary?: Fields; refine?: Fields };
  /** The approved search's texts. */
  sources: Array<{ sid: string; kind: string; id: string; title: string; url: string; status?: string; text: string }>;
}
export interface StagedMemoReply {
  status: number;
  body: StagedMemo | { error: string };
}

const list = (v: unknown): Fields[] => (Array.isArray(v) ? v : []);

/** `seal` signs a library text again, so he can approve it once more (sealedTexts.ts). */
export async function stagedMemoWith(
  admin: SupabaseClient, userId: string, conversationId: string, seal: (text: SealedText) => string | null,
): Promise<StagedMemoReply> {
  const failed = (code: unknown): StagedMemoReply => {
    console.error("[ai/drafter-stages] read failed:", code);
    return { status: 503, body: { error: STAGED_READ_COPY.loadFailed } };
  };
  try {
    const read = await admin
      .from("ai_runs")
      .select("id, status, input, output, citations")
      .eq("user_id", userId)
      .eq("tool", SAYEGH_V2_TOOL)
      .eq("conversation_id", conversationId)
      .in("status", ["running", "succeeded"])
      .order("created_at", { ascending: true })
      .limit(STAGED_RUNS_MAX);
    if (read.error) return failed(read.error.code);
    const stored = (Array.isArray(read.data) ? read.data : []) as Array<PriorRun & { citations?: unknown }>;
    const runs = stagedRuns(stored);
    if (runs.length === 0) return { status: 404, body: { error: STAGED_READ_COPY.notFound } };
    const now = currentRuns(runs);
    const working = runs.find((r) => r.status === "running");

    let sources: StagedMemo["sources"] = [];
    if (now.sources) {
      const kept = await admin.from("ai_runs").select("source_ids").eq("id", now.sources.id).eq("user_id", userId).maybeSingle();
      if (kept.error) return failed(kept.error.code);
      const map = (kept.data as { source_ids?: Record<string, Fields> } | null)?.source_ids ?? {};
      sources = Object.entries(map).map(([sid, { given, ...ref }]) => ({ sid, ...ref, text: String((given as Fields | undefined)?.text ?? "") }) as StagedMemo["sources"][number]);
    }
    const adversary = now.adversary && decidedIn(now.adversary);
    return {
      status: 200,
      body: {
        conversationId,
        stages: Object.fromEntries(STAGED_STAGES.flatMap((stage) => {
          const run = now[stage];
          const citations = stored.find((r) => r.id === run?.id)?.citations;
          return run ? [[stage, { runId: run.id, output: run.output, citations: Array.isArray(citations) ? citations : [] }]] : [];
        })),
        left: Object.fromEntries(STAGED_STAGES.map((stage) => [stage, Math.max(0, STAGE_REPEATS_MAX - runs.filter((r) => r.stage === stage).length)])) as StagedMemo["left"],
        running: working ? { runId: working.id, stage: working.stage } : null,
        approved: {
          case: decidedIn({ ...(now.issues ?? now.intake ?? runs[0]) }),
          ...(now.sources ? { analysis: { issues: now.sources.input.issues, defenses: approvedDefenses(now.sources.input), requests: now.sources.input.requests } } : {}),
          ...(now.write ? { write: decidedIn(now.write) } : {}),
          ...(adversary ? { adversary: { ...adversary, library_texts: list(adversary.library_texts).map((t) => ({ ...t, token: seal(t as unknown as SealedText) })) } } : {}),
          ...(now.refine ? { refine: decidedIn(now.refine) } : {}),
        },
        sources,
      },
    };
  } catch (err) {
    return failed((err as { name?: string } | null)?.name ?? "error");
  }
}
