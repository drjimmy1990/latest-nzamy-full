/**
 * stagedView.ts — the pure half of «الصائغ المرحلي»'s page (owner 10 and 20 Dec 2026): the eleven
 * screens, what each one shows of the stored memo, and what it sends when the lawyer approves it.
 * The rules of the stages are the server's (sayeghStaged.ts); these only shape both ends.
 *
 * Relative imports only, so `node --test` runs it.
 */
import { normalizeCitationMarkers, stripCitationMarkers } from "../../../../lib/ai/citationMarkers.ts";
import { STAGED_PATH, STAGED_STAGES, type StagedStage } from "../../../../lib/ai/sayeghStaged.ts";
import { DRAFT_FACTS_MAX, DRAFT_FACTS_MIN } from "../../../../lib/ai/tools.ts";
import type { StagedMemo } from "../../../../lib/ai/sayeghStagedRead.ts";

export type StagedMemoView = StagedMemo;
type Fields = Record<string, unknown>;

export const STAGED_SCREENS = [
  { id: "kind", label: "نوع الصياغة" },
  { id: "source", label: "المصدر والاستخلاص" },
  { id: "facts", label: "الوقائع" },
  { id: "issues", label: "المسائل والدفوع" },
  { id: "sources", label: "المصادر" },
  { id: "write", label: "المسودة" },
  { id: "extraction", label: "الاستخراج" },
  { id: "gaps", label: "سدّ الفجوات" },
  { id: "adversary", label: "الفاحص العدائي" },
  { id: "refine", label: "التنقيح" },
  { id: "delivery", label: "التسليم" },
] as const;
export type ScreenId = (typeof STAGED_SCREENS)[number]["id"];

/** The screen a stage's result is read on. */
export const SCREEN_OF: Readonly<Record<StagedStage, ScreenId>> = {
  intake: "source", issues: "issues", sources: "sources", write: "write", extraction: "extraction", adversary: "adversary", refine: "refine", najiz: "delivery",
};

/** Where a memo waits for the lawyer: its stage at work, else the last one written. */
export function openAt(memo: StagedMemoView | null): ScreenId {
  if (memo?.running) return SCREEN_OF[memo.running.stage];
  const last = STAGED_STAGES.filter((s) => memo?.stages[s]).at(-1);
  return last ? SCREEN_OF[last] : "kind";
}

/** Whether a stage watched from here ended without being written; the version before it, when there is one, is still the memo's. */
export const unfinished = (memo: StagedMemoView, watched: { runId: string; stage: StagedStage }): boolean =>
  !memo.running && memo.stages[watched.stage]?.runId !== watched.runId;

/** The memos that began on the page as it stands, and the key it stands under. */
export interface OwnMemos {
  key: string;
  ids: readonly string[];
}
export const NO_MEMOS: OwnMemos = { key: "here", ids: [] };
/** The page's key: another memo starts it afresh; one that began on it only gets its address. */
export const pageKey = (own: OwnMemos, conversation: string | null): string =>
  conversation === null ? "here" : own.ids.includes(conversation) ? own.key : conversation;
export function begunHere(own: OwnMemos, key: string, id: string): OwnMemos {
  if (own.key !== key) return { key, ids: [id] };
  return own.ids.includes(id) ? own : { key, ids: [...own.ids, id] };
}

/** The screens that have something to show; `mode`: the case comes from its files, or is typed. */
export function openScreens(memo: StagedMemoView | null, form: CaseForm, mode: "files" | "typed"): ReadonlySet<ScreenId> {
  const open = new Set<ScreenId>(["kind"]);
  if (blocked.kind(form)) return open;
  open.add("source");
  if (mode === "typed" || memo?.stages.intake) open.add("facts");
  for (const stage of STAGED_STAGES) if (stage !== "najiz" && memo?.stages[stage]) open.add(SCREEN_OF[stage]);
  if (memo?.stages.extraction) open.add("gaps");
  if (memo?.stages.refine) open.add("delivery");
  return open;
}

