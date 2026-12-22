/**
 * memoReview.ts — «مراجعة المذكرة فقرة فقرة» (owner v10, memo-review.html; R5): a memo's gaps, each on the
 * paragraph it is in, with its reason, its basis in the library and the wording that would replace it.
 *
 *   read (a file: its paragraphs, word for word) → review → edit (one paragraph at his request)
 *   (a pasted memo starts at «review»)
 *
 * Each stage is one run of the tool brief-check in one conversation. The one-run review, live for lawyers,
 * is the same tool without a `path`, and nothing here touches it.
 *
 * What a run's input holds is the lawyer's own text: the paragraphs he confirmed, never the model's reading
 * of them. The rules that need the library are in memoReviewSettle.ts.
 *
 * Pure: relative imports only, so `node --test` and the browser both run it.
 */
import { citedSourceIds, normalizeCitationMarkers } from "./citationMarkers.ts";
import { articleRefs } from "./questionRefs.ts";
import type { PriorRun } from "./sayeghStaged.ts";
import type { InputCheck } from "./tools.ts";

export const MEMO_REVIEW_PATH = "paragraphs";
/** Its page; `?c=<conversation>` opens a memo already read or reviewed. */
export const MEMO_REVIEW_PAGE = "/ai/draft/review";
/** False: the super admin alone, whatever the tool's own mode is (it is live). True opens it to whoever has the tool. */
export const MEMO_REVIEW_OPEN = false;

export const MEMO_STAGES = ["read", "review", "edit"] as const;
export type MemoStage = (typeof MEMO_STAGES)[number];

export const MEMO_TEXT_MIN = 200;
/** What a memo of thirty pages holds; a file read past it could not be reviewed, so it is not read either. */
export const MEMO_TEXT_MAX = 90_000;
/** How many paragraphs one review rewrites at his request. */
export const MEMO_EDITS_MAX = 20;
export const EDIT_LIMITS = { paragraph: 8000, beside: 2000, request: 1000 } as const;
const SEARCH_MAX = 3000;
const FINDINGS_MAX = 25;

export const EDIT_WAYS = { shorten: "اختصرها", basis: "اربطها بسند", firmer: "أشدّ نبرة", formal: "أعد صياغتها رسميًا" } as const;
export type EditWay = keyof typeof EDIT_WAYS;

export const MEMO_REVIEW_COPY = {
  invalid: "المدخلات غير صالحة",
  short: "نص المذكرة قصير — ٢٠٠ حرف على الأقل",
  long: `المذكرة أطول من ${MEMO_TEXT_MAX.toLocaleString("ar-SA")} حرف — راجعها على جزأين`,
  request: "اكتب ما تريد تعديله في الفقرة، أو اختر أحد الاختصارات",
  paragraph: "اختر فقرة لا يزيد نصها على ٨٬٠٠٠ حرف",
  order: "راجع المذكرة أولاً، ثم عدّل فقراتها",
  again: "رُوجعت هذه المذكرة — ابدأ مراجعة جديدة لمذكرة أخرى",
  wait: "طلب سابق على هذه المذكرة قيد العمل الآن — انتظر اكتماله",
  edits: `استعملت تعديلات هذه المراجعة كلها (${MEMO_EDITS_MAX.toLocaleString("ar-SA")}) — عدّل الفقرة بنفسك`,
  deleted: "حُذفت هذه المراجعة من سجلّك — ابدأ مراجعة جديدة",
} as const;

type Fields = Record<string, unknown>;
const isObject = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const textOf = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const oneLine = (v: string) => v.replace(/\s+/gu, " ").trim();
const isStage = (v: unknown): v is MemoStage => (MEMO_STAGES as readonly unknown[]).includes(v);

export const isMemoReviewInput = (input: unknown): input is Fields & { stage: MemoStage } =>
  isObject(input) && input.path === MEMO_REVIEW_PATH && isStage(input.stage);

/** The memo's paragraphs: its lines, without the empty ones. */
export function paragraphsOf(text: string): string[] {
  return text.split(/[\r\n\u2028\u2029]+/u).map(oneLine).filter(Boolean);
}
const length = (paragraphs: readonly string[]) => paragraphs.reduce((n, p) => n + p.length + 1, 0);
/** Why a memo cannot be reviewed as it is; null when it can. */
export const memoProblem = (paragraphs: readonly string[]): "short" | "long" | null =>
  length(paragraphs) < MEMO_TEXT_MIN ? "short" : length(paragraphs) > MEMO_TEXT_MAX ? "long" : null;

