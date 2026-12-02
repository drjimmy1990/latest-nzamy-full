/**
 * aiPromptsAdmin.ts — «نصوص المراحل» of الصائغ القانوني in the admin panel
 * (owner س١٢, 1 Dec 2026, batch l23 «sayegh»): «إتاحة تعديل وتجربة نصوص المراحل
 * الخمس (ai_prompts) من لوحة الإدارة».
 *
 * The super_admin alone (the routes: requireStaff("settings.write") AND role
 * super_admin) lists the versions of each stage, adds a version (optionally
 * active at once), activates one (the stage's previous active text is retired
 * in the same SQL transaction — ai_prompt_add / ai_prompt_set_status,
 * 20261223_50) or retires one, and sees which stages are ready.
 *
 * The texts are secret: they are read and written with the service role only,
 * returned to the super_admin's screen only, never logged, and the audit row
 * carries the stage, version, length and a short SHA-256 prefix — never the text.
 *
 * Pure apart from the client it is handed (and node:crypto), so `node --test` runs it.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  AI_PROMPT_STAGES,
  PROMPT_BODY_MAX,
  PROMPT_NOTE_MAX,
  REQUIRED_PROMPT_STAGES,
  SAYEGH_V2_FLAG_KEY,
  SAYEGH_V2_LAWYER_PATH_BUILT,
  SAYEGH_V2_TOOL,
  sayeghV2FlagOn,
  type AiPromptStage,
} from "./sayeghV2Platform.ts";

/** The tools whose stage texts this screen edits. */
export const AI_PROMPT_TOOLS: readonly string[] = [SAYEGH_V2_TOOL];
/** The same limits as the table (20261220_50), kept in the client-safe module. */
export { PROMPT_BODY_MAX, PROMPT_NOTE_MAX };
const MODEL_ID = /^(?:models\/)?[A-Za-z0-9][A-Za-z0-9._-]{1,60}$/;

/** The stage's name on the screen (the owner's words). */
export const PROMPT_STAGE_LABEL_AR: Readonly<Record<AiPromptStage, string>> = {
  intake: "التهيئة وقراءة المرفقات (اختيارية)",
  draft: "الصياغة",
  extraction: "الاستخراج من المكتبة",
  adversary: "الفحص العدائي",
  refine: "التنقيح",
  najiz: "تهيئة نسخة ناجز",
};

export const PROMPTS_COPY = {
  superAdminOnly: "هذه الشاشة للمشرف الرئيسي وحده",
  tool: "أداة غير معروفة",
  stage: "اختر المرحلة",
  body: `اكتب نص المرحلة (حتى ${PROMPT_BODY_MAX.toLocaleString("ar-SA")} حرف)`,
  note: `الملاحظة أطول من ${PROMPT_NOTE_MAX.toLocaleString("ar-SA")} حرف`,
  model: "اسم النموذج غير صالح — اتركه فارغاً لاستعمال النموذج المعتاد",
  status: "الحالة المطلوبة غير صالحة",
  notFound: "لم يُعثر على هذا النص",
  unavailable: "تعذّر تنفيذ الطلب الآن — حاول بعد قليل",
  migration: "شغّل ملف قاعدة البيانات الخاص بنصوص المراحل أولاً",
} as const;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export interface PromptAddInput {
  tool: string;
  stage: AiPromptStage;
  body: string;
  note: string | null;
  model: string | null;
  activate: boolean;
}

/** A new version's fields, checked as the SQL checks them (it checks again). */
export function checkPromptAdd(raw: unknown): { ok: true; value: PromptAddInput } | { ok: false; error: string } {
  if (!isObject(raw)) return { ok: false, error: PROMPTS_COPY.body };
  const tool = raw.tool === undefined ? SAYEGH_V2_TOOL : raw.tool;
  if (typeof tool !== "string" || !AI_PROMPT_TOOLS.includes(tool)) return { ok: false, error: PROMPTS_COPY.tool };
  if (typeof raw.stage !== "string" || !(AI_PROMPT_STAGES as readonly string[]).includes(raw.stage)) return { ok: false, error: PROMPTS_COPY.stage };
  if (typeof raw.body !== "string" || raw.body.trim() === "" || raw.body.length > PROMPT_BODY_MAX) return { ok: false, error: PROMPTS_COPY.body };
  let note: string | null = null;
  if (raw.note !== undefined && raw.note !== null) {
    if (typeof raw.note !== "string" || raw.note.length > PROMPT_NOTE_MAX) return { ok: false, error: PROMPTS_COPY.note };
    note = raw.note.trim() || null;
  }
  let model: string | null = null;
  if (raw.model !== undefined && raw.model !== null && raw.model !== "") {
    if (typeof raw.model !== "string" || !MODEL_ID.test(raw.model.trim())) return { ok: false, error: PROMPTS_COPY.model };
    model = raw.model.trim();
  }
  return { ok: true, value: { tool, stage: raw.stage as AiPromptStage, body: raw.body, note, model, activate: raw.activate === true } };
}

