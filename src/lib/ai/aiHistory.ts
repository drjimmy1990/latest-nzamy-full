/**
 * aiHistory.ts — L11-log «سجلّي» (owner file 03 ل11 and his file-13 row «ل12»,
 * batch l12): the signed-in user's own AI runs, one list for every tool.
 *
 * His rules:
 *   - the log is the USER'S ALONE (client facts are professional secrets):
 *     GET /api/v1/ai/history reads with the service role because
 *     ai_runs.input is column-locked from the session roles (20261027_10), so
 *     its `.eq("user_id", <the session's user>)` IS the access rule — pinned by
 *     aiHistory.test.ts — and the route takes no user id from the request;
 *   - staff never read the question or the answer except of a test account
 *     (runVisibility.staffMaySeeRunOutput);
 *   - a manual delete per run: user_hidden_at is stamped and the question,
 *     the answer and the sources are cleared at once; the money facts stay
 *     (a refund or an invoice still needs them) and the row leaves every list
 *     the user sees;
 *   - a retention the admin sets, 12 months by default
 *     (platform_settings.ai_runs_retention, read by public.ai_runs_retention(),
 *     20261202_40).
 *
 * Each row: the date, the tool, the question, the answer (an excerpt and the
 * link to the full run), the points charged, and «أعد الطرح».
 *
 * Pure, relative imports only — `node --test` loads it.
 */
import { AI_TOOL_LABELS_AR, AI_TOOL_PAGES, aiToolLabelAr } from "./toolLabels.ts";
import { stripCitationMarkers } from "./citationMarkers.ts";
import { DRAFT_KINDS, isDraftKind } from "./draftKinds.ts";
import { isMemoReviewInput, MEMO_REVIEW_PAGE } from "./memoReview.ts";
import { isNegotiationInput, NEGOTIATION_PAGE } from "../contracts/negotiation.ts";
import { isStagedInput, STAGED_PAGE } from "./sayeghStaged.ts";

/** Columns the history reads. Never source_ids / usage / model / error_message. */
export const AI_HISTORY_COLUMNS = "id, tool, status, charged, charged_points, refunded_at, input, output, created_at, conversation_id";
/** The works done in several runs of one conversation («الصائغ المرحلي», «مراجعة المذكرة فقرة فقرة», «مفاوض العقود»), and their pages. */
const MEMO_PAGES: Readonly<Record<string, string>> = { "sayegh-v2": STAGED_PAGE, "brief-check": MEMO_REVIEW_PAGE, "contract-negotiator": NEGOTIATION_PAGE };
export const MEMO_TOOLS = Object.keys(MEMO_PAGES);
/** What a link to such a work says, and what a run of it is. */
export const memoWords = (tool: string): { open: string; part: string } =>
  tool === "contract-negotiator" ? { open: "افتح المفاوضة", part: "هذه جولة من مفاوضة تُقرأ مع جولاتها ومسائلها." }
    : { open: "افتح المذكرة", part: tool === "brief-check" ? "هذه مراجعة تُعرض على فقرات المذكرة." : "هذه مرحلة من مذكرة تُكتب مرحلة بمرحلة." };
/** The page of the work a run is part of; null for a run that stands alone (it has no conversation). */
export const memoHref = (tool: string, conversationId: unknown): string | null =>
  Object.hasOwn(MEMO_PAGES, tool) && isRunId(conversationId) ? `${MEMO_PAGES[tool]}?c=${conversationId}` : null;
/** Such a work is one line here: the run that was paid for (the rest cost nothing). */
export const HISTORY_ONE_LINE_A_MEMO = `and(${MEMO_TOOLS.map((t) => `tool.neq.${t}`).join(",")}),conversation_id.is.null,price_points.gt.0`;
/** Rows per page of «سجلّي». */
export const AI_HISTORY_PAGE = 30;
/** The last runs a tool page shows (his «في صفحة كل أداة آخر 5 معاملات»). */
export const AI_HISTORY_RECENT = 5;
export const AI_HISTORY_QUESTION_MAX = 300;
export const AI_HISTORY_ANSWER_MAX = 400;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isRunId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/** Tools a person can pick in the filter: every labelled tool except the test echo tools. */
export const AI_HISTORY_TOOLS: ReadonlyArray<{ id: string; label: string }> = Object.keys(AI_TOOL_LABELS_AR)
  .filter((id) => !id.startsWith("echo-"))
  .map((id) => ({ id, label: AI_TOOL_LABELS_AR[id] }));

