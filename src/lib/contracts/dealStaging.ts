/**
 * dealStaging.ts — C3 (owner 20 Dec 2026, his preview contracts.html «مهندس العقود»):
 * a contract drafted in two runs of one conversation, with the user between them.
 *
 *   turn 0  stage «deal»   «فهمي للصفقة»: what the contract is, the client's position, the
 *                          risks and the quiet protection clauses. Charged: it pays for the
 *                          whole contract.
 *   turn 1  stage «draft»  after the user answered the six questions and confirmed: the
 *                          contract itself. Free, once.
 *
 * What the second run reads (the parties, the idea, the approved understanding) is taken
 * from the first run as stored (draftFromDeal), never from the browser. A failed run is not
 * a turn, so either stage can be started again. Pure: `node --test` runs it, and both
 * tools.ts and the screens read it.
 */
import { quoteFinder } from "./quoteCheck.ts";

export const DEAL_NOTE_MAX = 1000;
export const DEAL_RISKS_MAX = 6;
export const DEAL_QUIET_MAX = 5;
/** A contract is two runs, and the day's limit counts contracts (runCore). */
export const DEAL_RUNS = 2;

/** Whom the user drafts for. «both»: neither side is his client. */
export const DEAL_SIDES = ["first", "second", "both"] as const;
export type DealSide = (typeof DEAL_SIDES)[number];
export const DEAL_LEVERAGE = ["weak", "balanced", "strong", "unknown"] as const;
export type DealLeverage = (typeof DEAL_LEVERAGE)[number];
export type Protection = "balanced" | "strong" | "max";

/** The answer «as I already said»: allowed only where the first run found the user's own words. */
export const STATED = "stated";

export type DealQuestionId = "protection" | "redlines" | "flexibility" | "relation" | "disputes" | "payment";
export interface DealQuestion {
  id: DealQuestionId;
  label: string;
  options: ReadonlyArray<{ id: string; label: string; hint?: string }>;
  /** More than one answer may be picked («لا شيء محدد» stands alone). */
  multi?: true;
}

/** His six questions and their options, in his words; «لا مقابل مالي» is ours (a policy or an NDA has no payment). */
export const DEAL_QUESTIONS: readonly DealQuestion[] = [
  {
    id: "protection", label: "مستوى الحماية لموكّلك",
    options: [
      { id: "balanced", label: "متوازنة بين الطرفين", hint: "كل طرف مسؤول عن الضرر المباشر المثبت، وبالقدر نفسه." },
      { id: "strong", label: "حماية قوية قابلة للتوقيع", hint: "مسؤولية موكّلك لا تتجاوز ما دُفع خلال اثني عشر شهراً." },
      { id: "max", label: "أقصى حماية", hint: "مسؤولية موكّلك لا تتجاوز ما دُفع خلال ثلاثة أشهر. تحقق من مشروعية هذا السقف قبل اعتماده." },
    ],
  },
  {
    id: "redlines", label: "الخطوط الحمراء", multi: true,
    options: [
      { id: "control", label: "السيطرة على القرارات" },
      { id: "exit", label: "حق الخروج" },
      { id: "cap", label: "سقف المسؤولية" },
      { id: "none", label: "لا شيء محدد" },
    ],
  },
  { id: "flexibility", label: "القابل للتفاوض", options: [{ id: "yes", label: "نعم، مرن" }, { id: "no", label: "لا، متشدد" }] },
  {
    id: "relation", label: "طبيعة العلاقة",
    options: [{ id: "first", label: "أول تعامل" }, { id: "long", label: "علاقة قائمة طويلة" }, { id: "single", label: "صفقة واحدة" }],
  },
  { id: "disputes", label: "فض النزاعات", options: [{ id: "courts", label: "محاكم سعودية" }, { id: "arbitration", label: "تحكيم سعودي" }] },
  {
    id: "payment", label: "طريقة الدفع",
    options: [
      { id: "once", label: "دفعة واحدة" },
      { id: "instalments", label: "دفعات" },
      { id: "advance", label: "مقدم وباقٍ" },
      { id: "milestones", label: "حسب الإنجاز" },
      { id: "unpaid", label: "لا مقابل مالي" },
    ],
  },
];

/** A protection level is one side's: a contract drafted for both sides is balanced, and is not asked about. */
export const dealQuestionsFor = (side: unknown): readonly DealQuestion[] =>
  side === "both" ? DEAL_QUESTIONS.filter((q) => q.id !== "protection") : DEAL_QUESTIONS;

