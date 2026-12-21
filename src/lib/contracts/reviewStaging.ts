/**
 * reviewStaging.ts — C2 (owner 20 Dec 2026, his preview contracts.html): the
 * contract review in two runs of one conversation, with the user between them.
 *
 *   turn 0  stage «map»      reads the contract: its clauses, the articles that
 *                            govern it, and which clauses may break a mandatory
 *                            rule. Charged: it pays for the whole review.
 *   turn 1  stage «clauses»  after the user approved the map: the clause review
 *                            and the report. Free, once.
 *
 * What the second run reads — the contract, the party, the map — is taken from
 * the first run as stored (clausesFromMap, and runCore's filesFromFirstTurn),
 * never from the browser. A failed run is not a turn, so either stage can be
 * started again. Pure: `node --test` runs it, and tools.ts mounts it.
 */
import type { CitationResult } from "../ai/citationCheck.ts";
import type { MandatoryFlag } from "./reviewLevels.ts";
import { onlyConfirmed } from "./reviewVerdict.ts";

/** His first three modes; the fourth («دليل المواقف») needs a stored playbook (C6). */
export const REVIEW_MODES = ["quick", "focused", "full"] as const;
export type ReviewMode = (typeof REVIEW_MODES)[number];
export const REVIEW_FOCUS_MAX = 4;
export const REVIEW_MAP_CLAUSES_MAX = 80;
export const REVIEW_NOTE_MAX = 1000;
/** A review is two runs, and the day's limit counts reviews (runCore). */
export const REVIEW_RUNS = 2;

export const REVIEW_STAGE_COPY = {
  firstStep: "ابدأ بقراءة العقد وخريطته، ثم تابع إلى مراجعة البنود",
  waitMap: "لم تكتمل خريطة العقد بعد — انتظرها ثم تابع إلى البنود",
  running: "مراجعة البنود جارية الآن — ستجد تقريرها في سجلك",
  done: "اكتملت مراجعة هذا العقد، وتقريرها في سجلك — ابدأ مراجعة جديدة لعقد آخر",
  keepOne: "أبقِ بنداً واحداً على الأقل في المراجعة",
  badInput: "المدخلات غير صالحة",
  focus: "اختر محوراً واحداً على الأقل، وأربعة على الأكثر",
  note: "ملاحظتك أطول من ١٬٠٠٠ حرف",
} as const;

export interface MapClause {
  ref: string;
  title: string;
  category: string;
  mandatory?: { status: MandatoryFlag; basis?: string; note?: string };
}

type PriorRun = { input: unknown; output: unknown; status: string };
type Rec = Record<string, unknown>;
type Checked = { ok: true; input: Rec } | { ok: false; error: string };
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

/** What the first stage adds to the review's input: the mode, and the axes «الفحص البؤري» looks at. */
export function mapChoices(raw: Rec, categories: readonly string[]): Checked {
  const mode = raw.mode ?? "full";
  if (!(REVIEW_MODES as readonly unknown[]).includes(mode)) return { ok: false, error: REVIEW_STAGE_COPY.badInput };
  if (mode !== "focused") return { ok: true, input: { stage: "map", mode } };
  const focus = [...new Set(Array.isArray(raw.focus) ? raw.focus : [])];
  if (focus.length < 1 || focus.length > REVIEW_FOCUS_MAX || focus.some((f) => !categories.includes(f as string))) {
    return { ok: false, error: REVIEW_STAGE_COPY.focus };
  }
  return { ok: true, input: { stage: "map", mode, focus } };
}

/** The second stage carries the user's decisions only: the clauses he took out, and his note. */
export function clausesChoices(raw: Rec): Checked {
  const skip = raw.skip ?? [];
  if (!Array.isArray(skip) || skip.length > REVIEW_MAP_CLAUSES_MAX || skip.some((n) => !Number.isInteger(n) || n < 0)) {
    return { ok: false, error: REVIEW_STAGE_COPY.badInput };
  }
  if (raw.note !== undefined && raw.note !== null && typeof raw.note !== "string") return { ok: false, error: REVIEW_STAGE_COPY.badInput };
  const note = typeof raw.note === "string" ? raw.note.trim() : "";
  if (note.length > REVIEW_NOTE_MAX) return { ok: false, error: REVIEW_STAGE_COPY.note };
  return { ok: true, input: { stage: "clauses", skip: [...new Set(skip)], note: note || null } };
}

/** The stored clauses of a finished map, or null (a full review an older workflow wrote, or none). */
export function mapClauses(output: unknown): MapClause[] | null {
  return isRec(output) && output.stage === "map" && Array.isArray(output.map) && output.map.length > 0 ? (output.map as MapClause[]) : null;
}

/** The Arabic refusal of a turn out of order, or null. A run without a stage is the one-run review of a tab opened before C2. */
export function reviewTurn(input: Rec, turn: number, prior: readonly PriorRun[]): string | null {
  if (turn === 0) return input.stage === "clauses" ? REVIEW_STAGE_COPY.firstStep : null;
  if (prior[0]?.status !== "succeeded") return REVIEW_STAGE_COPY.waitMap;
  if (turn === 1 && input.stage === "clauses" && mapClauses(prior[0].output)) return null;
  return prior[turn - 1]?.status === "succeeded" ? REVIEW_STAGE_COPY.done : REVIEW_STAGE_COPY.running;
}

/** A clause's flag without a reference the library did not confirm: the second run would be refused for repeating it. */
function soundFlag(flag: NonNullable<MapClause["mandatory"]>, checks: readonly CitationResult[]): NonNullable<MapClause["mandatory"]> {
  const keep = (text: string | undefined) => (text && onlyConfirmed(text, checks) ? text : undefined);
  const basis = keep(flag.basis);
  const note = keep(flag.note);
  return { status: flag.status, ...(basis ? { basis } : {}), ...(note ? { note } : {}) };
}

