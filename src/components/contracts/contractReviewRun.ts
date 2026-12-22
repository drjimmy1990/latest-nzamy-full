/**
 * The AI contract review: what /ai/contracts sends to the run and how it reads the
 * report back. The run validates both ends again (tools.ts contractReviewInput /
 * contractReviewOutput); these only shape them. The library's verdict on each cited
 * article arrives as `citation_check`, and the model's `cited` list is gone by then.
 *
 * Pure (relative `.ts` imports of pure modules), so `node --test` runs it.
 */
import { CONTRACT_REVIEW_PASTE_MAX, CONTRACT_REVIEW_PASTE_MIN, CONTRACTS_PRO_TYPES, REVIEW_CATEGORIES, REVIEW_RISKS, REVIEW_STANCES } from "../../lib/ai/tools.ts";
import { aiSkippedNote, isAiReadable, pasteState, splitAiReadable } from "../ai/aiReadable.ts";
import type { CitationVerdict } from "../ai/CitationCheckList";
import { citationNoteAr } from "../../lib/ai/citationLabels.ts";
import { mandatoryFlag, REVIEW_LEVEL_AR, REVIEW_LEVELS, reviewLevel, type MandatoryFlag, type ReviewLevel } from "../../lib/contracts/reviewLevels.ts";
import {
  changeLists, confirmedArticle, hasLevels, levelOf, MANDATORY_AR, mandatoryResult, onlyConfirmed, recommendation, RECOMMENDATION_AR,
  riskScore, SCORE_LEGEND_AR, VERDICT_NOTE_AR, type ClauseDecision, type Decisions,
} from "../../lib/contracts/reviewVerdict.ts";
import { REVIEW_MODES, type MapClause, type ReviewMode } from "../../lib/contracts/reviewStaging.ts";

export type ReviewRisk = (typeof REVIEW_RISKS)[number];
export type ReviewCategory = (typeof REVIEW_CATEGORIES)[number];
export type ReviewStance = (typeof REVIEW_STANCES)[number];

/** l28 item D (owner ٩): the negotiation stances beside «تعديل تفاوضي», in the owner's words. */
export const REVIEW_STANCES_TITLE_AR = "مواقف التفاوض";
export const REVIEW_STANCE_AR: Readonly<Record<ReviewStance, string>> = { firm: "حازم", balanced: "متوازن", flexible: "مرن" };
export const REVIEW_FALLBACK_AR = "الموقف الاحتياطي";

export const REVIEW_RISK_AR: Readonly<Record<ReviewRisk, string>> = { high: "مرتفعة", medium: "متوسطة", low: "منخفضة" };
export const REVIEW_CATEGORY_AR: Readonly<Record<ReviewCategory, string>> = {
  obligations: "الالتزامات",
  payment: "المقابل والسداد",
  liability: "المسؤولية",
  termination: "الإنهاء والفسخ",
  dispute: "تسوية النزاعات",
  confidentiality: "السرية",
  ip: "الملكية الفكرية",
  compliance: "الامتثال",
  other: "أخرى",
};

/** C2: the owner's first three modes, in his words; his fourth («دليل المواقف») needs a stored playbook. */
export const REVIEW_MODE_AR: Readonly<Record<ReviewMode, string>> = { quick: "التصفية السريعة", focused: "الفحص البؤري", full: "التدقيق الشامل" };
export const REVIEW_MODE_HINT_AR: Readonly<Record<ReviewMode, string>> = {
  quick: "أخطر ١٠ بنود على من تمثّله.",
  focused: "محاور تحددها أنت.",
  full: "كل البنود التي تعتمدها: حتى ٢٠ بنداً فيها خطر، ومعها البنود المحايدة.",
};

export interface ReviewScope {
  mode: ReviewMode;
  focus: ReviewCategory[];
}

/** What the first run is started for: the map, in the user's mode. */
export const reviewScopeInput = (scope: ReviewScope): Record<string, unknown> => ({
  stage: "map",
  mode: scope.mode,
  ...(scope.mode === "focused" ? { focus: scope.focus } : {}),
});

export interface ContractReviewClause {
  ref: string;
  quote: string;
  category: ReviewCategory;
  risk: ReviewRisk;
  issue: string;
  defensive_edit: string;
  negotiating_edit: string;
  /** l28 D: only when the reply had any (a run stored before l28 has none). */
  stances?: Partial<Record<ReviewStance, string>>;
  fallback?: string;
  /** C1: only in a review made with the levels. */
  level?: ReviewLevel;
  mandatory?: { status: MandatoryFlag; basis?: string; note?: string };
  /** C1: whether the pasted contract has these words; absent when the contract was a file. */
  quote_in_text?: boolean;
  /** C2: the article the remark rests on, in a review of two stages. */
  basis?: string;
}