export const DEAL_STAGE_COPY = {
  firstStep: "ابدأ بفهم الصفقة، ثم أكّد لتبدأ الصياغة",
  waitDeal: "لم يكتمل فهم الصفقة بعد — انتظره ثم تابع إلى الصياغة",
  running: "صياغة العقد جارية الآن — ستجده في سجلك",
  done: "اكتملت صياغة هذا العقد، وهو في سجلك — ابدأ عقداً جديداً لصفقة أخرى",
  side: "اختر الطرف الذي تمثّله",
  badInput: "المدخلات غير صالحة",
  note: "ملاحظتك أطول من ١٬٠٠٠ حرف",
  answer: (label: string) => `أجب عن «${label}»`,
} as const;

export interface DealPoint {
  title: string;
  why: string;
}

/** «فهمي للصفقة», as the first run is stored. */
export interface Deal {
  side: DealSide;
  kind: string;
  role: string;
  value_term: string;
  leverage: { level: DealLeverage; why: string };
  risks: DealPoint[];
  quiet: DealPoint[];
  /** The questions the user had already answered, each with his own words. */
  known: Array<{ id: DealQuestionId; quote: string }>;
}

type PriorRun = { input: unknown; output: unknown; status: string };
type Rec = Record<string, unknown>;
type Checked = { ok: true; input: Rec } | { ok: false; error: string };
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const line = (v: unknown, max: number): string => (typeof v === "string" && v.trim().length <= max ? v.trim() : "");
const points = (v: unknown, max: number): DealPoint[] =>
  (Array.isArray(v) ? v : [])
    .flatMap((p) => (isRec(p) && line(p.title, 200) ? [{ title: line(p.title, 200), why: line(p.why, 500) }] : []))
    .slice(0, max);

/** The user's own words: his idea, and the clauses he asked for. */
const ownWords = (input: Rec): string => [input.description, ...(Array.isArray(input.clauses) ? input.clauses : [])].filter((v) => typeof v === "string").join("\n");

/**
 * The first stage's result. A question counts as answered only when the words quoted for it are
 * really the user's (or he chose the court in the wizard); otherwise it is asked. The protection
 * level is always asked: it decides the liability clause.
 */
export function dealOutput(raw: Rec, input: Rec): Rec | null {
  const kind = line(raw.kind, 200);
  const role = line(raw.role, 400);
  const valueTerm = line(raw.value_term, 600);
  const risks = points(raw.risks, DEAL_RISKS_MAX);
  if (!kind || !role || !valueTerm || risks.length === 0) return null;
  const leverage = isRec(raw.leverage) ? raw.leverage : {};
  const inText = quoteFinder(ownWords(input));
  // «والسداد على دفعات» is his words when quoted as «السداد على دفعات».
  const said = (quote: string) => ["", "و", "ف"].some((joined) => inText(joined + quote));
  const court = line(input.court, 200);
  const known = DEAL_QUESTIONS.flatMap(({ id }) => {
    if (id === "protection") return [];
    if (id === "disputes" && court) return [{ id, quote: court }];
    const row = (Array.isArray(raw.known) ? raw.known : []).find((k) => isRec(k) && k.id === id);
    const quote = isRec(row) ? line(row.quote, 300) : "";
    return quote && said(quote) ? [{ id, quote }] : [];
  });
  return {
    stage: "deal",
    side: input.side,
    kind,
    role,
    value_term: valueTerm,
    leverage: { level: DEAL_LEVERAGE.find((l) => l === leverage.level) ?? "unknown", why: line(leverage.why, 500) },
    risks,
    quiet: points(raw.quiet, DEAL_QUIET_MAX),
    known,
    cited: [],
  };
}

/** A finished first stage as stored, or null (a whole contract an older workflow wrote, or none). */
export function storedDeal(output: unknown): Deal | null {
  return isRec(output) && output.stage === "deal" && typeof output.kind === "string" && Array.isArray(output.risks) && Array.isArray(output.quiet) && Array.isArray(output.known)
    ? (output as unknown as Deal)
    : null;
}