/** A `?tool=` value the list accepts: a labelled tool id, nothing else. */
export function historyToolFilter(v: string | null | undefined): string | null {
  return v && Object.prototype.hasOwnProperty.call(AI_TOOL_LABELS_AR, v) && !v.startsWith("echo-") ? v : null;
}

/** The most tool ids one `?tools=` may name (a merged page runs three at most today). */
export const AI_HISTORY_TOOLS_MAX = 12;

/**
 * l28 Track H: `?tools=a,b` (the tools of one page, aiToolHistory.toolsForPath).
 * Absent → null (no filter). Present → the ids that pass historyToolFilter,
 * each once — possibly none, which lists nothing (never every tool).
 */
export function historyToolsFilter(v: string | null | undefined): string[] | null {
  if (typeof v !== "string") return null;
  const ids: string[] = [];
  for (const raw of v.split(",").slice(0, AI_HISTORY_TOOLS_MAX * 4)) {
    const id = historyToolFilter(raw.trim());
    if (id && !ids.includes(id)) ids.push(id);
    if (ids.length >= AI_HISTORY_TOOLS_MAX) break;
  }
  return ids;
}

/** `?before=` (an ISO time, the oldest row of the previous page) or null. */
export function historyCursor(v: string | null | undefined): string | null {
  if (!v || v.length > 40) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function clip(text: string, max: number): string {
  const clean = stripCitationMarkers(text).replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  let cut = clean.slice(0, max);
  const space = cut.lastIndexOf(" ");
  if (space >= Math.floor(max * 0.6)) cut = cut.slice(0, space);
  return `${cut.replace(/[\s،,.؛:]+$/u, "")}…`;
}

// «body» last (owner v10, 19 Dec 2026, OWN18-07): a letter without a subject is asked by its body.
const QUESTION_KEYS = ["message", "question", "query", "facts", "text", "notes", "subject", "title", "claim", "description", "story", "body"] as const;
const ANSWER_KEYS = ["reply", "answer", "summary", "text", "body", "result", "opinion", "story", "content"] as const;

function firstText(obj: unknown, keys: readonly string[]): string {
  if (typeof obj === "string") return obj;
  if (!isObj(obj)) return "";
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "string" && v.trim()) return v;
  }
  // One level down (a tool that nests its case under one key), then any string field.
  for (const v of Object.values(obj)) {
    if (isObj(v)) {
      for (const k of keys) {
        const inner = v[k];
        if (typeof inner === "string" && inner.trim()) return inner;
      }
    }
  }
  for (const v of Object.values(obj)) if (typeof v === "string" && v.trim().length >= 4) return v;
  return "";
}

/**
 * «صائغ العقود المبسّط» and «صائغ العقود» (contractTypes.ts, which imports
 * icons, so it is not read here): each contract type's name. A test keeps the
 * two lists equal.
 */
export const CONTRACT_TYPE_NAMES_AR: Readonly<Record<string, string>> = Object.freeze({
  rent: "عقد إيجار",
  service: "عقد خدمات",
  employment: "عقد عمل",
  partnership: "اتفاقية شراكة",
  sale: "عقد بيع",
  other: "عقد مخصص",
});

/**
 * v3 item 3 follow-up (13 Dec 2026): a contract-draft run's input
 * ({type, fields:[{label, value}]}, tools.ts contractDraftInput) as the request
 * in words — the contract's name, then every field on its own line. Without it
 * the first string found was the type's English id. null for any other input.
 */
