/**
 * sayeghStaged.ts — «الصائغ المرحلي» (owner 10 and 20 Dec 2026, R2 and R3): the drafter
 * one stage at a time. Each stage is one run of the tool sayegh-v2 in one
 * conversation; the next starts only on the lawyer's approval, and any stage can
 * be done again with his comment. The one-run path beside it is not touched.
 *
 *   intake → issues → sources → write → extraction → adversary → refine → najiz
 *   (a case typed by hand starts at «issues»)
 *
 * What was approved, and what a stage wrote, is rebuilt here from the stored runs;
 * the browser sends a stage's own decisions only. Two rules the citation checks
 * stand on:
 *   - a run's input holds the lawyer's words and decisions. What the model wrote of
 *     its own (the memo, the extraction, the adversary's findings) travels in the
 *     package alone (stagedPrior): in the input it would pass for the client's words,
 *     and an article only the adversary named would be let into the memo as his.
 *   - from the approved sources on, [S…] means the same text in every stage: a text
 *     he removes leaves a hole, and one he adds takes a number of its own range.
 *
 * Pure: relative imports only, so `node --test` runs it.
 */
import { citedSourceIds, normalizeCitationMarkers } from "./citationMarkers.ts";
import type { CitedStatus } from "./citationStatus.ts";
import type { InputCheck } from "./tools.ts";

export const STAGED_PATH = "staged";
/** Its page; `?c=<conversation>` opens a memo already begun. */
export const STAGED_PAGE = "/ai/draft/stages";
export const STAGED_STAGES = ["intake", "issues", "sources", "write", "extraction", "adversary", "refine", "najiz"] as const;
export type StagedStage = (typeof STAGED_STAGES)[number];

/** How many times one stage may be written: the first, and three more with a comment. */
export const STAGE_REPEATS_MAX = 4;
/** A conversation's runs: every stage at its limit, and room to be told so. */
export const STAGED_RUNS_MAX = STAGED_STAGES.length * STAGE_REPEATS_MAX;

/** The first number of a text the lawyer pasted among the sources, of one he pasted at the gaps, and of one found for a gap. */
const OWN_FROM = 101;
const GAP_OWN_FROM = 151;
const LIBRARY_FROM = 201;
/** The words a search is made of (tools.ts DRAFT_SEARCH_MAX). */
const SEARCH_MAX = 3000;

export const STAGED_COPY = {
  order: "اعتمد المرحلة السابقة أولاً، ثم انتقل إلى هذه المرحلة",
  wait: "مرحلة من هذه المذكرة قيد العمل الآن — انتظر اكتمالها",
  repeats: "أُعيدت هذه المرحلة ثلاث مرات — اعتمد النسخة الحالية أو عدّل مرحلة سابقة",
  kind: "نوع الصياغة محدد لهذه المذكرة — ابدأ مذكرة جديدة لنوع آخر",
  findings: "قرّر في كل ملاحظة من ملاحظات الفاحص: قبول أو رفض",
  reason: "اكتب سبب رفض الملاحظة",
  deleted: "حُذفت هذه المذكرة من سجلّك — ابدأ مذكرة جديدة",
} as const;

export interface PriorRun {
  id?: unknown;
  input: unknown;
  output: unknown;
  status: string;
}

export interface StagedRun {
  id: string;
  stage: StagedStage;
  status: string;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
}

/** A text a stage is sent beside the ones of the approved search. */
export interface AddedSource {
  sid: string;
  kind: "own" | "article" | "principle" | "decree" | "feqh";
  id: string;
  title: string;
  /** The title as the model reads it, when it says more (sealedTexts.ts). */
  sent?: string;
  url: string;
  text: string;
  status?: CitedStatus;
}

/** Which stored texts a stage starts from (carriedSources.ts reads them). */
export interface CarryPlan {
  /** The run whose texts are carried. */
  runId: string;
  /** Only these, renumbered S1, S2… in this order; null = all, under their own numbers. */
  sids: readonly string[] | null;
  drop: readonly string[];
  added: readonly AddedSource[];
  /** The library is searched too, and what it finds follows the carried texts. */
  search: boolean;
  /** The run goes on without them when they cannot be read (AiToolSpec.withoutCarried), and with them alone when the search finds nothing. */
  optional?: true;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const rows = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v.filter(isObject) : []);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const at = (stage: StagedStage) => STAGED_STAGES.indexOf(stage);