/** The second stage carries the user's decisions only: his answers, the quiet clauses he kept, his note. */
export function draftChoices(raw: Rec): Checked {
  const bad: Checked = { ok: false, error: DEAL_STAGE_COPY.badInput };
  if (!isRec(raw.answers)) return bad;
  const answers: Partial<Record<DealQuestionId, string[]>> = {};
  for (const q of DEAL_QUESTIONS) {
    const given = raw.answers[q.id];
    const picked = [...new Set(Array.isArray(given) ? given : given === undefined || given === null ? [] : [given])];
    if (picked.length === 0) continue;
    const stated = picked.length === 1 && picked[0] === STATED;
    if (!stated && picked.some((p) => !q.options.some((o) => o.id === p))) return bad;
    if (picked.length > 1 && (!q.multi || picked.includes("none"))) return bad;
    answers[q.id] = picked as string[];
  }
  const quiet = raw.quiet ?? [];
  if (!Array.isArray(quiet) || quiet.length > DEAL_QUIET_MAX || quiet.some((n) => !Number.isInteger(n) || n < 0)) return bad;
  if (raw.note !== undefined && raw.note !== null && typeof raw.note !== "string") return bad;
  const note = typeof raw.note === "string" ? raw.note.trim() : "";
  if (note.length > DEAL_NOTE_MAX) return { ok: false, error: DEAL_STAGE_COPY.note };
  return { ok: true, input: { stage: "draft", answers, quiet: [...new Set(quiet)], note: note || null } };
}

/** The Arabic refusal of a turn out of order, or null. A run without a stage is the one-run contract of a tab opened before C3. */
export function dealTurn(input: Rec, turn: number, prior: readonly PriorRun[]): string | null {
  if (turn === 0) return input.stage === "draft" ? DEAL_STAGE_COPY.firstStep : null;
  if (prior[0]?.status !== "succeeded") return DEAL_STAGE_COPY.waitDeal;
  if (turn === 1 && input.stage === "draft" && storedDeal(prior[0].output)) return null;
  return prior[turn - 1]?.status === "succeeded" ? DEAL_STAGE_COPY.done : DEAL_STAGE_COPY.running;
}

/** One answer in words: the option's label, or what the user had written himself. */
export function answerText(q: DealQuestion, picked: readonly string[], known: Deal["known"]): string {
  if (picked[0] === STATED) return known.find((k) => k.id === q.id)?.quote ?? "";
  return picked.flatMap((p) => q.options.find((o) => o.id === p)?.label ?? []).join("، ");
}

/** The second run's input: the first one's as stored, the understanding the user approved, and his decisions in words. */
export function draftFromDeal(input: Rec, prior: readonly PriorRun[]): Checked {
  if (input.stage !== "draft") return { ok: true, input };
  const first = prior[0];
  const deal = storedDeal(first?.output);
  if (!first || !isRec(first.input) || !deal) return { ok: false, error: DEAL_STAGE_COPY.firstStep };
  const given = (isRec(input.answers) ? input.answers : {}) as Partial<Record<DealQuestionId, string[]>>;
  const answers: Array<{ question: string; answer: string }> = [];
  for (const q of dealQuestionsFor(first.input.side)) {
    const answer = answerText(q, given[q.id] ?? [], deal.known);
    if (!answer) return { ok: false, error: DEAL_STAGE_COPY.answer(q.label) };
    answers.push({ question: q.label, answer });
  }
  const kept = new Set(Array.isArray(input.quiet) ? input.quiet : []);
  return {
    ok: true,
    input: {
      ...first.input,
      stage: "draft",
      // The wizard's court no longer stands once he chose arbitration.
      ...(given.disputes?.[0] === "arbitration" ? { court: null } : {}),
      protection: first.input.side === "both" ? "balanced" : given.protection?.[0],
      answers,
      deal: { kind: deal.kind, role: deal.role, value_term: deal.value_term, risks: deal.risks },
      quiet: deal.quiet.filter((_, n) => kept.has(n)),
      note: input.note ?? null,
    },
  };
}

/** What the library is searched with for the contract itself: its kind, the risks and the clauses it must cover, then the idea. */
export function draftQuestion(input: Rec): unknown[] {
  const titles = (v: unknown) => (Array.isArray(v) ? v.map((p) => (isRec(p) ? p.title : null)) : []);
  if (input.stage !== "draft") return [input.type_name, input.description];
  return [input.type_name, ...titles(isRec(input.deal) ? input.deal.risks : null), ...titles(input.quiet), input.description];
}