export interface MissingClause {
  title: string;
  why: string;
  basis?: string;
  wording?: string;
}

export interface ContractReview {
  summary: string;
  overall_risk: ReviewRisk;
  clauses: ContractReviewClause[];
  missing: MissingClause[];
  citation_check: CitationVerdict[];
  /** C2: the review followed an approved map; what the user left out of it, and what the report does not mention. */
  staged?: true;
  skipped?: string[];
  unmentioned?: string[];
}

/** C2: the first stage's result. The clauses keep their places: the second run is told them by number. */
export interface ContractMap {
  contractType: string | null;
  summary: string;
  clauses: Array<MapClause & { category: ReviewCategory }>;
  mode: ReviewMode;
  focus: ReviewCategory[];
  citation_check: CitationVerdict[];
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

function stancesOf(v: unknown): Partial<Record<ReviewStance, string>> | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Partial<Record<ReviewStance, string>> = {};
  for (const stance of REVIEW_STANCES) {
    const t = text((v as Record<string, unknown>)[stance]);
    if (t) out[stance] = t;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
function mandatoryOf(v: unknown): ContractReviewClause["mandatory"] {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const m = v as Record<string, unknown>;
  const status = mandatoryFlag(m.status);
  if (!status) return undefined;
  const basis = text(m.basis);
  const note = text(m.note);
  return { status, ...(basis ? { basis } : {}), ...(note ? { note } : {}) };
}

function missingOf(m: Record<string, unknown>): MissingClause {
  const basis = text(m.basis);
  const wording = text(m.wording);
  return { title: str(m.title), why: str(m.why), ...(basis ? { basis } : {}), ...(wording ? { wording } : {}) };
}

const categoryOf = (v: unknown): ReviewCategory => ((REVIEW_CATEGORIES as readonly unknown[]).includes(v) ? (v as ReviewCategory) : "other");
const names = (v: unknown): string[] => (Array.isArray(v) ? v.filter((t): t is string => typeof t === "string" && t.trim() !== "") : []);
const verdicts = (v: unknown): CitationVerdict[] => (Array.isArray(v) ? (v as CitationVerdict[]) : []);

const isRisk = (v: unknown): v is ReviewRisk => (REVIEW_RISKS as readonly unknown[]).includes(v);

/** The run's input from the review wizard's answers. A pasted contract is added by the page. */
export function contractReviewInput(s: { rPartyFocus: string; rFears: string; rOtherParty: string; contractType: string }): Record<string, unknown> {
  const type = Object.prototype.hasOwnProperty.call(CONTRACTS_PRO_TYPES, s.contractType) ? CONTRACTS_PRO_TYPES[s.contractType] : null;
  return {
    represented_party: s.rPartyFocus.trim(),
    concerns: s.rFears.trim() || null,
    other_party: s.rOtherParty.trim() || null,
    contract_type: type,
  };
}

export type ContractReviewSource =
  | { kind: "file"; fileIds: string[]; left: string[]; pasteIgnored: boolean }
  | { kind: "paste"; text: string; left: string[] }
  | { kind: "none"; reason: string };

/**
 * What one run reads: the tool takes one contract. The first file the model can open,
 * or the pasted text when the server may send it. `left` names the files that stay
 * out, and `reason` says why nothing can run, so no button promises a run that the
 * server would refuse.
 */
export function contractReviewSource(
  attachments: ReadonlyArray<{ documentId: string; name: string }>,
  pasted: string,
  textFiles: boolean,
): ContractReviewSource {
  const { ids, skipped } = splitAiReadable(attachments, textFiles);
  const paste = pasteState(pasted, { min: CONTRACT_REVIEW_PASTE_MIN, max: CONTRACT_REVIEW_PASTE_MAX });
  if (ids.length > 0) {
    const readable = attachments.filter((a) => isAiReadable(a.name, textFiles)).map((a) => a.name);
    return { kind: "file", fileIds: [ids[0]], left: [...readable.slice(1), ...skipped], pasteIgnored: !paste.empty };
  }
  if (textFiles && paste.ok) return { kind: "paste", text: pasted.trim(), left: skipped };
  if (!paste.empty && !textFiles) {
    return { kind: "none", reason: "المراجعة الذكية تقرأ ملف PDF أو صورة، والنص الملصق يصل إلى طلب الفريق فقط. ارفع العقد ملفاً لمراجعته آلياً." };
  }
  if (paste.tooShort) return { kind: "none", reason: "النص الملصق قصير — الصق العقد كاملاً (١٠٠ حرف على الأقل)" };
  if (paste.tooLong) return { kind: "none", reason: "النص الملصق أطول من ٤٥٬٠٠٠ حرف (١٥ صفحة) — ارفعه ملفاً" };
  if (skipped.length > 0) {
    return { kind: "none", reason: textFiles ? aiSkippedNote(skipped) : "ملف Word لا يُقرأ آلياً — ارفع العقد بصيغة PDF أو صورة، أو اطلب مراجعة الفريق أدناه." };
  }
  return { kind: "none", reason: "ارفع ملف العقد في الخطوة السابقة." };
}

export function asContractReview(output: Record<string, unknown> | null): ContractReview | null {
  if (!output || typeof output.summary !== "string" || !isRisk(output.overall_risk) || !Array.isArray(output.clauses)) return null;
  const clauses: ContractReviewClause[] = [];
  for (const c of output.clauses as Array<Record<string, unknown> | null>) {
    if (!c || !isRisk(c.risk) || typeof c.issue !== "string") continue;
    const clause: ContractReviewClause = {
      ref: str(c.ref),
      quote: str(c.quote),
      category: categoryOf(c.category),
      risk: c.risk,
      issue: c.issue,
      defensive_edit: str(c.defensive_edit),
      negotiating_edit: str(c.negotiating_edit),
    };
    const stances = stancesOf(c.stances);
    if (stances) clause.stances = stances;
    const fallback = text(c.fallback);
    if (fallback) clause.fallback = fallback;
    const level = reviewLevel(c.level);
    if (level) clause.level = level;
    const mandatory = mandatoryOf(c.mandatory);
    if (mandatory) clause.mandatory = mandatory;
    if (typeof c.quote_in_text === "boolean") clause.quote_in_text = c.quote_in_text;
    const basis = text(c.basis);
    if (basis) clause.basis = basis;
    clauses.push(clause);
  }
  if (clauses.length === 0) return null;
  const missing = Array.isArray(output.missing)
    ? (output.missing as Array<Record<string, unknown> | null>).filter((m) => m && typeof m.title === "string").map((m) => missingOf(m!))
    : [];
  return {
    summary: output.summary,
    overall_risk: output.overall_risk,
    clauses,
    missing,
    citation_check: verdicts(output.citation_check),
    ...(output.stage === "clauses" ? { staged: true as const, skipped: names(output.skipped), unmentioned: names(output.unmentioned) } : {}),
  };
}

export function asContractMap(output: Record<string, unknown> | null): ContractMap | null {
  if (!output || output.stage !== "map" || typeof output.summary !== "string" || !Array.isArray(output.map) || output.map.length === 0) return null;
  const clauses = (output.map as Array<Record<string, unknown> | null>).map((c, n) => {
    const mandatory = mandatoryOf(c?.mandatory);
    return { ref: text(c?.ref) ?? `بند ${(n + 1).toLocaleString("ar-SA")}`, title: str(c?.title), category: categoryOf(c?.category), ...(mandatory ? { mandatory } : {}) };
  });
  return {
    contractType: text(output.contract_type) ?? null,
    summary: output.summary,
    clauses,
    mode: REVIEW_MODES.find((m) => m === output.mode) ?? "full",
    focus: REVIEW_CATEGORIES.filter((c) => Array.isArray(output.focus) && output.focus.includes(c)),
    citation_check: verdicts(output.citation_check),
  };
}

export const UNPROVEN_BASIS_AR = "غير متحقق منه";

/**
 * C2 (the owner's «السند» per clause): the article a remark rests on with the library's
 * word on it, or «غير متحقق منه». Null in a review made in one run, whose remarks were
 * never asked for one, and for a clause whose mandatory rule is already its basis.
 */
export function basisLine(r: ContractReview, c: ContractReviewClause): string | null {
  if (!r.staged) return null;
  if (!c.basis) return c.mandatory?.basis ? null : `${UNPROVEN_BASIS_AR} — لم تُربط هذه الملاحظة بمادة من مكتبة نظامي`;
  const article = onlyConfirmed(c.basis, r.citation_check) ? confirmedArticle(c.basis, r.citation_check) : null;
  if (!article) return `${c.basis} — ${UNPROVEN_BASIS_AR}`;
  return `${c.basis} — ${article.status === "amended" ? "معدّلة، راجع نصها الحالي في المكتبة" : "سارية في مكتبة نظامي"}`;
}

export const SKIPPED_CLAUSES_AR = "بنود استبعدتَها من المراجعة";
export const UNMENTIONED_CLAUSES_AR = "بنود لم يذكر التقرير عنها شيئاً، ولا يعني ذلك خلوها من الخطر";

export function reviewRiskCounts(r: ContractReview): { high: number; medium: number; low: number } {
  const counts = { high: 0, medium: 0, low: 0 };
  for (const c of r.clauses) counts[c.risk] += 1;
  return counts;
}

/** Clauses by category and risk word, in the registry's order, without the empty rows. */
export function reviewRiskMatrix(r: ContractReview): Array<{ category: ReviewCategory; high: number; medium: number; low: number }> {
  return REVIEW_CATEGORIES.flatMap((category) => {
    const row = { category, high: 0, medium: 0, low: 0 };
    for (const c of r.clauses) if (c.category === category) row[c.risk] += 1;
    return row.high + row.medium + row.low > 0 ? [row] : [];
  });
}

/** C1: clauses by category and level, in the registry's order, without the empty rows. */
export function reviewLevelMatrix(r: ContractReview): Array<{ category: ReviewCategory; counts: Record<ReviewLevel, number> }> {
  return REVIEW_CATEGORIES.flatMap((category) => {
    const inIt = r.clauses.filter((c) => c.category === category);
    if (inIt.length === 0) return [];
    const counts = Object.fromEntries(REVIEW_LEVELS.map((l) => [l, inIt.filter((c) => levelOf(c) === l).length])) as Record<ReviewLevel, number>;
    return [{ category, counts }];
  });
}

export type MissingDecisions = Readonly<Record<number, "approved" | "ignored" | undefined>>;

export const clauseTitle = (c: ContractReviewClause, n: number): string => c.ref || `بند ${(n + 1).toLocaleString("ar-SA")}`;

/** The edit a decision stands for; null for «تجاهل», no decision, or an own edit since erased. */
export function approvedEdit(c: ContractReviewClause, decision: ClauseDecision | undefined, own: string | undefined): string | null {
  const edit = decision === "defensive" ? c.defensive_edit : decision === "negotiating" ? c.negotiating_edit : decision === "manual" ? own : undefined;
  return edit?.trim() || null;
}

/** The decisions that stand: one that names an edit no longer there is no decision. */
export function standingDecisions(r: ContractReview, decisions: Decisions, manual: Record<number, string>): Decisions {
  return Object.fromEntries(
    r.clauses.flatMap((c, n) => (decisions[n] === "ignored" || approvedEdit(c, decisions[n], manual[n]) ? [[n, decisions[n]]] : [])),
  );
}

/** One line of «يجب تعديله» / «يُنصح بتعديله»: the clause, its level, its mandatory flag, and what the user did. */
export function changeLine(r: ContractReview, n: number, decisions: Decisions): string {
  const c = r.clauses[n];
  const flag = mandatoryResult(c, r.citation_check).result;
  const done = decisions[n] === "ignored" ? " (تجاهلتَه)" : decisions[n] ? " (اعتُمد التعديل)" : "";
  return [clauseTitle(c, n), REVIEW_LEVEL_AR[levelOf(c)], ...(flag === "clear" ? [] : [MANDATORY_AR[flag]])].join(" — ") + done;
}

/** The card, the score and the two lists, as they stand after the user's decisions. */
function verdictText(r: ContractReview, decisions: Decisions): string[] {
  const lists = changeLists(r.clauses, r.citation_check);
  const list = (title: string, items: number[]) => (items.length > 0 ? [[title, ...items.map((n) => `- ${changeLine(r, n, decisions)}`)].join("\n")] : []);
  return [
    [
      `التوصية: ${RECOMMENDATION_AR[recommendation(r.clauses, r.citation_check, decisions)]}`,
      `درجة المخاطر: ${riskScore(r.clauses, decisions).toLocaleString("ar-SA")} (${SCORE_LEGEND_AR})`,
      VERDICT_NOTE_AR,
    ].join("\n"),
    ...list("يجب تعديله:", lists.must),
    ...list("يُنصح بتعديله:", lists.should),
  ];
}

const VERDICT_AR: Readonly<Record<CitationVerdict["status"], string>> = {
  ok: "سارية",
  amended: "معدّلة",
  repealed: "ملغاة",
  pending: "لم يبدأ نفاذ نظامها بعد",
  not_found: "غير موجودة في المكتبة",
  unchecked: "لم يُتحقق منها",
};

function missingLine(m: MissingClause, decision: "approved" | "ignored" | undefined): string {
  const lines = [m.why ? `- ${m.title}: ${m.why}` : `- ${m.title}`];
  if (m.basis) lines.push(`  السند: ${m.basis}`);
  if (decision === "ignored") lines.push("  قرارك: تجاهل هذا البند");
  else if (m.wording) lines.push(`  ${decision === "approved" ? "الصياغة المعتمدة" : "صياغة مقترحة"}: ${m.wording}`);
  return lines.join("\n");
}

/**
 * The report as one text: what the page copies and saves, and what the Word file is
 * made from (AiResultActions). A manual edit replaces that clause's two edits
 * («تحل محل الاقتراحين»); the negotiation stances stay, after them, when present.
 * C1: a review with levels opens with the card, the score and the two lists, and an
 * edit the user approved goes alone.
 */
export function contractReviewText(r: ContractReview, manual: Record<number, string>, chosen: Decisions = {}, gaps: MissingDecisions = {}): string {
  const levels = hasLevels(r.clauses);
  const decisions = standingDecisions(r, chosen, manual);
  const parts = levels
    ? ["مراجعة العقد", r.summary, ...verdictText(r, decisions)]
    : [`مراجعة العقد — الخطورة العامة: ${REVIEW_RISK_AR[r.overall_risk]}`, r.summary];
  r.clauses.forEach((c, n) => {
    const own = manual[n]?.trim();
    const approved = approvedEdit(c, decisions[n], own);
    const rating = levels ? `المستوى: ${REVIEW_LEVEL_AR[levelOf(c)]}` : `الخطورة: ${REVIEW_RISK_AR[c.risk]}`;
    const lines = [`${clauseTitle(c, n)} — ${REVIEW_CATEGORY_AR[c.category]} — ${rating}`];
    if (c.quote) lines.push(`النص: ${c.quote}`);
    lines.push(`الملاحظة: ${c.issue}`);
    const basis = basisLine(r, c);
    if (basis) lines.push(`السند: ${basis}`);
    if (c.mandatory) lines.push(["قاعدة آمرة: " + MANDATORY_AR[mandatoryResult(c, r.citation_check).result], c.mandatory.basis, c.mandatory.note].filter(Boolean).join(" — "));
    if (decisions[n] === "ignored") lines.push("قرارك: تجاهل هذا البند");
    else if (approved) lines.push(`التعديل المعتمد: ${approved}`);
    else if (own) lines.push(`تعديلي: ${own}`);
    else {
      if (c.defensive_edit) lines.push(`تعديل دفاعي: ${c.defensive_edit}`);
      if (c.negotiating_edit) lines.push(`تعديل تفاوضي: ${c.negotiating_edit}`);
    }
    const stances = REVIEW_STANCES.flatMap((s) => (c.stances?.[s] ? [`${REVIEW_STANCE_AR[s]}: ${c.stances[s]}`] : []));
    if (stances.length > 0) lines.push(`${REVIEW_STANCES_TITLE_AR}: ${stances.join(" | ")}`);
    if (c.fallback) lines.push(`${REVIEW_FALLBACK_AR}: ${c.fallback}`);
    parts.push(lines.join("\n"));
  });
  if (r.missing.length > 0) parts.push(["بنود ناقصة:", ...r.missing.map((m, n) => missingLine(m, gaps[n]))].join("\n"));
  for (const [title, list] of [[SKIPPED_CLAUSES_AR, r.skipped], [UNMENTIONED_CLAUSES_AR, r.unmentioned]] as const) {
    if (list && list.length > 0) parts.push([`${title}:`, ...list.map((name) => `- ${name}`)].join("\n"));
  }
  if (r.citation_check.length > 0) parts.push(["المواد المذكورة وحالتها في مكتبة نظامي:", ...r.citation_check.map((c) => `- ${c.cited}: ${citationNoteAr(c) ?? VERDICT_AR[c.status] ?? VERDICT_AR.unchecked}`)].join("\n"));
  return parts.join("\n\n");
}