const text = (v: unknown) => (typeof v === "string" ? v : "");

export const isStagedStage = (v: unknown): v is StagedStage => (STAGED_STAGES as readonly unknown[]).includes(v);
export const isStagedInput = (input: unknown): input is Record<string, unknown> & { stage: StagedStage } =>
  isObject(input) && input.path === STAGED_PATH && isStagedStage(input.stage);

export function stagedRuns(prior: readonly PriorRun[]): StagedRun[] {
  return prior.flatMap((r) =>
    isStagedInput(r.input)
      ? [{ id: text(r.id), stage: r.input.stage, status: r.status, input: r.input, output: isObject(r.output) ? r.output : {} }]
      : [],
  );
}

/** Each stage's last finished run, unless a stage before it was done again since. */
export function currentRuns(runs: readonly StagedRun[]): Partial<Record<StagedStage, StagedRun>> {
  let now: Partial<Record<StagedStage, StagedRun>> = {};
  for (const r of runs) {
    if (r.status !== "succeeded") continue;
    now = Object.fromEntries(Object.entries(now).filter(([stage]) => at(stage as StagedStage) < at(r.stage)));
    now[r.stage] = r;
  }
  return now;
}

/** The stage that must be approved before this one; null for the one a memo starts with. */
function before(stage: StagedStage, runs: readonly StagedRun[]): StagedStage | null {
  if (stage === "intake") return null;
  if (stage === "issues") return runs[0]?.stage === "intake" ? "intake" : null;
  return STAGED_STAGES[at(stage) - 1];
}

/** The refusal of a stage out of its turn, or null (AiToolSpec.checkTurn). */
export function stagedTurn(input: Record<string, unknown>, _turn: number, prior: readonly PriorRun[]): string | null {
  if (!isStagedInput(input)) return STAGED_COPY.order;
  const runs = stagedRuns(prior);
  if (runs.some((r) => r.status !== "succeeded")) return STAGED_COPY.wait;
  const { stage } = input;
  // Runs the lawyer deleted keep their row and lose their words: the price they paid was for that memo.
  if (runs.length === 0 && prior.length > 0) return STAGED_COPY.deleted;
  if (runs.length === 0) return stage === "intake" || stage === "issues" ? null : STAGED_COPY.order;
  if (stage === "intake" && runs[0].stage !== "intake") return STAGED_COPY.order;
  const needs = before(stage, runs);
  if (needs && !currentRuns(runs)[needs]) return STAGED_COPY.order;
  return runs.filter((r) => r.stage === stage).length >= STAGE_REPEATS_MAX ? STAGED_COPY.repeats : null;
}

/** What a later stage takes from the approved ones as it is. */
const FRAME = [
  "kind", "client_role", "branch", "plaintiff_name", "defendant_name", "notes", "judgment", "case_number", "facts", "read_brief",
  "issues", "defenses", "requests", "sources_run", "dropped_sids", "own_texts", "gap_texts", "library_texts", "dropped_items",
] as const;
/** What each stage decides: the only fields read from the browser's request. */
const DECIDES: Readonly<Record<StagedStage, readonly string[]>> = {
  intake: ["kind", "client_role", "branch", "plaintiff_name", "defendant_name", "notes", "judgment", "case_number", "facts"],
  issues: ["kind", "client_role", "branch", "plaintiff_name", "defendant_name", "notes", "judgment", "case_number", "facts", "search_text"],
  sources: ["issues", "defenses", "requests", "search_text"],
  write: ["dropped_sids", "own_texts"],
  extraction: [],
  adversary: ["dropped_items", "gap_texts", "library_texts"],
  refine: ["decisions"],
  najiz: [],
};
const pick = (from: Record<string, unknown>, keys: readonly string[]) =>
  Object.fromEntries(keys.filter((k) => from[k] !== undefined).map((k) => [k, from[k]]));

const findingsOf = (run: StagedRun | undefined) => {
  const notes = isObject(run?.output.lawyer_notes) ? run.output.lawyer_notes : {};
  return rows(isObject(notes.adversary) ? notes.adversary.findings : null);
};

