/**
 * sayeghV2Stages.ts — owner 20 Dec 2026 («الصائغ القانوني … الفرونت اند
 * بالباك اند كاملاً عشان أحكم على الباك اند»), release T1: what each stage of an
 * integrated-drafter run produced, shown on its run page (/ai/runs/<id>), so the
 * owner judges every stage and not only the final memo.
 *
 * Two sources, read by GET /api/v1/ai/runs/<id>/stages for the run's owner:
 *   - ai_run_stages (20261220_50): each stage as n8n posted it (`stage_done`).
 *     It is the stage BEFORE the purity gate, so the first draft — the one part
 *     no other screen shows — goes through the same gate (memoPurityGate) and the
 *     prompt-leak check; when either objects it is hidden, never shown.
 *   - the run's final output: its notes to the lawyer (already on the page) win
 *     over the rows for intake / extraction / adversary / refine, its `skipped`
 *     list, and its Najiz copy (the last stage never posts `stage_done`).
 *
 * Customer-facing words only: no stage id, source id, engine or model name.
 * Pure: relative imports only, so `node --test` runs it.
 */
import { memoPurityIssue, textPurityIssue } from "./memoPurityGate.ts";
import { promptLeakIn, STAGE_LABEL_AR, V2_DONE_STAGES, type V2DoneStage } from "./sayeghV2Platform.ts";

export interface StageRow {
  stage: unknown;
  skipped?: unknown;
  output?: unknown;
}

export type StageBody =
  | { kind: "intake"; brief: string; facts: string[] }
  | { kind: "draft"; hidden: true }
  | { kind: "draft"; hidden?: false; title: string; sections: Array<{ heading: string; body: string }>; requests: string[] }
  | { kind: "extraction"; items: Array<{ law: string; article: number | null; verbatim: string; supports: string; verified: boolean }>; gaps: string[]; conflicts: string[] }
  | { kind: "adversary"; verdict: string; findings: Array<{ severity: "high" | "medium" | "low"; where: string; issue: string; suggestion: string }> }
  | { kind: "refine"; changes: Array<{ where: string; what: string }>; requestsChanged: boolean }
  | { kind: "najiz"; chars: number; overLimit: boolean };

export interface StageView {
  stage: V2DoneStage;
  label: string;
  state: "done" | "skipped" | "missing";
  reason?: "deadline" | "error";
  body: StageBody | null;
}

export interface StagesView {
  stages: StageView[];
  /** The stages that did not finish, for the notice at the top. */
  skipped: Array<{ label: string; reasonAr: string }>;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const texts = (v: unknown, n: number, max: number): string[] =>
  (Array.isArray(v) ? v : []).map((x) => text(x, max)).filter(Boolean).slice(0, n);

function intakeOf(v: unknown): StageBody | null {
  if (!isObject(v)) return null;
  const brief = text(v.brief, 60000);
  const facts = texts(v.facts, 60, 600);
  return brief || facts.length ? { kind: "intake", brief, facts } : null;
}

/** The first draft: only from its row, and only when it passes the gate the final memo passed. */
function draftOf(v: unknown, bodies: readonly string[]): StageBody | null {
  if (!isObject(v)) return null;
  const sections = (Array.isArray(v.sections) ? v.sections : [])
    .filter(isObject)
    .map((s) => ({ heading: text(s.heading, 200), body: text(s.body, 12000) }))
    .filter((s) => s.heading || s.body)
    .slice(0, 30);
  const title = text(v.title, 200);
  if (!title && !sections.length) return null;
  const requests = texts(v.requests, 15, 1000);
  const draft = { title, sections, requests };
  if (memoPurityIssue({ phase: "draft", ...draft }) || promptLeakIn(draft, bodies)) return { kind: "draft", hidden: true };
  return { kind: "draft", ...draft };
}

function extractionOf(v: unknown): StageBody | null {
  if (!isObject(v)) return null;
  const items = (Array.isArray(v.items) ? v.items : [])
    .filter(isObject)
    .slice(0, 60)
    .map((x) => ({
      law: text(x.law, 200),
      article: Number.isInteger(x.article) ? (x.article as number) : null,
      verbatim: text(x.verbatim, 1500),
      supports: text(x.supports, 400),
      verified: x.verified === true,
    }))
    .filter((x) => x.verbatim || x.law);
  return { kind: "extraction", items, gaps: texts(v.gaps, 20, 600), conflicts: texts(v.conflicts, 20, 600) };
}

const SEVERITY = new Set(["high", "medium", "low"]);

function adversaryOf(v: unknown): StageBody | null {
  if (!isObject(v)) return null;
  const findings = (Array.isArray(v.findings) ? v.findings : [])
    .filter(isObject)
    .slice(0, 40)
    .map((f) => ({
      severity: (SEVERITY.has(f.severity as string) ? f.severity : "medium") as "high" | "medium" | "low",
      where: text(f.where, 300),
      issue: text(f.issue, 1200),
      suggestion: text(f.suggestion, 1200),
    }))
    .filter((f) => f.issue);
  return { kind: "adversary", verdict: text(v.verdict, 1200), findings };
}

function refineOf(v: unknown): StageBody | null {
  if (!isObject(v)) return null;
  const changes = (Array.isArray(v.changes) ? v.changes : [])
    .filter(isObject)
    .slice(0, 60)
    .map((c) => ({ where: text(c.where, 300), what: text(c.what, 600) }))
    .filter((c) => c.what);
  return { kind: "refine", changes, requestsChanged: v.requests_changed === true };
}

function najizOf(v: unknown): StageBody | null {
  if (!isObject(v) || !text(v.text, 60000)) return null;
  const chars = Number.isInteger(v.chars) ? (v.chars as number) : text(v.text, 60000).length;
  return { kind: "najiz", chars, overLimit: v.over_limit === true };
}

/** Every string inside a row, for the purity check of the rows that are not the draft. */
function stringsOf(v: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 6) return out;
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) for (const x of v) stringsOf(x, out, depth + 1);
  else if (isObject(v)) for (const x of Object.values(v)) stringsOf(x, out, depth + 1);
  return out;
}

