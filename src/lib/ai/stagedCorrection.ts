/**
 * stagedCorrection.ts — a second try for a memo whose only fault is a reference (23 Dec 2026): one wrong name
 * of a bylaw threw a whole refined memo away, and one digit too many («1388» for 388) a whole analysis.
 *
 * It is sent back with its own answer and what is wrong in it, inside the same run: same texts, same case, same
 * deadline, nothing charged. The second answer goes through the same checks, and one more wrong reference
 * refuses the run as before.
 * - «الصائغ المرحلي»: as when the lawyer asks for a stage again with a comment (sayeghStaged.ts).
 * - The old drafter (26 Dec 2026): `correction` beside the input (n8n/ai/workflows.mjs), never in it, since what
 *   the input names is taken for the lawyer's own words (draftingSources.ts). A listed reference that cannot be
 *   read and a marker never sent are corrected too. The lawyer is told of every article changed or struck out, and
 *   an answer that struck them all out is refused (settledCorrection).
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { withBlankFills } from "./blankFillCore.ts";
import { readCarried, sentTexts } from "./carriedSources.ts";
import type { CitationResult } from "./citationCheck.ts";
import { refNameAr, type FormFaults } from "./draftingSources.ts";
import type { N8nCall, N8nOutcome } from "./n8nClient.ts";
import { isStagedInput, STAGED_RUNS_MAX, stagedAnswer, stagedCarry, stagedPrior, withinSources, type PriorRun } from "./sayeghStaged.ts";
import { promptsPackage, readActivePrompts, SAYEGH_V2_TOOL } from "./sayeghV2Platform.ts";
import { todayLine } from "./todayLine.ts";

/** A refined memo takes about a minute and a half; with less than this left the run is refused at once. */
export const CORRECTION_MIN_MS = 4 * 60_000;

const DRAFTER = "legal-drafter";
/** Is a reference that cannot be read, or a marker never sent, corrected for this tool? */
export const correctsForm = (tool: string): boolean => tool === DRAFTER;

/** What one answer is refused for. `form`: what is wrong before the library is asked (correctsForm). */
export interface RefusedAnswer {
  answer: unknown;
  output: Record<string, unknown>;
  refs: readonly CitationResult[];
  form?: FormFaults | null;
  usage: Record<string, unknown> | null;
  model: string;
}

/** The line on the lawyer's waiting screen. */
export const correctionLabelAr = (refused: Pick<RefusedAnswer, "refs">): string =>
  `${refused.refs.length > 0 ? "إحالة لم نجدها في المكتبة" : "إحالة غير مكتملة"}: نعيد كتابتها ثم نتحقق منها مرة أخرى`;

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

const namesOf = (refs: readonly CitationResult[]): string[] => [...new Set(refs.map(refNameAr))];

/**
 * The library's list for an answer that is a run's second try: with the articles the first one was sent back for and
 * this one no longer names. Null when no law is left behind it: it names no article the library holds, and `stands` is
 * false: it cites the text of none, and is not one edited section (runCore.ts says that of a section by itself).
 */
export function settledCorrection(usage: unknown, checks: readonly CitationResult[], stands: boolean): CitationResult[] | null {
  const refs = isObject(usage) && Array.isArray(usage.corrected_refs) ? (usage.corrected_refs as CitationResult[]) : [];
  if (refs.length === 0) return [...checks];
  if (!stands && !checks.some((c) => c.library_id)) return null;
  return [...checks, ...refs.map((c): CitationResult => ({ ...c, status: "not_found", origin: "removed" }))];
}

type Package = Record<string, unknown>;

/** A stage of «الصائغ المرحلي» written again; null when what it was given cannot be read. */
async function stagedPackage(admin: SupabaseClient, run: CorrectedRun, input: Record<string, unknown>, refused: RefusedAnswer): Promise<Package | null> {
  // The reading stage has the files to read, which are sent once.
  if (!isStagedInput(input) || input.stage === "intake" || refused.refs.length === 0) return null;
  const answer = stagedAnswer(input.stage, refused.output);
  // The list of what the refining changed is the lawyer's to read: sent too, or the corrected answer writes a shorter one.
  const notes = isObject(refused.output.lawyer_notes) ? refused.output.lawyer_notes.refine : null;
  const previous = answer && input.stage === "refine" && isObject(notes) ? { ...answer, changes: notes.changes } : answer;
  if (!previous || typeof run.conversation_id !== "string") return null;
  // A stage that searched keeps its texts; one written from the approved texts reads them where they are kept.
  const plan = stagedCarry(input);
  const [sources, read, prompts] = await Promise.all([
    plan && !plan.search ? readCarried(admin, run.user_id, plan).then((sent) => sent?.sources ?? null) : sentTexts(run.source_ids),
    admin.from("ai_runs").select("id, input, output, status").eq("user_id", run.user_id).eq("tool", SAYEGH_V2_TOOL)
      .eq("conversation_id", run.conversation_id).in("status", ["succeeded"]).order("created_at", { ascending: true }).limit(STAGED_RUNS_MAX),
    readActivePrompts(admin, SAYEGH_V2_TOOL),
  ]);
  if (!sources || read.error) return null;
  const rows = await withBlankFills(admin, run.user_id, (read.data ?? []) as unknown as (PriorRun & { id: unknown })[]);
  if (!rows) return null;
  const extras = promptsPackage(prompts ?? []);
  const comment = typeof input.feedback === "string" && input.feedback ? `${input.feedback}\n` : "";
  return {
    input: { ...input, feedback: comment + correctionText(namesOf(refused.refs)) },
    sources,
    prior: withinSources({ ...stagedPrior(input, rows), previous }, new Set(sources.map((s) => s.sid))),
    ...(Object.keys(extras.prompts).length ? { prompts: extras.prompts } : {}),
    ...(Object.keys(extras.models).length ? { models: extras.models } : {}),
  };
}