// ── a quote in its paragraph ────────────────────────────────────────────────

const MARK = /[\u064B-\u0652\u0670\u0640\u200B-\u200F\u2066-\u2069]/u;
const WORD = /[\p{L}\p{N}]/u;
const LETTERS: Readonly<Record<string, string>> = { "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ي", "ة": "ه", "“": '"', "”": '"', "«": '"', "»": '"' };
const fold = (ch: string) => LETTERS[ch] ?? (/[٠-٩]/u.test(ch) ? String(ch.charCodeAt(0) - 0x0660) : ch);

/** The text as two people would type it alike, and where each of its characters stands in it. */
function folded(text: string): { chars: string; at: number[] } {
  let chars = "";
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (MARK.test(ch)) continue;
    if (/\s/u.test(ch)) {
      if (!chars || chars.endsWith(" ")) continue;
      chars += " ";
    } else chars += fold(ch);
    at.push(i);
  }
  return { chars, at };
}

type Place = { start: number; end: number } | "none" | "twice";
/** Where `quote` stands in `paragraph`: once, as whole words; or why nothing can be written there. */
export const locate = (paragraph: string, quote: string): Place => placeIn(paragraph, folded(paragraph), quote);

function placeIn(paragraph: string, text: ReturnType<typeof folded>, quote: string): Place {
  const wanted = folded(quote).chars.trim();
  if (!wanted) return "none";
  const cuts = (inside: string | undefined, outside: string | undefined) => !!inside && !!outside && WORD.test(inside) && WORD.test(outside);
  const places: number[] = [];
  for (let i = text.chars.indexOf(wanted); i >= 0; i = text.chars.indexOf(wanted, i + 1)) {
    const end = i + wanted.length;
    if (!cuts(wanted[0], text.chars[i - 1]) && !cuts(wanted.at(-1), text.chars[end])) places.push(i);
  }
  if (places.length !== 1) return places.length ? "twice" : "none";
  let end = text.at[places[0] + wanted.length - 1] + 1;
  while (end < paragraph.length && MARK.test(paragraph[end])) end++;
  return { start: text.at[places[0]], end };
}

// ── what the library is searched for ────────────────────────────────────────

const REQUESTS_HEAD = /^(?:\S+\s*[-ـ:.)]\s*)?(?:و?لذلك|و?لكل ما سبق|و?بناء على|ال?طلبات|نطلب|نلتمس|يلتمس|يطلب)/u;
const ARGUMENT = ["نظام", "لائح", "ماد", "دفع", "بطلان", "باطل", "سقوط", "تقادم", "اختصاص", "استناد", "سند", "مبدأ", "حيث", "ولما كان", "فسخ", "إخلال", "التزام", "تعويض", "يستحق", "مشروع", "إثبات", "عبء"];

/** The articles the memo names, then what it asks for and what it argues: its first lines are a header and facts. */
export function reviewSearchText(paragraphs: readonly string[], caseType: string): string {
  // Paragraph by paragraph: a number in one never borrows the law named in another.
  const cited = [...new Set(paragraphs.flatMap((p) => articleRefs(p.slice(0, 2000), 10)).map((r) => `المادة ${r.item ?? r.article} من ${r.law}`))].slice(0, 10);
  const from = paragraphs.findIndex((p) => REQUESTS_HEAD.test(p));
  const requests = from < 0 ? [] : paragraphs.slice(from, from + 8).map((p) => p.slice(0, 300));
  const scored = paragraphs.map((p, n) => ({ p, n, score: ARGUMENT.filter((w) => p.includes(w)).length })).filter((x) => from < 0 || x.n < from || x.n >= from + 8);
  const argued = scored.filter((x) => x.score > 1).sort((a, b) => b.score - a.score || a.n - b.n);
  const body = argued.length || requests.length ? argued : scored;
  return [...cited, caseType, ...requests, ...body.map((x) => x.p.slice(0, 500))].filter(Boolean).join("\n").slice(0, SEARCH_MAX);
}

// ── what the browser sends ──────────────────────────────────────────────────

function frameOf(raw: Fields): Fields | null {
  const capacity = textOf(raw.client_capacity, 100);
  const optional = (v: unknown, max: number) => textOf(v, max) || null;
  return capacity ? { client_capacity: capacity, court: optional(raw.court, 150), case_type: optional(raw.case_type, 150), notes: optional(raw.notes, 2000) } : null;
}

