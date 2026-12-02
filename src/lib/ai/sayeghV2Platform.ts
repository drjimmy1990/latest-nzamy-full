/**
 * sayeghV2Platform.ts — Sayegh v2 stage D on the platform (owner package v4.5,
 * 1 Dec 2026, file 05 §٢ «المرحلة د»; batch l21, branch staging/sayegh-v2 only):
 *
 *   - `ai_prompts` (20261220_50): the owner's stage texts, edited outside the
 *     workflow and sent inside each run's package (`prompts.<stage>`, and an
 *     optional `models.<stage>`). They are never stored on the run (ai_runs.input)
 *     and never in n8n (successful executions are not saved there).
 *   - `stage_done` on POST /api/v1/ai/callback: each finished stage is kept
 *     server-side (ai_run_stages, service role only — it is the memo BEFORE the
 *     purity gate) and the lawyer's waiting screen gets one Arabic line.
 *   - `sayegh_v2_enabled` (platform_settings, default false): while it is false
 *     the free memo stays manual (service_requests); once true AND the prompts
 *     are loaded, a drafting-work credit pays a sayegh-v2 run through
 *     ai_start_run_with_credit (20261220_51).
 *   - the app-side prompt-leak check (T10): the same bodies that were sent are
 *     looked for in the result; n8n runs the same check first.
 *
 * Pure apart from the two readers, which take the service client and never throw.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const SAYEGH_V2_TOOL = "sayegh-v2";
export const SAYEGH_V2_FLAG_KEY = "sayegh_v2_enabled";

/** ai_prompts.stage — the names n8n reads as `prompts.<stage>` («draft» is the write stage). */
export const AI_PROMPT_STAGES = ["intake", "draft", "extraction", "adversary", "refine", "najiz"] as const;
export type AiPromptStage = (typeof AI_PROMPT_STAGES)[number];
/** A stage text's limits — the table's own (20261220_50); the admin screen (l23) uses them. */
export const PROMPT_BODY_MAX = 400_000;
export const PROMPT_NOTE_MAX = 2000;
/** The stages a free memo cannot run without (intake is opt-in). */
export const REQUIRED_PROMPT_STAGES: readonly AiPromptStage[] = ["draft", "extraction", "adversary", "refine", "najiz"];

/** The stages a `stage_done` may name (n8n/ai/legalDrafterV2.mjs: intake, write, then V2_STAGES). */
export const V2_DONE_STAGES = ["intake", "write", "extraction", "adversary", "refine", "najiz"] as const;
export type V2DoneStage = (typeof V2_DONE_STAGES)[number];

/** The waiting screen's words for each stage — no internal name (zero tech leak). */
export const STAGE_LABEL_AR: Readonly<Record<V2DoneStage, string>> = {
  intake: "التهيئة وقراءة المرفقات",
  write: "الصياغة",
  extraction: "الاستخراج من المكتبة",
  adversary: "الفحص العدائي",
  refine: "التنقيح",
  najiz: "تهيئة نسخة ناجز",
};

/** The largest stage output kept (JSON characters); a bigger one is noted, not stored. */
export const STAGE_OUTPUT_MAX_JSON = 100_000;
/** A model id the package may carry for one stage (the workflow checks it again). */
const MODEL_ID = /^(?:models\/)?[A-Za-z0-9][A-Za-z0-9._-]{1,60}$/;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The stored flag: only JSON true (or the text "true") opens it. */
export function sayeghV2FlagOn(value: unknown): boolean {
  return value === true || value === "true";
}

/** platform_settings.sayegh_v2_enabled; false when absent or unreadable. */
export async function readSayeghV2Enabled(admin: SupabaseClient): Promise<boolean> {
  try {
    const { data, error } = await admin.from("platform_settings").select("value").eq("key", SAYEGH_V2_FLAG_KEY).maybeSingle();
    if (error) return false;
    return sayeghV2FlagOn((data as { value?: unknown } | null)?.value);
  } catch {
    return false;
  }
}

export interface PromptRow {
  stage: unknown;
  version?: unknown;
  body: unknown;
  model?: unknown;
}

export interface PromptPackage {
  prompts: Partial<Record<AiPromptStage, string>>;
  models: Partial<Record<AiPromptStage, string>>;
}

/** The active rows as the package's `prompts` / `models`: the highest version of each known stage. */
export function promptsPackage(rows: readonly PromptRow[] | null | undefined): PromptPackage {
  const best = new Map<AiPromptStage, { version: number; body: string; model: string | null }>();
  for (const r of rows ?? []) {
    if (!isObject(r) || typeof r.stage !== "string" || !(AI_PROMPT_STAGES as readonly string[]).includes(r.stage)) continue;
    const body = typeof r.body === "string" ? r.body.trim() : "";
    if (!body) continue;
    const version = typeof r.version === "number" && Number.isFinite(r.version) ? r.version : 0;
    const model = typeof r.model === "string" && MODEL_ID.test(r.model.trim()) ? r.model.trim() : null;
    const stage = r.stage as AiPromptStage;
    const had = best.get(stage);
    if (!had || version > had.version) best.set(stage, { version, body, model });
  }
  const out: PromptPackage = { prompts: {}, models: {} };
  for (const [stage, v] of best) {
    out.prompts[stage] = v.body;
    if (v.model) out.models[stage] = v.model;
  }
  return out;
}

/** Every stage a free memo needs has an active text. */
export function promptsReady(pkg: PromptPackage): boolean {
  return REQUIRED_PROMPT_STAGES.every((s) => typeof pkg.prompts[s] === "string" && pkg.prompts[s]!.length > 0);
}