/** A row's other stages (no note to fall back on): shown only when clean, like the draft. */
function rowClean(v: unknown, bodies: readonly string[]): boolean {
  return !stringsOf(v).some((s) => textPurityIssue(s) === "thinking_tags" || textPurityIssue(s) === "prompt_markup") && !promptLeakIn(v, bodies);
}

const REASON_AR = { deadline: "انتهت المهلة قبل إكمالها", error: "تعذّر إكمالها" } as const;

/**
 * The run's stages for its page. `output` is the run's stored output (null for a
 * run that failed or is still running); `bodies` are the stage texts that may not
 * be quoted (the active ai_prompts bodies).
 */
export function sayeghV2StagesView(rows: readonly StageRow[] | null | undefined, output: unknown, opts: { bodies: readonly string[] }): StagesView {
  const byStage = new Map<V2DoneStage, { skipped: boolean; output: unknown }>();
  for (const r of rows ?? []) {
    if (!isObject(r) || typeof r.stage !== "string" || !(V2_DONE_STAGES as readonly string[]).includes(r.stage)) continue;
    byStage.set(r.stage as V2DoneStage, { skipped: r.skipped === true, output: r.output ?? null });
  }
  const out = isObject(output) ? output : null;
  const notes = out && isObject(out.lawyer_notes) ? out.lawyer_notes : {};
  const skippedNote = new Map<string, "deadline" | "error">();
  for (const s of Array.isArray(notes.skipped) ? notes.skipped : []) {
    if (isObject(s) && typeof s.stage === "string") skippedNote.set(s.stage, s.reason === "deadline" ? "deadline" : "error");
  }

  const stages: StageView[] = [];
  for (const stage of V2_DONE_STAGES) {
    const row = byStage.get(stage);
    const note = stage === "najiz" ? out?.najiz : notes[stage];
    if (stage === "intake" && !row && !isObject(note)) continue;

    let body: StageBody | null = null;
    const fromNote = isObject(note);
    const src = fromNote ? note : row && !row.skipped && rowClean(row.output, opts.bodies) ? row.output : null;
    if (stage === "write") body = row && !row.skipped ? draftOf(row.output, opts.bodies) : null;
    else if (stage === "intake") body = intakeOf(src);
    else if (stage === "extraction") body = extractionOf(src);
    else if (stage === "adversary") body = adversaryOf(src);
    else if (stage === "refine") body = refineOf(src);
    else body = najizOf(fromNote ? note : null);

    const reason = skippedNote.get(stage) ?? (row?.skipped ? "error" : undefined);
    const state: StageView["state"] = reason ? "skipped" : body || row ? "done" : "missing";
    stages.push({ stage, label: STAGE_LABEL_AR[stage], state, ...(reason ? { reason } : {}), body: reason ? null : body });
  }

  return {
    stages,
    skipped: stages.filter((s) => s.state === "skipped").map((s) => ({ label: s.label, reasonAr: REASON_AR[s.reason ?? "error"] })),
  };
}