/** One stage as the browser sends it (tools.ts brief-check, for an input with a `path`). */
export function memoReviewInput(raw: Fields): InputCheck {
  const refuse = (error: string): InputCheck => ({ ok: false, error });
  if (raw.path !== MEMO_REVIEW_PATH || !isStage(raw.stage)) return refuse(MEMO_REVIEW_COPY.invalid);
  const base = { path: MEMO_REVIEW_PATH, stage: raw.stage };
  if (raw.stage === "edit") {
    const paragraph = typeof raw.paragraph === "string" ? raw.paragraph.trim() : "";
    if (!paragraph || paragraph.length > EDIT_LIMITS.paragraph) return refuse(MEMO_REVIEW_COPY.paragraph);
    const request = textOf(raw.request, EDIT_LIMITS.request);
    const way = typeof raw.way === "string" && Object.hasOwn(EDIT_WAYS, raw.way) ? raw.way : null;
    if ((raw.way !== undefined && !way) || (!way && !request)) return refuse(MEMO_REVIEW_COPY.request);
    const searches = way === "basis" || request !== "";
    return { ok: true, input: {
      ...base, paragraph, before: textOf(raw.before, EDIT_LIMITS.beside), after: textOf(raw.after, EDIT_LIMITS.beside),
      ...(way ? { way } : {}), ...(request ? { request } : {}),
      ...(searches ? { search_text: [request, paragraph].filter(Boolean).join("\n").slice(0, SEARCH_MAX) } : {}),
    } };
  }
  const frame = frameOf(raw);
  if (!frame) return refuse("اختر صفة موكّلك");
  if (raw.stage === "read") return { ok: true, input: { ...base, ...frame } };
  const paragraphs = paragraphsOf(typeof raw.text === "string" ? raw.text : "");
  const wrong = memoProblem(paragraphs);
  if (wrong) return refuse(MEMO_REVIEW_COPY[wrong]);
  return { ok: true, input: { ...base, ...frame, paragraphs, search_text: reviewSearchText(paragraphs, String(frame.case_type ?? "")) } };
}

// ── whose turn it is ────────────────────────────────────────────────────────

const stagesOf = (prior: readonly PriorRun[]) => prior.flatMap((r) => (isMemoReviewInput(r.input) ? [{ stage: r.input.stage, status: r.status, input: r.input }] : []));

/** The refusal of a stage out of its turn, or null (AiToolSpec.checkTurn); a failed run is not among `prior`. */
export function memoReviewTurn(input: Fields, _turn: number, prior: readonly PriorRun[]): string | null {
  if (!isMemoReviewInput(input)) return MEMO_REVIEW_COPY.order;
  const runs = stagesOf(prior);
  // A deleted run keeps its row and loses its words: the price it paid was for that memo.
  if (runs.length < prior.length) return MEMO_REVIEW_COPY.deleted;
  if (runs.some((r) => r.status !== "succeeded")) return MEMO_REVIEW_COPY.wait;
  const count = (stage: MemoStage) => runs.filter((r) => r.stage === stage).length;
  if (input.stage === "read") return runs.length ? MEMO_REVIEW_COPY.again : null;
  if (input.stage === "review") return count("review") ? MEMO_REVIEW_COPY.again : null;
  if (!count("review")) return MEMO_REVIEW_COPY.order;
  return count("edit") >= MEMO_EDITS_MAX ? MEMO_REVIEW_COPY.edits : null;
}

/** An edit is written for the case the review was asked for (AiToolSpec.fromPrior). */
export function memoReviewFromPrior(input: Fields, prior: readonly PriorRun[]): InputCheck {
  if (input.stage !== "edit") return { ok: true, input };
  const review = stagesOf(prior).find((r) => r.stage === "review")?.input;
  if (!review) return { ok: false, error: MEMO_REVIEW_COPY.order };
  return { ok: true, input: { ...input, client_capacity: review.client_capacity, court: review.court ?? null, case_type: review.case_type ?? null } };
}

// ── what a stage answers ────────────────────────────────────────────────────

/** Why a suggested wording is shown and cannot be applied. */
export type Withheld = "quote" | "basis" | "purity" | "long";
export interface MemoFinding {
  /** The paragraph it is on, from 0; null for a note on the memo as a whole. */
  paragraph: number | null;
  severity: "high" | "medium" | "low";
  title: string;
  why: string;
  quote: string;
  /** The sources of this run it stands on; none = «غير متحقق منه». */
  basis: string[];
  action: "replace" | "insert" | "none";
  /** What replaces the quote, or the paragraph added after this one. */
  text: string;
  withheld?: Withheld;
  /** The articles it names that neither the memo nor the texts sent hold. */
  doubtful?: string[];
}

