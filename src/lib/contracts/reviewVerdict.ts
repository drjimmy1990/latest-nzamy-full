/**
 * reviewVerdict.ts — C1 «مراجعة العقود»: the card, the score and the lists the
 * app computes from the reviewed clauses. The model never writes them.
 *
 * The rule is the owner's (Q9, 20 Dec 2026, and his preview contracts.html): an
 * open clause that breaks a mandatory rule → «لا توقّع قبل التعديل»; an open
 * critical clause → «وقّع بشروط»; otherwise «وقّع». The score adds the weights
 * of the open clauses: approving the alternative or ignoring a clause takes it
 * out. A sum of weights, never a percentage (owner ١٩٣).
 *
 * A «مخالف» counts as a breach only when the article it names is confirmed by
 * the library's check of the run (citation_check). Without one it is shown as
 * «يحتاج تحقق», and the card goes no lower than «وقّع بشروط» (04:47). The
 * model's own «يحتاج تحقق» does not stop signing, as in the owner's preview.
 * The article is found with the checker's own reading of the reference
 * (documentRefs / sameLawKey), not by comparing free text.
 */
import { documentRefs, sameLawKey, type CitationResult, type CitedRef } from "../ai/citationCheck.ts";
import { REVIEW_LEVEL_WEIGHT, type MandatoryFlag, type ReviewLevel } from "./reviewLevels.ts";

export interface VerdictClause {
  /** Absent in a run made before C1: its level is its risk. */
  level?: ReviewLevel;
  risk: "high" | "medium" | "low";
  mandatory?: { status: MandatoryFlag; basis?: string; note?: string };
}

/** What the user did with a clause: the edit he took (ours or his own), or set the clause aside. */
export type ClauseDecision = "defensive" | "negotiating" | "manual" | "ignored";
export type Decisions = Readonly<Record<number, ClauseDecision | undefined>>;

export type MandatoryResult = "breach" | "check" | "clear";
export const MANDATORY_AR: Readonly<Record<MandatoryResult, string>> = {
  breach: "مخالف", check: "يحتاج تحقق", clear: "لا تعارض ظاهر",
};

export type Recommendation = "dont_sign" | "conditional" | "sign";
export const RECOMMENDATION_AR: Readonly<Record<Recommendation, string>> = {
  dont_sign: "لا توقّع قبل التعديل", conditional: "وقّع بشروط", sign: "وقّع",
};

/** Under the card: whose decision it is, who computed it, and what it takes for granted. */
export const VERDICT_NOTE_AR =
  "القرار للمحامي. تحسب المنصة البطاقة ودرجة المخاطر من مستويات البنود المفتوحة وفحص القواعد الآمرة، ولا يكتبهما الذكاء الاصطناعي. وتفترضان أن كل تعديل اعتمدته أُدخل في العقد قبل التوقيع.";
/** In place of the card, for a review made before the levels. */
export const NO_VERDICT_AR = "أُجريت هذه المراجعة قبل إضافة مستويات البنود، فلا بطاقة توصية فيها ولا درجة مخاطر.";
export const SCORE_LEGEND_AR = "مجموع أوزان البنود المفتوحة، لا نسبة: حرج ١٠ · مرتفع ٥ · متوسط ٣ · منخفض ١ · محايد ٠ · لصالح الموكل −٢";

export const levelOf = (c: VerdictClause): ReviewLevel => c.level ?? c.risk;

/** The review was made by the prompt that rates levels; an older one has no level, so it gets no card. */
export const hasLevels = (clauses: readonly VerdictClause[]): boolean => clauses.some((c) => c.level !== undefined);

const refKeysOf = (law: string, article: number, long?: string) => [...new Set([long ?? law, law])].map((name) => `${sameLawKey(name)}:${article}`);

function confirmedRef(ref: CitedRef, checks: readonly CitationResult[]): CitationResult | null {
  const keys = new Set(refKeysOf(ref.law, ref.article, ref.long));
  return checks.find((k) => (k.status === "ok" || k.status === "amended") && refKeysOf(k.law, k.article).some((key) => keys.has(key))) ?? null;
}

/** The library's confirmed verdict (in force or amended) for the article a breach names, or null. */
export function confirmedArticle(basis: string | undefined, checks: readonly CitationResult[]): CitationResult | null {
  if (!basis) return null;
  for (const ref of documentRefs([basis], { contract: true })) {
    const hit = confirmedRef(ref, checks);
    if (hit) return hit;
  }
  return null;
}

/** C2: every article the text names is confirmed (a text that names none passes). */
export const onlyConfirmed = (text: string, checks: readonly CitationResult[]): boolean =>
  documentRefs([text], { contract: true }).every((ref) => confirmedRef(ref, checks) !== null);

/** `unproven`: the model said «مخالف» and the library confirmed no article for it. */
export function mandatoryResult(c: VerdictClause, checks: readonly CitationResult[]): { result: MandatoryResult; article: CitationResult | null; unproven: boolean } {
  if (!c.mandatory) return { result: "clear", article: null, unproven: false };
  const article = confirmedArticle(c.mandatory.basis, checks);
  const claimed = c.mandatory.status === "breach";
  return { result: claimed && article ? "breach" : "check", article, unproven: claimed && !article };
}

const isOpen = (n: number, decisions: Decisions) => decisions[n] === undefined;

/** The sum of the open clauses' weights. */
export function riskScore(clauses: readonly VerdictClause[], decisions: Decisions): number {
  return clauses.reduce((sum, c, n) => (isOpen(n, decisions) ? sum + REVIEW_LEVEL_WEIGHT[levelOf(c)] : sum), 0);
}

export function recommendation(clauses: readonly VerdictClause[], checks: readonly CitationResult[], decisions: Decisions): Recommendation {
  let result: Recommendation = "sign";
  clauses.forEach((c, n) => {
    if (!isOpen(n, decisions)) return;
    const m = mandatoryResult(c, checks);
    if (m.result === "breach") result = "dont_sign";
    else if (result !== "dont_sign" && (m.unproven || levelOf(c) === "critical")) result = "conditional";
  });
  return result;
}

/** «يجب تعديله»: a confirmed breach or a critical clause; «يُنصح بتعديله»: high, medium, or a breach not confirmed. */
export function changeLists(clauses: readonly VerdictClause[], checks: readonly CitationResult[]): { must: number[]; should: number[] } {
  const must: number[] = [];
  const should: number[] = [];
  clauses.forEach((c, n) => {
    const level = levelOf(c);
    const m = mandatoryResult(c, checks);
    if (m.result === "breach" || level === "critical") must.push(n);
    else if (level === "high" || level === "medium" || m.unproven) should.push(n);
  });
  return { must, should };
}

/** «أخطر بند الآن»: the first open clause among «يجب تعديله», or null. */
export function worstOpenClause(clauses: readonly VerdictClause[], checks: readonly CitationResult[], decisions: Decisions): number | null {
  return changeLists(clauses, checks).must.find((n) => isOpen(n, decisions)) ?? null;
}

/**
 * Whether the user decides on a clause. A neutral or favourable one has nothing to change,
 * unless it carries a mandatory flag: left without buttons, it would hold the card for good.
 */
export const canDecide = (c: VerdictClause): boolean => !!c.mandatory || !["neutral", "favourable"].includes(levelOf(c));
