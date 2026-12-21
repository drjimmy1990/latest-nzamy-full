/**
 * blankFillCore.ts — GET / PUT /api/v1/ai/runs/<id>/blanks (owner س١٤, batch l23
 * «sayegh»): the blank-fill screen of ONE Sayegh v2 memo, for the run's owner only.
 *
 *   GET  the blanks (sentence, group), the saved values, the filled copy and
 *        whether it is court-ready.
 *   PUT  { values: (string | null)[] } — one per blank, checked here
 *        (memoBlankFill.checkFillValues), the copy filled, court_ready
 *        recomputed, the row stored in ai_run_blank_fills (20261223_50: server
 *        only; its trigger refuses a run that is not this user's succeeded
 *        sayegh-v2 run). The original ai_runs.output is never touched.
 *
 * The run is read with the service client and filtered by user_id here, so
 * someone else's run — or a run he deleted from «سجلّي» — is the same 404 as no
 * run. Never logs a value (they are the client's facts): error codes only.
 *
 * Pure apart from the client it is handed, so `node --test` runs it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkFillValues, fillMemoBlanks, FILL_COPY, listMemoBlanks, outputWithFill, type BlankSlot } from "./memoBlankFill.ts";
import { SAYEGH_V2_TOOL } from "./sayeghV2Platform.ts";

export interface BlankFillReply {
  status: number;
  body: Record<string, unknown>;
}

export interface BlankFillView {
  blanks: BlankSlot[];
  total: number;
  tooMany: boolean;
  values: Array<string | null>;
  left: number;
  courtReady: boolean;
  filled: Record<string, unknown> | null;
  savedAt: string | null;
  migrationMissing?: true;
}

export const BLANK_FILL_COPY = {
  notFound: "غير موجود",
  notReady: "لا تُعبّأ الفراغات إلا بعد اكتمال المذكرة",
  noBlanks: "لا فراغات في هذه المذكرة",
  unavailable: "تعذّر حفظ القيم الآن — حاول بعد قليل",
  loadFailed: "تعذّر تحميل الفراغات — حاول بعد قليل",
  migration: "تعبئة الفراغات غير متاحة بعد على هذه المنصة",
  badBody: "طلب غير صالح",
} as const;

const MISSING_TABLE = new Set(["42P01", "PGRST205"]);
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isMissingHidden = (e: { code?: string | null; message?: string | null } | null) =>
  !!e && (e.code === "42703" || e.code === "PGRST204") && /user_hidden_at/.test(e.message ?? "user_hidden_at");

interface FillRow {
  fill_values: unknown;
  filled: unknown;
  blanks_total: number;
  blanks_left: number;
  court_ready: boolean;
  updated_at: string | null;
}

/** The caller's own succeeded Sayegh v2 memo, or the reply that refuses. */
async function ownV2Memo(admin: SupabaseClient, userId: string, runId: string): Promise<{ output: Record<string, unknown> } | BlankFillReply> {
  const read = (hidden: boolean) => {
    const q = admin.from("ai_runs").select(hidden ? "id, tool, status, output, user_hidden_at" : "id, tool, status, output").eq("id", runId).eq("user_id", userId);
    return q.maybeSingle();
  };
  let { data, error } = await read(true);
  if (error && isMissingHidden(error)) ({ data, error } = await read(false));
  if (error) {
    console.error("[ai/runs/:id/blanks] run read failed:", error.code);
    return { status: 503, body: { error: BLANK_FILL_COPY.loadFailed } };
  }
  const run = data as { tool?: unknown; status?: unknown; output?: unknown; user_hidden_at?: unknown } | null;
  if (!run || run.user_hidden_at || run.tool !== SAYEGH_V2_TOOL) return { status: 404, body: { error: BLANK_FILL_COPY.notFound } };
  if (run.status !== "succeeded" || !isObject(run.output) || run.output.pipeline !== "v2") {
    return { status: 409, body: { error: BLANK_FILL_COPY.notReady, code: "not_ready" } };
  }
  return { output: run.output };
}

async function readFill(admin: SupabaseClient, runId: string, userId: string): Promise<{ row: FillRow | null; missing: boolean; failed: boolean }> {
  const { data, error } = await admin
    .from("ai_run_blank_fills")
    .select("fill_values, filled, blanks_total, blanks_left, court_ready, updated_at")
    .eq("run_id", runId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    if (MISSING_TABLE.has(error.code ?? "")) return { row: null, missing: true, failed: false };
    console.error("[ai/runs/:id/blanks] fill read failed:", error.code);
    return { row: null, missing: false, failed: true };
  }
  return { row: (data as FillRow | null) ?? null, missing: false, failed: false };
}