function contractDraftQuestion(input: unknown): string | null {
  if (!isObj(input) || typeof input.type !== "string" || !Array.isArray(input.fields)) return null;
  if (!Object.prototype.hasOwnProperty.call(CONTRACT_TYPE_NAMES_AR, input.type)) return null;
  const lines = input.fields.flatMap((f) =>
    isObj(f) && typeof f.label === "string" && typeof f.value === "string" && f.value.trim() ? [`${f.label.trim()}: ${f.value.trim()}`] : [],
  );
  return [`صياغة ${CONTRACT_TYPE_NAMES_AR[input.type]}`, ...lines].join("\n");
}

/**
 * The same runs' draft ({title, preamble, sections:[{heading, body}]}) as the
 * contract's text — without the app's guidance line. Without it the first
 * string found was the title alone. null for any other output.
 */
function contractDraftAnswer(output: unknown): string | null {
  if (!isObj(output) || typeof output.title !== "string" || !Array.isArray(output.sections)) return null;
  const sections = output.sections.flatMap((x) =>
    isObj(x) && typeof x.heading === "string" && typeof x.body === "string" ? [`${x.heading.trim()}\n${x.body.trim()}`] : [],
  );
  if (sections.length === 0) return null;
  const preamble = typeof output.preamble === "string" ? output.preamble.trim() : "";
  return [output.title.trim(), preamble, ...sections].filter((p) => p).join("\n\n");
}

/** A staged memo's first stage: the facts typed for it, or that it was read from a file; and what it found. */
function stagedQuestion(input: unknown): string | null {
  if (!isStagedInput(input)) return null;
  if (typeof input.facts === "string" && input.facts) return input.facts;
  return `${isDraftKind(input.kind) ? DRAFT_KINDS[input.kind].label : "مذكرة"} من ملف مرفق`;
}
function stagedAnswer(output: unknown): string | null {
  if (!isStagedInput(output)) return null;
  const notes = isObj(output.lawyer_notes) && isObj(output.lawyer_notes.intake) ? output.lawyer_notes.intake : {};
  return String(output.facts_summary ?? notes.brief ?? "");
}

/** A reviewed memo's first run: the memo pasted for it, or that it was read from a file; and what came of it. */
function reviewedQuestion(input: unknown): string | null {
  if (!isMemoReviewInput(input)) return null;
  return Array.isArray(input.paragraphs) ? input.paragraphs.join("\n") : "مذكرة من ملف مرفق";
}
const reviewedAnswer = (output: unknown): string | null =>
  !isMemoReviewInput(output) ? null : output.stage === "read" ? "قُرئت المذكرة من ملفها — افتحها لترى فقراتها ومراجعتها." : String(output.summary ?? "");

/** A negotiation's first round: between whom, and over what. */
function negotiatedQuestion(input: unknown): string | null {
  if (!isNegotiationInput(input) || !Array.isArray(input.issues)) return null;
  const titles = input.issues.map((i) => String((i as { title?: unknown }).title ?? "")).filter(Boolean).join("، ");
  return `تفاوض ${String(input.our_party)}${input.other_party ? ` مع ${String(input.other_party)}` : ""}: ${titles}`;
}

const questionText = (input: unknown): string => stagedQuestion(input) ?? reviewedQuestion(input) ?? negotiatedQuestion(input) ?? contractDraftQuestion(input) ?? firstText(input, QUESTION_KEYS);
const answerText = (output: unknown): string => stagedAnswer(output) ?? reviewedAnswer(output) ?? contractDraftAnswer(output) ?? firstText(output, ANSWER_KEYS);

/** What the user asked, as one line (≤ 300 characters), or "" when the run kept none. */
export function runQuestion(input: unknown): string {
  return clip(questionText(input), AI_HISTORY_QUESTION_MAX);
}

/** The start of the answer (≤ 400 characters), or "" (the full run is behind its link). */
export function runAnswer(output: unknown): string {
  return clip(answerText(output), AI_HISTORY_ANSWER_MAX);
}

export interface AiHistoryItem {
  id: string;
  tool: string;
  toolLabel: string;
  createdAt: string;
  status: string;
  question: string;
  answer: string;
  /** Points charged and not refunded (0 for a free or refunded run). */
  points: number;
  refunded: boolean;
  /** The run's own page (/ai/runs/<id>): the full answer. */
  href: string;
  /** The tool's page for «أعد الطرح», or null when the tool has none (the library assistant opens the library). */
  toolHref: string | null;
}