/** The active prompt rows of a tool; null when they cannot be read (the table missing included). */
export async function readActivePrompts(admin: SupabaseClient, tool: string): Promise<PromptRow[] | null> {
  try {
    const { data, error } = await admin
      .from("ai_prompts")
      .select("stage, version, body, model")
      .eq("tool", tool)
      .eq("status", "active");
    if (error || !Array.isArray(data)) return null;
    return data as PromptRow[];
  } catch {
    return null;
  }
}

/**
 * Whether the free memo runs on Sayegh v2 now: the flag on AND the owner's
 * texts loaded. Anything else keeps the manual path (service_requests).
 */
export function freeMemoMode(flagOn: boolean, pkg: PromptPackage | null): "auto" | "manual" {
  return flagOn && !!pkg && promptsReady(pkg) ? "auto" : "manual";
}

// ── l23 (owner س١٢, 1 Dec 2026): the owner's own test, super_admin only ─────

/**
 * Is the lawyers' side of Sayegh v2 in this build — a lawyer's drafting-work
 * credit (the founder's works, the LAWYER30 free memo) running the tool while
 * it is still staff-only (runCore staffCreditRun)? NOT YET (owner س١٢: the
 * owner tries v2 alone first and opens it later). While false,
 * platform_settings.sayegh_v2_enabled opens NOTHING to a lawyer through the
 * run path, whatever its value. It moves together with
 * membership/freeMemo.ts FREE_MEMO_AUTO_PATH_BUILT (sayeghV2Gate.test.ts pins
 * both): the batch that builds the lawyers' screens sets both, then the
 * operator turns sayegh_v2_enabled on.
 */
export const SAYEGH_V2_LAWYER_PATH_BUILT = false;

/**
 * Must this admin be the super_admin to run the tool? Owner س١٢: «لحساب المالك
 * super_admin فقط (staff_only)». Every admin passes toolAvailability in the
 * staff and off modes (owner ١٥٦), so for sayegh-v2 the staff role is checked
 * too, until the tool's ai_tools mode is «live» (the owner's public opening):
 * then it is a tool like the others. Non-admins are toolAvailability's.
 */
export function sayeghV2NeedsSuperAdmin(toolId: string, mode: string, isAdmin: boolean): boolean {
  return toolId === SAYEGH_V2_TOOL && isAdmin && mode !== "live";
}

/**
 * platform_staff.staff_role of a user, read with the service client; null when
 * there is no row or it cannot be read (the table missing included) — so the
 * caller of sayeghV2NeedsSuperAdmin refuses (fail closed). Never throws.
 */
export async function readStaffRoleSafe(admin: SupabaseClient, userId: string): Promise<string | null> {
  try {
    const { data, error } = await admin.from("platform_staff").select("staff_role").eq("user_id", userId).maybeSingle();
    if (error) return null;
    const role = (data as { staff_role?: unknown } | null)?.staff_role;
    return typeof role === "string" ? role : null;
  } catch {
    return null;
  }
}

/** The one answer for the run path, the tool-status screen and the /ext quote. */
export async function sayeghV2StaffRefusedWith(
  admin: SupabaseClient,
  toolId: string,
  mode: string,
  isAdmin: boolean,
  userId: string,
): Promise<boolean> {
  if (!sayeghV2NeedsSuperAdmin(toolId, mode, isAdmin)) return false;
  return (await readStaffRoleSafe(admin, userId)) !== "super_admin";
}

// ── T10: the app-side prompt-leak check ─────────────────────────────────────

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Every string inside a value, depth-first. */
function stringsOf(v: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 8) return out;
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) for (const x of v) stringsOf(x, out, depth + 1);
  else if (isObject(v)) for (const x of Object.values(v)) stringsOf(x, out, depth + 1);
  return out;
}

/** The length of a window that counts as a quote of the prompt. */
export const LEAK_WINDOW = 80;

/**
 * True when the result repeats a stage text it was sent: an 80-character window
 * from the start, the middle or the end of any body of 80+ characters, spaces
 * squashed on both sides, anywhere in the result's strings.
 */
export function promptLeakIn(output: unknown, bodies: readonly string[]): boolean {
  const blob = squash(stringsOf(output).join("\n"));
  if (!blob) return false;
  for (const raw of bodies) {
    const b = typeof raw === "string" ? squash(raw) : "";
    if (b.length < LEAK_WINDOW) continue;
    const mid = Math.floor((b.length - LEAK_WINDOW) / 2);
    for (const at of [0, mid, b.length - LEAK_WINDOW]) {
      if (blob.includes(b.slice(at, at + LEAK_WINDOW))) return true;
    }
  }
  return false;
}

// ── stage_done ───────────────────────────────────────────────────────────────

export interface StageDone {
  stage: V2DoneStage;
  skipped: boolean;
  /** The stage's output, when it is small enough to keep; null otherwise. */
  output: unknown;
}

/** A progress post's `stage_done`, checked: a known stage, bounded. Null when absent or malformed. */
export function stageDoneOf(raw: unknown): StageDone | null {
  if (!isObject(raw) || typeof raw.stage !== "string" || !(V2_DONE_STAGES as readonly string[]).includes(raw.stage)) return null;
  const skipped = raw.skipped === true;
  let output: unknown = null;
  if (!skipped && raw.output !== undefined) {
    try {
      const json = JSON.stringify(raw.output);
      output = typeof json === "string" && json.length <= STAGE_OUTPUT_MAX_JSON ? JSON.parse(json) : null;
    } catch {
      output = null;
    }
  }
  return { stage: raw.stage as V2DoneStage, skipped, output };
}

/** The waiting screen's line for a finished (or skipped) stage. */
export function stageDoneLineAr(done: StageDone): string {
  return done.skipped ? `تُجووزت مرحلة: ${STAGE_LABEL_AR[done.stage]}` : `اكتملت مرحلة: ${STAGE_LABEL_AR[done.stage]}`;
}