const isObject = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const rows = (v: unknown): Fields[] => (Array.isArray(v) ? v.filter(isObject) : []);
const text = (v: unknown) => (typeof v === "string" ? v : "");
const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : []);

/** A stage's note as it was stored; an empty one for a stage not written yet. */
export function noteOf(memo: StagedMemoView | null, stage: "intake" | "sources" | "extraction" | "adversary" | "refine"): Fields {
  const notes = memo?.stages[stage]?.output.lawyer_notes;
  return isObject(notes) && isObject(notes[stage]) ? notes[stage] : {};
}

// ─── the case ───────────────────────────────────────────────────────────────

export interface CaseForm {
  kind: string;
  client_role: string;
  branch: string;
  plaintiff_name: string;
  defendant_name: string;
  notes: string;
  case_number: string;
  facts: string;
  judgment: Record<"court" | "number" | "date" | "text" | "reasons", string>;
}

export const EMPTY_CASE: CaseForm = {
  kind: "", client_role: "", branch: "", plaintiff_name: "", defendant_name: "", notes: "", case_number: "", facts: "",
  judgment: { court: "", number: "", date: "", text: "", reasons: "" },
};

/** What he approved; until he approves the facts, what the file says stands where he typed nothing. */
export function caseForm(memo: StagedMemoView | null): CaseForm {
  const own = memo?.approved.case ?? {};
  const judged = isObject(own.judgment) ? own.judgment : {};
  const note = memo?.stages.issues ? {} : noteOf(memo, "intake");
  const read = isObject(note.case) ? note.case : {};
  return {
    kind: text(own.kind), client_role: text(own.client_role), branch: text(own.branch), notes: text(own.notes),
    plaintiff_name: text(own.plaintiff_name) || text(read.plaintiff_name),
    defendant_name: text(own.defendant_name) || text(read.defendant_name),
    case_number: text(own.case_number) || text(read.case_number),
    facts: text(own.facts) || text(note.case_facts),
    judgment: {
      court: text(judged.court) || text(read.court), number: text(judged.number) || text(read.judgment_number), date: text(judged.date) || text(read.judgment_date),
      text: text(judged.text) || text(read.ruling), reasons: text(judged.reasons) || text(read.reasons),
    },
  };
}

const said = (from: object) => Object.fromEntries(Object.entries(from).flatMap(([k, v]) => (typeof v === "string" && v.trim() ? [[k, v.trim()]] : [])));

/** The case as it is sent: nothing for a field left empty, and «أخرى» names no branch. */
export function caseInput({ judgment, branch, ...form }: CaseForm): Fields {
  const judged = said(judgment);
  return { ...said(form), ...(branch.trim() && branch.trim() !== "أخرى" ? { branch: branch.trim() } : {}), ...(Object.keys(judged).length ? { judgment: judged } : {}) };
}

// ─── what he is deciding ────────────────────────────────────────────────────

export interface Titled {
  title: string;
}
export interface Analysis {
  issues: Array<Titled & { detail: string }>;
  defenses: Array<Titled & { basis: string }>;
  requests: string[];
}
export interface OwnText extends Titled {
  text: string;
}
/** A library text he added for a gap: as the search showed it, and its signature. */
export interface AddedText extends OwnText {
  url: string;
  status?: string;
  token: string;
}
export interface Decision {
  accept: boolean;
  reason: string;
}
export interface Drafts {
  case: CaseForm;
  analysis: Analysis;
  write: { dropped_sids: string[]; own_texts: OwnText[] };
  adversary: { dropped_items: number[]; gap_texts: OwnText[]; library_texts: AddedText[] };
  decisions: Record<number, Decision>;
}