/** The audit row's metadata: never the text — its stage, version, length and a short hash. */
export function promptAuditMeta(row: { tool: string; stage: string; version?: unknown; body?: string | null }, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const body = typeof row.body === "string" ? row.body : null;
  return {
    tool: row.tool,
    stage: row.stage,
    ...(typeof row.version === "number" ? { version: row.version } : {}),
    ...(body !== null ? { chars: body.length, sha256_12: createHash("sha256").update(body, "utf8").digest("hex").slice(0, 12) } : {}),
    ...extra,
  };
}

export interface PromptVersion {
  id: string;
  version: number;
  status: "draft" | "active" | "retired";
  note: string | null;
  model: string | null;
  chars: number;
  body: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface PromptStageView {
  stage: AiPromptStage;
  label: string;
  required: boolean;
  active: { id: string; version: number; chars: number } | null;
  versions: PromptVersion[];
}

export interface PromptsOverview {
  tool: string;
  stages: PromptStageView[];
  /** Every required stage has an active text. */
  ready: boolean;
  missing: AiPromptStage[];
  /** The tool's ai_tools mode: «staff» (the super_admin alone) until the owner opens it. */
  toolMode: string;
  /** platform_settings.sayegh_v2_enabled — the lawyers' switch; must stay false in this build. */
  lawyerSwitchOn: boolean;
  lawyerPathBuilt: boolean;
}

interface Row {
  id: unknown;
  stage: unknown;
  version: unknown;
  status: unknown;
  note: unknown;
  model: unknown;
  body: unknown;
  created_at: unknown;
  updated_at: unknown;
}

/** The screen's view of the stored rows (pure). */
export function promptsOverviewOf(tool: string, rows: readonly Row[], toolMode: string, lawyerSwitchOn: boolean): PromptsOverview {
  const stages: PromptStageView[] = AI_PROMPT_STAGES.map((stage) => {
    const versions: PromptVersion[] = rows
      .filter((r) => r.stage === stage && typeof r.id === "string" && typeof r.version === "number" && typeof r.body === "string")
      .map((r) => ({
        id: r.id as string,
        version: r.version as number,
        status: (r.status === "active" || r.status === "retired" ? r.status : "draft") as PromptVersion["status"],
        note: typeof r.note === "string" ? r.note : null,
        model: typeof r.model === "string" ? r.model : null,
        chars: (r.body as string).length,
        body: r.body as string,
        createdAt: typeof r.created_at === "string" ? r.created_at : null,
        updatedAt: typeof r.updated_at === "string" ? r.updated_at : null,
      }))
      .sort((a, b) => b.version - a.version);
    const act = versions.find((v) => v.status === "active" && v.body.trim() !== "") ?? null;
    return {
      stage,
      label: PROMPT_STAGE_LABEL_AR[stage],
      required: REQUIRED_PROMPT_STAGES.includes(stage),
      active: act ? { id: act.id, version: act.version, chars: act.chars } : null,
      versions,
    };
  });
  const missing = stages.filter((s) => s.required && !s.active).map((s) => s.stage);
  return { tool, stages, ready: missing.length === 0, missing, toolMode, lawyerSwitchOn, lawyerPathBuilt: SAYEGH_V2_LAWYER_PATH_BUILT };
}

const MISSING = new Set(["42P01", "PGRST205", "42883", "PGRST202"]);

export interface PromptsReply {
  status: number;
  body: Record<string, unknown>;
  /** What the route writes to the audit log after a successful write (never the text). */
  audit?: { action: string; targetId: string; metadata: Record<string, unknown> };
}

export async function promptsOverviewWith(admin: SupabaseClient, tool: string): Promise<PromptsReply> {
  if (!AI_PROMPT_TOOLS.includes(tool)) return { status: 400, body: { error: PROMPTS_COPY.tool } };
  const [rows, tools, flag] = await Promise.all([
    admin.from("ai_prompts").select("id, stage, version, status, note, model, body, created_at, updated_at").eq("tool", tool),
    admin.from("platform_settings").select("value").eq("key", "ai_tools").maybeSingle(),
    admin.from("platform_settings").select("value").eq("key", SAYEGH_V2_FLAG_KEY).maybeSingle(),
  ]);
  if (rows.error) {
    if (MISSING.has(rows.error.code ?? "")) return { status: 200, body: { migrationMissing: true, ...promptsOverviewOf(tool, [], "staff", false) } };
    console.error("[admin/ai-prompts] read failed:", rows.error.code);
    return { status: 503, body: { error: PROMPTS_COPY.unavailable } };
  }
  const setting = (tools.data as { value?: unknown } | null)?.value;
  const entry = isObject(setting) && isObject(setting[tool]) ? setting[tool] : null;
  const mode = entry && typeof entry.mode === "string" ? entry.mode : "staff";
  const flagOn = !flag.error && sayeghV2FlagOn((flag.data as { value?: unknown } | null)?.value);
  return { status: 200, body: { ...promptsOverviewOf(tool, (rows.data ?? []) as Row[], mode, flagOn) } };
}

/** ai_prompt_add's arguments (20261223_50) for a checked new version. */
export function promptAddArgs(v: PromptAddInput, actorId: string): Record<string, unknown> {
  return { p_tool: v.tool, p_stage: v.stage, p_body: v.body, p_note: v.note, p_model: v.model, p_actor: actorId, p_activate: v.activate };
}

type RpcError = { code?: string | null; message?: string | null } | null;

/** The route's answer to ai_prompt_add, and the audit row to write (never the text). */
export function promptAddReply(v: PromptAddInput, data: unknown, error: RpcError): PromptsReply {
  if (error) {
    if (MISSING.has(error.code ?? "")) return { status: 503, body: { error: PROMPTS_COPY.migration, code: "migration_missing" } };
    if (error.message === "invalid_model") return { status: 400, body: { error: PROMPTS_COPY.model } };
    if (error.message === "invalid_body") return { status: 400, body: { error: PROMPTS_COPY.body } };
    if (error.message === "invalid_stage") return { status: 400, body: { error: PROMPTS_COPY.stage } };
    console.error("[admin/ai-prompts] add failed:", error.code);
    return { status: 503, body: { error: PROMPTS_COPY.unavailable } };
  }
  const row = (Array.isArray(data) ? data[0] : data) as { id?: string; version?: number; status?: string; retired_id?: string | null } | null;
  if (!row || typeof row.id !== "string") return { status: 503, body: { error: PROMPTS_COPY.unavailable } };
  return {
    status: 201,
    body: { id: row.id, version: row.version ?? null, status: row.status ?? null, retiredId: row.retired_id ?? null },
    audit: {
      action: v.activate ? "ai_prompt_added_active" : "ai_prompt_added",
      targetId: row.id,
      metadata: promptAuditMeta({ tool: v.tool, stage: v.stage, version: row.version, body: v.body }, {
        has_note: v.note !== null,
        model: v.model,
        retired_id: row.retired_id ?? null,
      }),
    },
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A status change's id and status, checked; null → the route answers `refusal`. */
export function checkPromptStatus(id: string, raw: unknown): { ok: true; status: "active" | "retired" } | { ok: false; reply: PromptsReply } {
  if (!UUID.test(id)) return { ok: false, reply: { status: 404, body: { error: PROMPTS_COPY.notFound } } };
  const status = isObject(raw) ? raw.status : undefined;
  if (status !== "active" && status !== "retired") return { ok: false, reply: { status: 400, body: { error: PROMPTS_COPY.status } } };
  return { ok: true, status };
}

/** The route's answer to ai_prompt_set_status, and the audit row (never the text). */
export function promptStatusReply(status: "active" | "retired", data: unknown, error: RpcError): PromptsReply {
  if (error) {
    if (error.message === "not_found") return { status: 404, body: { error: PROMPTS_COPY.notFound } };
    if (MISSING.has(error.code ?? "")) return { status: 503, body: { error: PROMPTS_COPY.migration, code: "migration_missing" } };
    console.error("[admin/ai-prompts] status failed:", error.code);
    return { status: 503, body: { error: PROMPTS_COPY.unavailable } };
  }
  const row = (Array.isArray(data) ? data[0] : data) as { id?: string; tool?: string; stage?: string; version?: number; status?: string; retired_id?: string | null } | null;
  if (!row || typeof row.id !== "string") return { status: 404, body: { error: PROMPTS_COPY.notFound } };
  return {
    status: 200,
    body: { id: row.id, version: row.version ?? null, status: row.status ?? status, retiredId: row.retired_id ?? null },
    audit: {
      action: status === "active" ? "ai_prompt_activated" : "ai_prompt_retired",
      targetId: row.id,
      metadata: promptAuditMeta({ tool: row.tool ?? SAYEGH_V2_TOOL, stage: row.stage ?? "", version: row.version }, { retired_id: row.retired_id ?? null }),
    },
  };
}