/** Tidies the space a removed marker leaves. */
const tidy = (t: string) => t.replace(/[ \t]{2,}/g, " ").replace(/ +([.،؛:,)])/g, "$1").trim();
export const mapMarkers = (t: string, to: (sid: string) => string) => {
  const read = normalizeCitationMarkers(t);
  const out = read.replace(/\[(S\d{1,3})\]/g, (_, sid: string) => to(sid));
  return out === read ? t : tidy(out);
};

/**
 * The approved defences under the numbers of the search to come: the texts they stand on lead
 * it (carry_sids, in the order they are read), so [S7] becomes the number that text will have.
 * A number the analysis never had is taken out.
 */
function carriedDefenses(approved: unknown, analysis: StagedRun): { defenses: Array<Record<string, unknown>>; sids: string[] } {
  const known = new Set(rows(analysis.output.defenses).flatMap((d) => citedSourceIds(text(d.basis))));
  const list = rows(approved);
  const sids = [...new Set(list.flatMap((d) => citedSourceIds(text(d.basis))))].filter((sid) => known.has(sid));
  const defenses = list.map((d) => ({ ...d, basis: mapMarkers(text(d.basis), (sid) => (known.has(sid) ? `[S${sids.indexOf(sid) + 1}]` : "")) }));
  return { defenses, sids };
}

/** The defences he approved, back under the numbers of the analysis he approved them from. */
export function approvedDefenses(input: Record<string, unknown>): Array<Record<string, unknown>> {
  const sids = strings(input.carry_sids);
  return rows(input.defenses).map((d) => ({ ...d, basis: mapMarkers(text(d.basis), (sid) => `[${sids[Number(sid.slice(1)) - 1] ?? sid}]`) }));
}

/** What one stage's run was told to decide, as he told it. */
export const decidedIn = (run: StagedRun) => pick(run.input, DECIDES[run.stage].filter((k) => k !== "search_text"));

/**
 * The stage's whole input, from the approved stages as stored and his decisions on this one (AiToolSpec.fromPrior).
 * `again`: the stage as he had approved it, with his comment on what it wrote.
 */
export function stagedFromPrior(input: Record<string, unknown>, prior: readonly PriorRun[]): InputCheck {
  if (!isStagedInput(input)) return { ok: false, error: STAGED_COPY.order };
  const { stage } = input;
  const runs = stagedRuns(prior);
  const now = currentRuns(runs);
  if (input.again === true) {
    const was = now[stage]?.input;
    if (!was) return { ok: false, error: STAGED_COPY.order };
    const feedback = text(input.feedback);
    return { ok: true, input: { ...was, feedback, ...(was.search_text ? { search_text: `${feedback}\n${text(was.search_text)}`.slice(0, SEARCH_MAX) } : {}) } };
  }
  const own = pick(input, ["path", "stage", "phase", "pipeline", ...DECIDES[stage]]);
  const paid = runs[0]?.input.kind;
  if (paid !== undefined && own.kind !== undefined && own.kind !== paid) return { ok: false, error: STAGED_COPY.kind };

  if (stage === "intake") return { ok: true, input: own };
  if (stage === "issues") {
    const notes = now.intake?.output.lawyer_notes;
    const read = isObject(notes) && isObject(notes.intake) ? notes.intake : null;
    return { ok: true, input: { ...own, ...(read && text(read.brief) ? { read_brief: { brief: read.brief } } : {}) } };
  }

  const last = now[STAGED_STAGES[at(stage) - 1]];
  if (!last) return { ok: false, error: STAGED_COPY.order };
  const next: Record<string, unknown> = { ...pick(last.input, FRAME), ...own };
  if (stage === "sources") {
    const { defenses, sids } = carriedDefenses(own.defenses, last);
    return { ok: true, input: { ...next, defenses, sources_run: last.id, carry_sids: sids } };
  }
  if (stage === "write") next.sources_run = last.id;
  if (stage === "refine") {
    const findings = findingsOf(last);
    const decisions = rows(input.decisions);
    if (findings.some((_, n) => decisions.filter((d) => d.n === n).length !== 1)) return { ok: false, error: STAGED_COPY.findings };
    if (decisions.some((d) => d.accept !== true && !text(d.reason).trim())) return { ok: false, error: STAGED_COPY.reason };
  }
  return { ok: true, input: next };
}