export function historyItem(row: Record<string, unknown>): AiHistoryItem | null {
  if (!isRunId(row.id) || typeof row.tool !== "string" || typeof row.created_at !== "string") return null;
  const status = typeof row.status === "string" ? row.status : "";
  const charged = row.charged === true && typeof row.charged_points === "number" ? row.charged_points : 0;
  const refunded = typeof row.refunded_at === "string" && row.refunded_at !== "";
  const tool = row.tool;
  const page = Object.prototype.hasOwnProperty.call(AI_TOOL_PAGES, tool) ? AI_TOOL_PAGES[tool] : null;
  return {
    id: row.id,
    tool,
    toolLabel: aiToolLabelAr(tool),
    createdAt: row.created_at,
    status,
    question: runQuestion(row.input),
    // A held "review" row's answer is not its owner's yet (runVisibility.runForViewer).
    answer: status === "succeeded" ? runAnswer(row.output) : "",
    points: refunded ? 0 : charged,
    refunded,
    href: memoHref(tool, row.conversation_id) ?? `/ai/runs/${row.id}`,
    toolHref: page ?? (tool === "library-assistant" ? "/laws" : null),
  };
}

/** l28 Track H: the most characters `?id=` returns of a question or an answer. */
export const AI_HISTORY_DETAIL_MAX = 20_000;

function whole(text: string): string {
  const t = text.trim();
  return t.length <= AI_HISTORY_DETAIL_MAX ? t : t.slice(0, AI_HISTORY_DETAIL_MAX);
}

/**
 * l28 Track H: GET /api/v1/ai/history?id=<run> — one of the user's own runs
 * with the WHOLE question (the session roles can never read ai_runs.input) and
 * the whole answer as stored, instead of the list's excerpts. «أعد الطرح»
 * copies this question. Same rules as historyItem: a held or unfinished run
 * shows no answer.
 */
export function historyDetail(row: Record<string, unknown>): AiHistoryItem | null {
  const item = historyItem(row);
  if (!item) return null;
  return {
    ...item,
    question: whole(questionText(row.input)),
    answer: item.status === "succeeded" ? whole(answerText(row.output)) : "",
  };
}

// ─── retention (his «مدة احتفاظ تُحدَّد … 12 شهراً تُضبط من لوحة الإدارة») ─────

export const AI_RETENTION_SETTING = "ai_runs_retention";
export const AI_RETENTION_DEFAULT_MONTHS = 12;
export const AI_RETENTION_RANGE = Object.freeze({ min: 1, max: 60 });

/** {"months": N} → N; anything else → 12. The SQL function applies the same rule. */
export function parseRetentionMonths(value: unknown): number {
  const m = isObj(value) ? value.months : undefined;
  return typeof m === "number" && Number.isInteger(m) && m >= AI_RETENTION_RANGE.min && m <= AI_RETENTION_RANGE.max
    ? m
    : AI_RETENTION_DEFAULT_MONTHS;
}

/** PATCH /api/v1/admin/settings validator. */
export function retentionSettingIssue(value: unknown): string | null {
  if (!isObj(value) || Object.keys(value).some((k) => k !== "months")) {
    return 'قيمة ai_runs_retention يجب أن تكون بالشكل {"months": 12}';
  }
  const m = value.months;
  return typeof m === "number" && Number.isInteger(m) && m >= AI_RETENTION_RANGE.min && m <= AI_RETENTION_RANGE.max
    ? null
    : `months عدد صحيح من ${AI_RETENTION_RANGE.min} إلى ${AI_RETENTION_RANGE.max}`;
}

/** The columns a user's delete clears; the money facts and dates stay. */
export const AI_RUN_HIDE_CLEARS = Object.freeze({
  input: null,
  output: null,
  citations: null,
  source_ids: null,
  error_message: null,
});

/** Missing column (the SQL of 20261202_40 not run yet): the list works without the delete. */
export function isMissingHiddenColumn(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  return (err.code === "42703" || err.code === "PGRST204") && /user_hidden_at/.test(err.message ?? "user_hidden_at");
}