/**
 * The second run's input: the first one's as stored, the clauses the user kept, and
 * his note. A clause flagged against a mandatory rule cannot be left out: the card
 * would then clear a contract whose breach the first stage had found.
 */
export function clausesFromMap(input: Rec, prior: readonly PriorRun[]): Checked {
  if (input.stage !== "clauses") return { ok: true, input };
  const first = prior[0];
  const all = mapClauses(first?.output);
  if (!first || !isRec(first.input) || !all) return { ok: false, error: REVIEW_STAGE_COPY.firstStep };
  const checks = isRec(first.output) && Array.isArray(first.output.citation_check) ? (first.output.citation_check as CitationResult[]) : [];
  const skip = new Set(Array.isArray(input.skip) ? input.skip : []);
  const isSkipped = (c: MapClause, n: number) => skip.has(n) && !c.mandatory;
  const approved = all.filter((c, n) => !isSkipped(c, n)).map((c) => (c.mandatory ? { ...c, mandatory: soundFlag(c.mandatory, checks) } : c));
  if (approved.length === 0) return { ok: false, error: REVIEW_STAGE_COPY.keepOne };
  return {
    ok: true,
    input: {
      ...first.input,
      stage: "clauses",
      note: typeof input.note === "string" && input.note.trim() ? input.note.trim() : null,
      approved,
      skipped: all.filter(isSkipped).map(mapClauseName),
    },
  };
}

/** «البند ٤ — المسؤولية»; the title alone when the contract does not number its clauses. */
export const mapClauseName = (c: Pick<MapClause, "ref" | "title">): string => (c.title && c.title !== c.ref ? `${c.ref} — ${c.title}` : c.ref);

/** «الفحص البؤري» opens with the clauses outside its axes unticked; a flagged clause always stays. */
export function startingSkip(map: readonly MapClause[], mode: unknown, focus: unknown): number[] {
  if (mode !== "focused" || !Array.isArray(focus)) return [];
  const out = map.flatMap((c, n) => (c.mandatory || focus.includes(c.category) ? [] : [n]));
  return out.length < map.length ? out : [];
}

const AR_DIGITS = /[٠-٩]/g;
/** «البند ٤»، «بند 4.» and «4» name the same clause. */
export function clauseKey(ref: unknown): string {
  return String(ref ?? "")
    .normalize("NFKC")
    .replace(AR_DIGITS, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^(?:ال)?(?:بند|ماده|فقره)\s+/, "");
}

/**
 * The first stage's mandatory-rule flags on the second stage's clauses. A flag is never
 * lost between them: one the reply left out, or softened from «مخالف» to «يحتاج تحقق», is
 * put back on the clause of the same number, and a flagged clause the reply dropped is
 * added. Its level is then the app's: high for a breach, medium for a doubt.
 */
export function carryFlags(clauses: readonly Rec[], approved: unknown): Rec[] {
  const out = clauses.map((c) => ({ ...c }));
  const strength = (c: Rec) => (isRec(c.mandatory) ? (c.mandatory.status === "breach" ? 2 : 1) : 0);
  for (const flagged of Array.isArray(approved) ? (approved as MapClause[]) : []) {
    const flag = flagged?.mandatory;
    if (!flag) continue;
    const key = clauseKey(flagged.ref);
    const same = out.filter((c) => key !== "" && clauseKey(c.ref) === key);
    if (same.some((c) => strength(c) >= (flag.status === "breach" ? 2 : 1))) continue;
    if (same.length > 0) {
      (same.find((c) => strength(c) > 0) ?? same[0]).mandatory = { ...flag };
      continue;
    }
    const risk = flag.status === "breach" ? "high" : "medium";
    out.push({
      ref: flagged.ref,
      quote: "",
      category: flagged.category,
      risk,
      level: risk,
      issue: flag.note || "ظهرت على هذا البند علامة في فحص القواعد الآمرة، ولم تكتب له المراجعة ملاحظة أخرى.",
      defensive_edit: "",
      negotiating_edit: "",
      mandatory: { ...flag },
    });
  }
  return out;
}

/** The clauses the user left out, but for one the reply reviewed anyway: a finding is shown, not hidden, and not called left out too. */
export function stillSkipped(clauses: readonly Rec[], skipped: unknown): string[] {
  const said = new Set(clauses.map((c) => clauseKey(c.ref)));
  return (Array.isArray(skipped) ? (skipped as string[]) : []).filter((name) => !said.has(clauseKey(name.split(" — ")[0])));
}

/** The approved clauses the report says nothing about, by name: the user is told, not left to think they passed. */
export function unmentioned(clauses: readonly Rec[], approved: unknown): string[] {
  const said = new Set(clauses.map((c) => clauseKey(c.ref)));
  return (Array.isArray(approved) ? (approved as MapClause[]) : []).filter((c) => !said.has(clauseKey(c.ref))).map(mapClauseName);
}

/** What the library is searched with for the second stage: the contract's kind, the worries, and the clauses, flagged ones first. */
export function clausesQuestion(input: Rec): string[] {
  const approved = Array.isArray(input.approved) ? (input.approved as MapClause[]) : [];
  return [
    input.contract_type,
    input.concerns,
    ...approved.filter((c) => c?.mandatory).map((c) => [c.title, c.mandatory?.basis, c.mandatory?.note].filter(Boolean).join(" ")),
    ...approved.filter((c) => !c?.mandatory).map((c) => c?.title),
  ].filter((v): v is string => typeof v === "string" && v.trim() !== "");
}