/** Every screen's decisions as approved, else as its stage proposed them. */
export function draftsOf(memo: StagedMemoView | null): Drafts {
  const approved = memo?.approved;
  const analysis = approved?.analysis ?? memo?.stages.issues?.output ?? {};
  const own = (v: unknown) => rows(v).map((t) => ({ title: text(t.title), text: text(t.text) }));
  return {
    case: caseForm(memo),
    analysis: {
      issues: rows(analysis.issues).map((i) => ({ title: text(i.title), detail: text(i.detail) })),
      defenses: rows(analysis.defenses).map((d) => ({ title: text(d.title), basis: text(d.basis) })),
      requests: texts(analysis.requests),
    },
    write: { dropped_sids: texts(approved?.write?.dropped_sids), own_texts: own(approved?.write?.own_texts) },
    adversary: {
      dropped_items: (Array.isArray(approved?.adversary?.dropped_items) ? approved.adversary.dropped_items : []) as number[],
      gap_texts: own(approved?.adversary?.gap_texts),
      library_texts: rows(approved?.adversary?.library_texts) as unknown as AddedText[],
    },
    decisions: Object.fromEntries(rows(approved?.refine?.decisions).map((d) => [d.n as number, { accept: d.accept === true, reason: text(d.reason) }])),
  };
}

const written = (list: readonly OwnText[]) => list.map((t) => ({ title: t.title.trim(), text: t.text.trim() })).filter((t) => t.title || t.text);
const byNumber = (a: number, b: number) => a - b;

export const analysisInput = (a: Analysis): Fields => ({
  issues: a.issues.map((i) => ({ title: i.title.trim(), detail: i.detail.trim() })).filter((i) => i.title || i.detail),
  defenses: a.defenses.map((d) => ({ title: d.title.trim(), basis: d.basis.trim() })).filter((d) => d.title || d.basis),
  requests: a.requests.map((r) => r.trim()).filter(Boolean),
});
export const writeInput = (w: Drafts["write"]): Fields => ({ dropped_sids: w.dropped_sids, own_texts: written(w.own_texts) });
export const adversaryInput = (a: Drafts["adversary"]): Fields => ({ dropped_items: [...a.dropped_items].sort(byNumber), gap_texts: written(a.gap_texts), library_texts: a.library_texts });
export const refineInput = (findings: number, decided: Drafts["decisions"]): Fields => ({
  decisions: Array.from({ length: findings }, (_, n) => ({ n, accept: decided[n]?.accept === true, reason: (decided[n]?.reason ?? "").trim() })),
});

/** Why a screen cannot be approved yet, or null (the server refuses the same). */
export const blocked = {
  kind: (c: CaseForm) => (!c.kind ? "اختر نوع المذكرة" : !c.client_role ? "اختر صفة موكّلك في القضية" : null),
  facts: (c: CaseForm) =>
    c.facts.trim().length < DRAFT_FACTS_MIN ? `اكتب الوقائع في ${DRAFT_FACTS_MIN.toLocaleString("ar-SA")} حرفاً على الأقل`
      : c.facts.trim().length > DRAFT_FACTS_MAX ? `الوقائع أطول من ${DRAFT_FACTS_MAX.toLocaleString("ar-SA")} حرف — اختصرها` : null,
  analysis: (a: Analysis) => {
    const { issues, defenses } = analysisInput(a) as unknown as Analysis;
    if ([...issues, ...defenses].some((x) => !x.title)) return "اكتب عنواناً لكل مسألة ودفع، أو احذف ما لا تحتاجه";
    return issues.length === 0 ? "أبقِ مسألة واحدة على الأقل" : defenses.length === 0 ? "أبقِ دفعاً واحداً على الأقل" : null;
  },
  own: (list: readonly OwnText[]) => (written(list).some((t) => !t.title || !t.text) ? "اكتب لكل نص أضفته عنواناً ونصاً، أو احذفه" : null),
  sources: (memo: StagedMemoView, w: Drafts["write"]): string | null =>
    blocked.own(w.own_texts) ?? (memo.sources.some((s) => !w.dropped_sids.includes(s.sid)) || written(w.own_texts).length > 0 ? null : "أبقِ نصاً واحداً على الأقل، أو أضف نصاً من عندك"),
};

// ─── approving a stage ──────────────────────────────────────────────────────

/** One spelling of a value: the keys in order, the spaces and the markers as the server stores them, and a signed text by its address. */
function spelled(v: unknown): unknown {
  if (typeof v === "string") return normalizeCitationMarkers(v).replace(/\s+/g, " ").trim();
  if (Array.isArray(v)) return v.map(spelled);
  if (!isObject(v)) return v;
  if ("token" in v) return v.url;
  return Object.fromEntries(Object.keys(v).sort().map((k) => [k, spelled(v[k])]));
}