/** A listed reference that cannot be read, in the words the model gave it. */
const rowText = (row: unknown): string => {
  const { law, article, as_written: written } = (isObject(row) ? row : {}) as Record<string, unknown>;
  const said = (v: unknown, none: string) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, 200) : "") || none;
  return `${said(law, "بلا اسم نظام")} — المادة: ${said(article, "بلا رقم")}${said(written, "") ? ` — ${said(written, "")}` : ""}`;
};

/** The analysis, the draft or the section edit of the old drafter written again. Its files are not sent: what they say is in its first answer. */
function drafterPackage(run: CorrectedRun, input: Record<string, unknown>, refused: RefusedAnswer): Package | null {
  const { markers = [], rows = [] } = refused.form ?? {};
  // No texts kept: a run sent by a release before this one. A section edit may have been sent none.
  const sources = sentTexts(run.source_ids);
  if (!sources || refused.refs.length + markers.length + rows.length === 0) return null;
  const { phase: _phase, section_index: _index, ...previous } = refused.output;
  void _phase; void _index;
  return { input, sources, correction: { unconfirmed: namesOf(refused.refs), rows: rows.slice(0, 20).map(rowText), markers: markers.slice(0, 20), previous } };
}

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
  refused: RefusedAnswer,
): Promise<"sent" | "stale" | "no"> {
  if (spec.id !== SAYEGH_V2_TOOL && spec.id !== DRAFTER) return "no";
  const mark = createHash("sha256").update(JSON.stringify(refused.answer) ?? "").digest("hex").slice(0, 16);
  const corrected = isObject(run.usage) ? run.usage.corrected : undefined;
  if (corrected !== undefined) return corrected === mark ? "stale" : "no";
  const now = deps.now?.() ?? new Date();
  if (!deps.callbackUrl || !(Date.parse(String(run.deadline_at ?? "")) - now.getTime() >= CORRECTION_MIN_MS)) return "no";
  try {
    const pkg = spec.id === DRAFTER ? drafterPackage(run, input, refused) : await stagedPackage(admin, run, input, refused);
    if (!pkg) return "no";
    // Whoever writes the mark sends it; the sweeper refunds the run if it never comes back.
    const told = spec.id === DRAFTER ? refused.refs.filter((r, i, all) => all.findIndex((x) => refNameAr(x) === refNameAr(r)) === i).slice(0, 20) : [];
    const claimed = await admin.from("ai_runs").update({ usage: { ...refused.usage, corrected: mark, ...(told.length ? { corrected_refs: told } : {}) } })
      .eq("id", run.id).eq("status", "running").is("usage->>corrected", null).select("id");
    if (claimed.error) return "no";
    if (!Array.isArray(claimed.data) || claimed.data.length === 0) return "stale";
    const outcome = await deps.n8n({
      path: spec.n8nPath,
      mode: "async",
      timeoutMs: 20_000,
      body: {
        v: 1, run_id: run.id, tool: spec.id, variant: null, class: spec.class, model_tier: spec.tier, model: refused.model, locale: "ar",
        case: null, history: [], files: [],
        respond: { mode: "async", callback_url: deps.callbackUrl },
        deadline_at: String(run.deadline_at),
        today: todayLine(now),
        ...pkg,
      },
    });
    if (outcome.kind === "accepted") {
      // A reference refused by mistake is written out of the memo and the run succeeds: this line is where it is seen.
      console.warn("[ai] sent back for its references:", run.id, spec.id, [...namesOf(refused.refs), ...(refused.form ? [`rows ${refused.form.rows.length}`, `markers ${refused.form.markers.length}`] : [])].join("; "));
      return "sent";
    }
    console.error("[ai] a correction was not taken for", run.id, outcome.kind);
  } catch (err) {
    console.error("[ai] sending a correction threw for", run.id, (err as { name?: string } | null)?.name ?? "error");
  }
  return "no";
}