function viewOf(output: Record<string, unknown>, row: FillRow | null): BlankFillView {
  const { slots, total, tooMany } = listMemoBlanks(output);
  const stored = row && Array.isArray(row.fill_values) && row.fill_values.length === total && row.blanks_total === total ? row : null;
  const values: Array<string | null> = stored
    ? (stored.fill_values as unknown[]).map((v) => (typeof v === "string" ? v : null))
    : Array.from({ length: tooMany ? 0 : total }, () => null);
  return {
    blanks: slots,
    total,
    tooMany,
    values,
    left: stored ? stored.blanks_left : total,
    courtReady: stored ? stored.court_ready === true : total === 0,
    filled: stored && isObject(stored.filled) ? stored.filled : null,
    savedAt: stored?.updated_at ?? null,
  };
}

/** A user's runs with each memo as he filled its blanks; null when his values could not be read. */
export async function withBlankFills<T extends { id?: unknown; output: unknown }>(admin: SupabaseClient, userId: string, runs: readonly T[]): Promise<T[] | null> {
  const { data, error } = await admin.from("ai_run_blank_fills").select("run_id, filled").eq("user_id", userId).in("run_id", runs.map((r) => r.id));
  if (error) {
    if (MISSING_TABLE.has(error.code ?? "")) return [...runs];
    console.error("[ai] blank fills read failed:", error.code);
    return null;
  }
  const fills = (Array.isArray(data) ? data : []) as Array<{ run_id: unknown; filled: unknown }>;
  return runs.map((r) => ({ ...r, output: outputWithFill(r.output, fills.find((f) => f.run_id === r.id)) }));
}

export async function blankFillGetWith(admin: SupabaseClient, userId: string, runId: string): Promise<BlankFillReply> {
  const memo = await ownV2Memo(admin, userId, runId);
  if ("status" in memo) return memo;
  const fill = await readFill(admin, runId, userId);
  if (fill.failed) return { status: 503, body: { error: BLANK_FILL_COPY.loadFailed } };
  const view = viewOf(memo.output, fill.row);
  return { status: 200, body: { ...view, ...(fill.missing ? { migrationMissing: true } : {}) } };
}

export async function blankFillPutWith(admin: SupabaseClient, userId: string, runId: string, body: unknown): Promise<BlankFillReply> {
  if (!isObject(body)) return { status: 400, body: { error: BLANK_FILL_COPY.badBody } };
  const memo = await ownV2Memo(admin, userId, runId);
  if ("status" in memo) return memo;
  const { total, tooMany } = listMemoBlanks(memo.output);
  if (tooMany) return { status: 422, body: { error: FILL_COPY.tooMany, code: "too_many_blanks" } };
  if (total === 0) return { status: 409, body: { error: BLANK_FILL_COPY.noBlanks, code: "no_blanks" } };
  const checked = checkFillValues(body.values, total);
  if (!checked.ok) return { status: 422, body: { error: checked.error, code: "invalid_value", index: checked.index } };

  const fill = fillMemoBlanks(memo.output, checked.values);
  const { data, error } = await admin
    .from("ai_run_blank_fills")
    .upsert(
      {
        run_id: runId,
        user_id: userId,
        fill_values: checked.values,
        filled: fill.filled,
        blanks_total: total,
        blanks_left: fill.left,
        court_ready: fill.court_ready,
      },
      { onConflict: "run_id" },
    )
    .select("fill_values, filled, blanks_total, blanks_left, court_ready, updated_at")
    .maybeSingle();
  if (error) {
    if (MISSING_TABLE.has(error.code ?? "")) return { status: 503, body: { error: BLANK_FILL_COPY.migration, code: "migration_missing" } };
    // the trigger's refusal (not this user's succeeded sayegh-v2 run) is the same 404
    if (/blank_fill_/.test(error.message ?? "")) return { status: 404, body: { error: BLANK_FILL_COPY.notFound } };
    console.error("[ai/runs/:id/blanks] save failed:", error.code);
    return { status: 503, body: { error: BLANK_FILL_COPY.unavailable } };
  }
  const row: FillRow = (data as FillRow | null) ?? {
    fill_values: checked.values,
    filled: fill.filled,
    blanks_total: total,
    blanks_left: fill.left,
    court_ready: fill.court_ready,
    updated_at: null,
  };
  return { status: 200, body: { ...viewOf(memo.output, row) } };
}