const added = (list: unknown, from: number, kind?: "own"): AddedSource[] =>
  rows(list).map((t, n) => ({
    sid: `S${from + n}`,
    kind: kind ?? (t.kind as AddedSource["kind"]),
    id: kind ? `own-${from + n}` : text(t.id),
    title: text(t.title),
    ...(typeof t.sent === "string" ? { sent: t.sent } : {}),
    url: kind ? "" : text(t.url),
    text: text(t.text),
    ...(typeof t.status === "string" ? { status: t.status as CitedStatus } : {}),
  }));

/** Which stored texts the stage reads; null for one that reads none or only searches. */
export function stagedCarry(input: Record<string, unknown>): CarryPlan | null {
  if (!isStagedInput(input) || !text(input.sources_run)) return null;
  const runId = text(input.sources_run);
  if (input.stage === "sources") return { runId, sids: strings(input.carry_sids), drop: [], added: [], search: true };
  return {
    runId, sids: null, drop: strings(input.dropped_sids), search: false,
    added: [...added(input.own_texts, OWN_FROM, "own"), ...added(input.gap_texts, GAP_OWN_FROM, "own"), ...added(input.library_texts, LIBRARY_FROM)],
  };
}

const memoOf = (run: StagedRun | undefined) => (run ? pick(run.output, ["title", "sections", "requests"]) : undefined);

/** What a stage wrote, in the shape its workflow writes it. */
export function stagedAnswer(stage: StagedStage, output: Record<string, unknown>): Record<string, unknown> | undefined {
  const notes = isObject(output.lawyer_notes) ? output.lawyer_notes : {};
  switch (stage) {
    case "issues": return pick(output, ["facts_summary", "issues", "defenses", "requests", "missing"]);
    case "write":
    case "refine": return pick(output, ["title", "sections", "requests"]);
    case "najiz": return isObject(output.najiz) ? { text: output.najiz.text } : undefined;
    default: return isObject(notes[stage]) ? (notes[stage] as Record<string, unknown>) : undefined;
  }
}

/** A stage's own last version. Another search numbers its texts anew, so the last version's own say nothing. */
function versionOf(run: StagedRun): Record<string, unknown> | undefined {
  if (run.stage === "sources") return undefined;
  const answer = stagedAnswer(run.stage, run.output);
  return run.stage === "issues" ? (withinSources(answer, new Set()) as Record<string, unknown>) : answer;
}

/** What the workflow reads of the earlier stages' own work: sent, never stored in the run's input. */
export function stagedPrior(input: Record<string, unknown>, prior: readonly PriorRun[]): Record<string, unknown> | null {
  if (!isStagedInput(input)) return null;
  const { stage } = input;
  const runs = stagedRuns(prior);
  const now = currentRuns(runs);
  const out: Record<string, unknown> = {};
  if (text(input.feedback) && now[stage]) {
    const version = versionOf(now[stage]);
    if (version) out.previous = version;
  }
  if (stage === "extraction" || stage === "adversary" || stage === "refine") out.memo = memoOf(now.write);
  if (stage === "najiz") out.memo = memoOf(now.refine);
  if (stage === "adversary" || stage === "refine") {
    const notes = now.extraction?.output.lawyer_notes;
    const report = isObject(notes) && isObject(notes.extraction) ? notes.extraction : null;
    const dropped = new Set(Array.isArray(input.dropped_items) ? input.dropped_items : []);
    if (report) out.extraction = { ...report, items: rows(report.items).filter((_, n) => !dropped.has(n)) };
  }
  if (stage === "refine") {
    const decisions = rows(input.decisions);
    const decided = findingsOf(now.adversary).map((f, n) => ({ f, d: decisions.find((x) => x.n === n) }));
    out.accepted = decided.filter(({ d }) => d?.accept === true).map(({ f, d }) => ({ ...f, ...(text(d?.reason) ? { lawyer_note: d?.reason } : {}) }));
    out.rejected = decided.filter(({ d }) => d?.accept !== true).map(({ f, d }) => ({ where: f.where, issue: f.issue, reason: text(d?.reason) }));
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

/** Everything under `value` without the markers of texts that are not sent. */
export function withinSources(value: unknown, sids: ReadonlySet<string>): unknown {
  if (typeof value === "string") return mapMarkers(value, (sid) => (sids.has(sid) ? `[${sid}]` : ""));
  if (Array.isArray(value)) return value.map((v) => withinSources(v, sids));
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withinSources(v, sids)]));
  return value;
}