/** The stage is written already, from the very decisions on the screen: approving moves on, and writes nothing again. */
export function sameAsApproved(memo: StagedMemoView | null, stage: Exclude<StagedStage, "intake">, decisions: Fields): boolean {
  if (!memo?.stages[stage]) return false;
  const { approved } = memo;
  const was = { issues: approved.case, sources: approved.analysis, write: approved.write, adversary: approved.adversary, refine: approved.refine, extraction: {}, najiz: {} }[stage];
  return JSON.stringify(spelled(was)) === JSON.stringify(spelled(decisions));
}

/** A stage's request: his decisions, and each library text he added by its signature. */
export function startInput(stage: StagedStage, decisions: Fields): Fields {
  const { library_texts, ...rest } = decisions;
  return { path: STAGED_PATH, stage, ...rest, ...(library_texts ? { library_texts: rows(library_texts).map((t) => t.token) } : {}) };
}

export const decisionsReady = (findings: number, decided: Readonly<Record<number, Decision | undefined>>): boolean =>
  Array.from({ length: findings }, (_, n) => decided[n]).every((d) => d && (d.accept || d.reason.trim() !== ""));

export function move<T>(list: readonly T[], n: number, by: 1 | -1): T[] {
  const next = [...list];
  if (n + by < 0 || n + by >= next.length) return next;
  [next[n], next[n + by]] = [next[n + by], next[n]];
  return next;
}

// ─── the lawyer's report ────────────────────────────────────────────────────

/** Whether the memo already stands on this library text, by its link. */
export const inSources = (memo: StagedMemoView, url: string): boolean =>
  memo.sources.some((s) => s.url === url && !texts(memo.approved.write?.dropped_sids).includes(s.sid));

/** «تقرير داخلي للمحامي»: what the memo stands on, what found no text, each finding with his decision, and what the refining changed. */
export function reportBlocks(memo: StagedMemoView): Array<{ heading: string; lines: string[] }> {
  const dropped = texts(memo.approved.write?.dropped_sids);
  const extraction = noteOf(memo, "extraction");
  const adversary = noteOf(memo, "adversary");
  const decisions = rows(memo.approved.refine?.decisions);
  const placed = (where: unknown, what: unknown) => [text(where), text(what)].filter(Boolean).join(": ");
  const own = (list: unknown) => rows(list).map((t) => `${text(t.title)} (نص أضافه المحامي)`);
  return [
    { heading: "المصادر المعتمدة", lines: [...memo.sources.filter((s) => !dropped.includes(s.sid)).map((s) => s.title), ...own(memo.approved.write?.own_texts)] },
    { heading: "نقاط بلا نص عند كتابة المسودة", lines: [...rows(noteOf(memo, "sources").missing).map((m) => text(m.what)), ...texts(extraction.gaps)] },
    { heading: "نصوص أُضيفت بعدها لسدّ الفجوات", lines: [...rows(memo.approved.adversary?.library_texts).map((t) => text(t.title)), ...own(memo.approved.adversary?.gap_texts)] },
    { heading: "تعارضات بين النصوص", lines: texts(extraction.conflicts) },
    { heading: "ملاحظات الفاحص وقرار المحامي", lines: [
      text(adversary.verdict),
      ...rows(adversary.findings).map((f, n) => {
        const d = decisions.find((x) => x.n === n);
        return `${placed(f.where, f.issue)}${d ? (d.accept === true ? " — قُبلت" : ` — رُفضت: ${text(d.reason)}`) : ""}`;
      }),
    ] },
    { heading: "ما تغيّر في التنقيح", lines: rows(noteOf(memo, "refine").changes).map((c) => placed(c.where, c.what)) },
  ].map((b) => ({ ...b, lines: b.lines.map((l) => stripCitationMarkers(l).replace(/ {2,}/g, " ").trim()).filter(Boolean) })).filter((b) => b.lines.length > 0);
}