const TEXT_MAX = 4000;
const withoutMarkers = (t: string) => normalizeCitationMarkers(t).replace(/\s*\[S\d{1,3}\]/gu, "").replace(/ +([.،؛:,)])/gu, "$1").trim();
const markersIn = (...texts: string[]) => texts.flatMap((t) => citedSourceIds(normalizeCitationMarkers(t)));
const basisOf = (v: unknown, ...texts: string[]) => [...new Set([...markersIn(...(Array.isArray(v) ? v : []).map((x) => `[${String(x).replace(/[[\]\s]/gu, "")}]`)), ...markersIn(...texts)])];

/** `placeOf`: where a quote stands in the paragraph of that number. */
function findingOf(raw: unknown, count: number, placeOf: (n: number, quote: string) => Place): MemoFinding | null {
  if (!isObject(raw)) return null;
  const title = withoutMarkers(textOf(raw.title, 200));
  if (!title) return null;
  const why = textOf(raw.why, 1200);
  const written = typeof raw.replacement === "string" ? raw.replacement.trim() : "";
  const said = Number.isInteger(raw.paragraph) ? (raw.paragraph as number) - 1 : -1;
  let paragraph = said >= 0 && said < count ? said : null;
  let quote = textOf(raw.quote, 600);
  if (quote && (paragraph === null || placeOf(paragraph, quote) === "none")) {
    const holders = Array.from({ length: count }, (_, n) => n).filter((n) => typeof placeOf(n, quote) === "object");
    if (holders.length === 1) paragraph = holders[0];
  }
  const here = quote && paragraph !== null ? placeOf(paragraph, quote) : "none";
  if (here === "none") quote = "";
  const text = written.split(/\n+/u).map((l) => oneLine(withoutMarkers(l))).filter(Boolean).join("\n");
  const inserts = raw.insert === true;
  const placed = inserts ? paragraph !== null : typeof here === "object";
  const withheld: Withheld | null = !text ? null : text.length > TEXT_MAX ? "long" : placed ? null : "quote";
  return {
    paragraph, severity: raw.severity === "high" || raw.severity === "low" ? raw.severity : "medium", title, why: withoutMarkers(why), quote,
    basis: basisOf(raw.basis, why, written), action: !text || withheld ? "none" : inserts ? "insert" : "replace", text: text.slice(0, TEXT_MAX),
    ...(withheld ? { withheld } : {}),
  };
}

/** One stage's answer, marked with its stage; null when it is not one (AiToolSpec.validateOutput). */
export function memoReviewOutput(raw: unknown, input: Fields): Fields | null {
  if (!isObject(raw) || !isStage(input.stage)) return null;
  const mark = { path: MEMO_REVIEW_PATH, stage: input.stage };
  if (input.stage === "read") {
    const paragraphs = (Array.isArray(raw.paragraphs) ? raw.paragraphs : []).flatMap((p) => (typeof p === "string" ? paragraphsOf(p) : []));
    if (memoProblem(paragraphs)) return null;
    const unreadable = (Array.isArray(raw.unreadable) ? raw.unreadable : []).map((u) => textOf(u, 300)).filter(Boolean).slice(0, 20);
    return { ...mark, paragraphs, unreadable };
  }
  if (input.stage === "edit") {
    const written = typeof raw.text === "string" ? raw.text : "";
    const note = textOf(raw.note, 600);
    const text = oneLine(withoutMarkers(written));
    if (text.length > EDIT_LIMITS.paragraph || (!text && !note)) return null;
    return { ...mark, text, note: withoutMarkers(note), basis: basisOf(raw.basis, note, written) };
  }
  const summary = withoutMarkers(textOf(raw.summary, 3000));
  if (!summary) return null;
  const paragraphs = (Array.isArray(input.paragraphs) ? input.paragraphs : []) as string[];
  const texts = paragraphs.map(folded);
  const placeOf = (n: number, quote: string) => placeIn(paragraphs[n], texts[n], quote);
  const findings = (Array.isArray(raw.findings) ? raw.findings : []).map((f) => findingOf(f, paragraphs.length, placeOf)).filter((f) => f !== null).slice(0, FINDINGS_MAX);
  return { ...mark, summary, findings };
}
