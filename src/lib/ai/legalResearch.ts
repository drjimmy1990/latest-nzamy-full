/**
 * legalResearch.ts — «البحث القانوني» (OP-2; owner Q10-RS and his v10 preview).
 *
 * The owner's fixed order: الجواب ← جدول المراجع (then the three layers) ← الفجوات ← حالة الجاهزية
 * والتسليم. The model finds and describes; the code decides what a reference IS: its layer from the
 * library's own kind, its status from the library, and whether its words were matched letter for letter
 * to the text the workflow was sent (the workflow says so per quote; an unmatched one is never shown as
 * the law's words). One view feeds the screen, the copied text and the Word file.
 *
 * Pure: `node --test` reads it.
 */
import type { DocBlock } from "../docx/ooxml.ts";
import type { InputCheck } from "./tools.ts";
import type { RetrievalLimits } from "./retrieval.ts";
import { citedSourceIds, stripCitationMarkers } from "./citationMarkers.ts";
import { statusPill } from "./citationStatus.ts";
import { JUDICIAL_NONE_AR, NOT_VERIFIED_AR } from "./sectionDocument.ts";

export const LEGAL_RESEARCH_TOOL = "legal-research";
/** Provisional (the consultation's price: the same single call) until the owner names one; the tool is off until then. */
export const LEGAL_RESEARCH_PRICE = 100;

export const RESEARCH_QUESTION_MIN = 20;
export const RESEARCH_QUESTION_MAX = 6000;
export const RESEARCH_POSITION_MAX = 600;
const KEYWORDS_MAX = 10;
const KEYWORD_MAX = 60;
/** «غير محدود» on the form: as many as one search takes. Never above the citation gate's laws (MAX_LAWS). */
export const RESEARCH_REFS_MAX = 15;
export const RESEARCH_REFS = [5, 10, RESEARCH_REFS_MAX] as const;

export const RESEARCH_SECTIONS = ["laws", "judgments", "decrees", "fiqh"] as const;
export type ResearchSection = (typeof RESEARCH_SECTIONS)[number];
export const RESEARCH_SECTION_AR: Readonly<Record<ResearchSection, string>> = {
  laws: "الأنظمة واللوائح",
  judgments: "الأحكام والمبادئ القضائية",
  decrees: "المراسيم والأوامر",
  fiqh: "المراجع الفقهية",
};
/** The library kinds each section holds (retrieval.ts SourceKind). */
const KIND_SECTION: Readonly<Record<string, ResearchSection>> = { article: "laws", principle: "judgments", decree: "decrees", feqh: "fiqh" };

export { JUDICIAL_NONE_AR, NOT_VERIFIED_AR };
export const RESEARCH_DISCLAIMER_AR = "مادة بحثية — لا رأي نهائي. المحامي يعتمد قبل الاستعمال.";
export const COMPARE_NOT_RUN_AR = "البحث المقارن لا يُجرى آلياً: مكتبة نظامي تحوي الأنظمة السعودية وحدها. اطلبه من فريق نظامي.";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** Trimmed text of at most `max` characters; "" when there is none, null when it is longer. */
const text = (v: unknown, max: number): string | null => {
  const t = typeof v === "string" ? v.trim() : "";
  return t.length > max ? null : t;
};
const clip = (v: unknown, max: number): string => {
  const t = typeof v === "string" ? v.trim() : "";
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};
const lines = (v: unknown, count: number, max: number): string[] =>
  Array.isArray(v) ? v.map((x) => clip(x, max)).filter(Boolean).slice(0, count) : [];

// ── input ────────────────────────────────────────────────────────────────────

export interface ResearchForm {
  researchType: string;
  description: string;
  keywords: readonly string[];
  /** The form's chips; «قاعدة نظامي» is the whole library. */
  sources: Readonly<{ nzamy: boolean; laws: boolean; judgments: boolean; decrees: boolean }>;
  limit: "5" | "10" | "unlimited";
  direction: "general" | "directed";
  position: string;
}

/** What the page sends. The server checks it again (legalResearchInput). */
export function researchRunInput(f: ResearchForm): Record<string, unknown> {
  const s = f.sources;
  return {
    research_type: f.researchType,
    question: f.description.trim(),
    keywords: f.keywords.map((k) => k.trim()).filter(Boolean),
    sections: s.nzamy ? [...RESEARCH_SECTIONS] : [...(s.laws ? ["laws"] : []), ...(s.judgments ? ["judgments"] : []), ...(s.decrees ? ["decrees"] : [])],
    max_refs: f.limit === "5" ? 5 : f.limit === "10" ? 10 : RESEARCH_REFS_MAX,
    direction: f.direction,
    position: f.direction === "directed" ? f.position.trim() : null,
  };
}

export function legalResearchInput(raw: unknown): InputCheck {
  const no = (error: string): InputCheck => ({ ok: false, error });
  if (!isObject(raw)) return no("المدخلات غير صالحة");
  if (raw.research_type === "compare") return no(COMPARE_NOT_RUN_AR);
  if (raw.research_type !== "topic" && raw.research_type !== "text") return no("اختر نوع البحث");
  const question = text(raw.question, RESEARCH_QUESTION_MAX);
  if (!question || question.length < RESEARCH_QUESTION_MIN) {
    return no(`اكتب موضوع البحث أو نصه (من ${RESEARCH_QUESTION_MIN.toLocaleString("ar-SA")} إلى ${RESEARCH_QUESTION_MAX.toLocaleString("ar-SA")} حرف)`);
  }
  const keywords = raw.keywords ?? [];
  if (!Array.isArray(keywords) || keywords.length > KEYWORDS_MAX || keywords.some((k) => !text(k, KEYWORD_MAX))) return no(`الكلمات المفتاحية ${KEYWORDS_MAX.toLocaleString("ar-SA")} على الأكثر، وكل منها ${KEYWORD_MAX.toLocaleString("ar-SA")} حرفاً على الأكثر`);
  const sections = raw.sections;
  if (!Array.isArray(sections) || sections.length === 0) return no("اختر مصدراً واحداً على الأقل من مصادر البحث");
  if (sections.some((s) => !(RESEARCH_SECTIONS as readonly unknown[]).includes(s))) return no("مصادر البحث غير صالحة");
  if (!(RESEARCH_REFS as readonly unknown[]).includes(raw.max_refs)) return no("حد النتائج غير صالح");
  if (raw.direction !== "general" && raw.direction !== "directed") return no("اختر اتجاه البحث");
  const position = raw.direction === "directed" ? text(raw.position, RESEARCH_POSITION_MAX) : null;
  if (raw.direction === "directed" && !position) return no("اكتب الموقف الذي تريد البحث في سنده");
  return {
    ok: true,
    input: {
      research_type: raw.research_type, question, keywords: keywords.map((k) => (k as string).trim()),
      sections: RESEARCH_SECTIONS.filter((s) => sections.includes(s)), max_refs: raw.max_refs, direction: raw.direction, position,
    },
  };
}

/** Out of ten places: how many each section takes when all four are searched. */
const SHARE: Readonly<Record<ResearchSection, number>> = { laws: 5, judgments: 3, decrees: 1, fiqh: 1 };

/** The references asked for, shared out over the chosen sections: one each at least, the rest by share. */
export function researchLimits(input: Record<string, unknown>): RetrievalLimits {
  const chosen = RESEARCH_SECTIONS.filter((s) => Array.isArray(input.sections) && input.sections.includes(s));
  const max = typeof input.max_refs === "number" ? input.max_refs : 10;
  const got: Record<ResearchSection, number> = { laws: 0, judgments: 0, decrees: 0, fiqh: 0 };
  for (const s of chosen) got[s] = 1;
  for (let left = max - chosen.length; left > 0 && chosen.length > 0; left--) {
    // The section furthest below its share takes the next place; a tie goes to the first (the laws).
    got[chosen.reduce((a, b) => (got[b] / SHARE[b] < got[a] / SHARE[a] ? b : a))]++;
  }
  return { laws: got.laws, principles: got.judgments, ...(got.decrees ? { decrees: got.decrees } : {}), ...(got.fiqh ? { feqh: got.fiqh } : {}) };
}

// ── output ───────────────────────────────────────────────────────────────────

const CERTAINTY_AR: Readonly<Record<string, string>> = { firm: "مؤكد بنص صريح", likely: "راجح", unsettled: "محل نظر" };
const SUPPORT_AR: Readonly<Record<string, string>> = {
  supported: "الموقف مدعوم بما وُجد في المكتبة",
  partly: "الموقف مدعوم في جزء منه",
  unsupported: "الموقف غير مدعوم بما وُجد في المكتبة",
};
const MATCH_AR: Readonly<Record<string, string>> = { direct: "مباشر", near: "قريب", general: "عام" };

export interface ResearchRef { sid: string; quote: string; gist: string; match: string }
export interface ResearchOutput {
  answer: string;
  certainty: string;
  support: string | null;
  refs: ResearchRef[];
  text_layer: string;
  applied_layer: string;
  analysis: string;
  procedure: string;
  against: string[];
  gaps: string[];
  needs: string[];
  /** What was asked, from the run's own input: a stored run shows and exports it. */
  asked: { question: string; position: string | null; sections: ResearchSection[] };
  /** The searches the app ran and when: the workflow copies them from its package, never from the model. */
  searched: string[];
  searched_at: string | null;
}

const LAYER_MAX = 8000;

/** What may be stored. An answer is needed; a word outside the lists falls to the most careful one. */
export function legalResearchOutput(raw: unknown, input: Record<string, unknown>): Record<string, unknown> | null {
  if (!isObject(raw)) return null;
  const answer = text(raw.answer, 4000);
  const layers = [raw.text_layer, raw.applied_layer, raw.analysis, raw.procedure].map((v) => text(v, LAYER_MAX));
  if (!answer || layers.some((l) => l === null)) return null;
  const refs: ResearchRef[] = [];
  for (const r of Array.isArray(raw.refs) ? raw.refs : []) {
    if (!isObject(r) || typeof r.sid !== "string" || !/^S\d{1,3}$/.test(r.sid) || refs.some((x) => x.sid === r.sid)) continue;
    // Words the workflow did not match to the library's text are not kept: they could pass for the law's own.
    const quote = r.quoted === true ? text(r.quote, 1500) ?? "" : "";
    refs.push({ sid: r.sid, quote, gist: clip(r.gist, 600), match: typeof r.match === "string" && Object.hasOwn(MATCH_AR, r.match) ? r.match : "general" });
    if (refs.length >= RESEARCH_REFS_MAX) break;
  }
  const out: ResearchOutput = {
    answer,
    certainty: typeof raw.certainty === "string" && Object.hasOwn(CERTAINTY_AR, raw.certainty) ? raw.certainty : "unsettled",
    support: input.direction === "directed" ? (typeof raw.support === "string" && Object.hasOwn(SUPPORT_AR, raw.support) ? raw.support : "unsupported") : null,
    refs,
    text_layer: layers[0]!, applied_layer: layers[1]!, analysis: layers[2]!, procedure: layers[3]!,
    against: lines(raw.against, 8, 600),
    gaps: lines(raw.gaps, 10, 600),
    needs: lines(raw.needs, 10, 400),
    asked: {
      question: clip(input.question, 300),
      position: input.direction === "directed" ? clip(input.position, RESEARCH_POSITION_MAX) : null,
      sections: RESEARCH_SECTIONS.filter((s) => Array.isArray(input.sections) && input.sections.includes(s)),
    },
    searched: lines(raw.searched, 4, 80),
    searched_at: typeof raw.searched_at === "string" && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(raw.searched_at) ? raw.searched_at : null,
  };
  return { ...out };
}

/** A run's stored output as a research, or null when it is another tool's. */
export function asResearch(output: Record<string, unknown> | null | undefined): ResearchOutput | null {
  if (!isObject(output) || typeof output.answer !== "string" || !Array.isArray(output.refs) || typeof output.text_layer !== "string" || !isObject(output.asked)) return null;
  return output as unknown as ResearchOutput;
}

// ── the view: one for the screen, the copy and Word ──────────────────────────

/** A citation as the run stored it (CitedAnswer.Citation). */
export interface ResearchCitation { sid: string; kind: string; title: string; url: string; status?: string }

export interface ResearchRow {
  n: number;
  sid: string;
  title: string;
  url: string;
  kindLabel: string;
  layer: string;
  /** The library's own status of an article; «—» for a text that has none. */
  status: string;
  textKind: "نص" | "مضمون";
  /** The library's words when matched, else the description. */
  text: string;
  match: string;
  /** Its words were matched, and an article is in force as it reads. */
  confirmed: boolean;
  /** Why it still needs a check, or "". */
  check: string;
}

export interface ResearchView {
  question: string;
  position: string | null;
  answer: string;
  answerUnsupported: boolean;
  certainty: string;
  support: string | null;
  rows: ResearchRow[];
  textLayer: string;
  textUnsupported: boolean;
  applied: string;
  analysis: string;
  procedure: string;
  against: string[];
  gaps: string[];
  needs: string[];
  searchedLine: string;
  ready: ResearchRow[];
  toCheck: ResearchRow[];
  unverified: number;
}

const KIND_AR: Readonly<Record<string, string>> = { article: "نظام أو لائحة", principle: "مبدأ أو حكم قضائي", decree: "مرسوم أو أمر", feqh: "مرجع فقهي" };
const LAYER_AR: Readonly<Record<string, string>> = { article: "نص", decree: "نص", principle: "تطبيق قضائي", feqh: "استئناس فقهي" };
const NO_STATUS_AR = "غير مذكورة في المكتبة";

function rowOf(c: ResearchCitation, ref: ResearchRef | undefined, n: number): ResearchRow {
  const article = c.kind === "article";
  const pill = article ? statusPill(c.status) : null;
  const quote = ref?.quote ?? "";
  const inForce = !article || c.status === "active";
  const check = c.status === "repealed" && article ? "مادة ملغاة، لا يُستشهد بها"
    : c.status === "amended" && article ? "مادة معدّلة، راجع نصها الحالي"
    : c.status === "pending" && article ? "لم يبدأ نفاذ نظامها بعد، راجع النظام الساري"
    : !inForce ? "المكتبة لا تذكر حالة سريانها"
    : !quote ? "لم يُنقل نصها بحروفه، افتحها قبل الاستشهاد" : "";
  return {
    n, sid: c.sid, title: c.title, url: c.url,
    kindLabel: KIND_AR[c.kind] ?? "مرجع",
    layer: LAYER_AR[c.kind] ?? "نص",
    status: article ? pill?.label ?? NO_STATUS_AR : "—",
    textKind: quote ? "نص" : "مضمون",
    text: quote || ref?.gist || "—",
    match: MATCH_AR[ref?.match ?? ""] ?? "—",
    confirmed: check === "",
    check,
  };
}

const when = (iso: string | null): string => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : ` في ${d.toLocaleDateString("ar-SA-u-ca-gregory", { timeZone: "Asia/Riyadh", year: "numeric", month: "long", day: "numeric" })}`;
};

export function researchView(out: ResearchOutput, cites: readonly ResearchCitation[]): ResearchView {
  const bySid = new Map(cites.map((c) => [c.sid, c]));
  const listed = out.refs.filter((r) => bySid.has(r.sid));
  const order = [...listed.map((r) => r.sid), ...cites.map((c) => c.sid).filter((sid) => !listed.some((r) => r.sid === sid))];
  const rows = order.map((sid, i) => rowOf(bySid.get(sid)!, listed.find((r) => r.sid === sid), i + 1));
  const cited = (s: string, kind?: string) => citedSourceIds(s).some((sid) => bySid.has(sid) && (!kind || bySid.get(sid)!.kind === kind));

  const { sections } = out.asked;
  const used = new Set(cites.map((c) => KIND_SECTION[c.kind]));
  const procedure = cited(out.procedure) ? out.procedure : "";
  const toCheck = rows.filter((r) => !r.confirmed);
  const gaps = [
    ...out.gaps,
    ...sections.filter((s) => !used.has(s)).map((s) => `لا تستند هذه النتيجة إلى شيء من قسم «${RESEARCH_SECTION_AR[s]}» مع أنه ضمن ما اخترته.`),
    ...(procedure ? [] : ["لم يُعثر في النصوص على سند في الجهة المختصة أو المواعيد أو الشروط الإجرائية."]),
    ...toCheck.map((r) => `المرجع ${r.n.toLocaleString("ar-SA")} (${r.title}): ${r.check}.`),
  ];
  const searchedLine = [
    `بحثت المنصة في مكتبة نظامي وحدها${sections.length ? ` (${sections.map((s) => RESEARCH_SECTION_AR[s]).join("، ")})` : ""}${when(out.searched_at)}`,
    out.searched.length ? `، بعبارات: ${out.searched.map((q) => `«${q}»`).join("، ")}` : "",
    ". عدم العثور على نص فيها لا يعني انتفاء وجوده.",
  ].join("");
  return {
    question: out.asked.question,
    position: out.asked.position,
    answer: out.answer,
    answerUnsupported: !cited(out.answer),
    certainty: CERTAINTY_AR[out.certainty === "firm" && !rows.some((r) => r.confirmed) ? "likely" : out.certainty] ?? CERTAINTY_AR.unsettled,
    support: out.support ? SUPPORT_AR[out.support] ?? null : null,
    rows,
    textLayer: out.text_layer,
    textUnsupported: !cited(out.text_layer),
    applied: cited(out.applied_layer, "principle") ? out.applied_layer : JUDICIAL_NONE_AR,
    analysis: out.analysis,
    procedure,
    against: out.against,
    gaps,
    needs: out.needs,
    searchedLine,
    ready: rows.filter((r) => r.confirmed),
    toCheck,
    unverified: toCheck.length,
  };
}

export const RESEARCH_TABLE_HEAD = ["م", "المرجع", "نوعه", "الطبقة", "حداثته", "النص أو المضمون", "مطابقته للمسألة", "الحالة"] as const;

const plain = (s: string) => stripCitationMarkers(s).trim();
const verdict = (r: ResearchRow) => (r.confirmed ? "مُتحقَّق" : "يحتاج تحققاً");
/** What passes to the next tool or to the lawyer: ready, to check, and asked of him. */
export const researchHandoff = (v: ResearchView): string[] => [
  v.ready.length ? `جاهز للاستشهاد: ${v.ready.map((r) => r.title).join("؛ ")}.` : "لا مرجع جاهز للاستشهاد دون مراجعة.",
  ...(v.toCheck.length ? [`يحتاج تحققاً قبل الاستشهاد: ${v.toCheck.map((r) => r.title).join("؛ ")}.`] : []),
  ...v.needs.map((n) => `مطلوب من المحامي: ${plain(n)}`),
];
/** The Word file: the owner's four sections in his order, the table as a table, no source markers. */
export function researchBlocks(v: ResearchView): DocBlock[] {
  const para = (s: string): DocBlock[] => plain(s).split(/\n+/).map((t) => t.trim()).filter(Boolean).map((t) => ({ kind: "para", text: t }));
  const part = (heading: string, body: string, unsupported = false): DocBlock[] =>
    body ? [{ kind: "heading", text: heading }, ...para(body), ...(unsupported ? para(NOT_VERIFIED_AR) : [])] : [];
  const list = (items: string[]): DocBlock[] => (items.length ? [{ kind: "list", items: items.map(plain), ordered: false }] : []);
  return [
    { kind: "title", text: "بحث قانوني" },
    ...para(`موضوع البحث: ${v.question}`),
    ...(v.position ? para(`الموقف المطلوب البحث في سنده: ${v.position}`) : []),
    ...part("أولاً: الجواب", v.answer, v.answerUnsupported),
    ...para(`درجة الجزم: ${v.certainty}${v.support ? ` · ${v.support}` : ""}`),
    { kind: "heading", text: "ثانياً: جدول المراجع" },
    {
      kind: "table", header: [...RESEARCH_TABLE_HEAD],
      rows: v.rows.map((r) => [r.n.toLocaleString("ar-SA"), r.title, r.kindLabel, r.layer, r.status, `${r.textKind}: ${plain(r.text)}`, r.match, verdict(r)]),
    },
    ...part("ما يقوله النص", v.textLayer, v.textUnsupported),
    ...part("كيف طبّقه القضاء", v.applied),
    ...part("الجهة والمواعيد والشروط", v.procedure),
    ...part("التحليل (رأي بحثي)", v.analysis),
    { kind: "heading", text: "ثالثاً: الفجوات" },
    ...list(v.gaps),
    ...(v.against.length ? [...para("ما يعارض:"), ...list(v.against)] : []),
    ...para(v.searchedLine),
    { kind: "heading", text: "رابعاً: حالة الجاهزية والتسليم" },
    ...list(researchHandoff(v)),
    ...para(RESEARCH_DISCLAIMER_AR),
  ];
}

/** The copied text: the same blocks, a table row on one line. */
export function researchText(v: ResearchView): string {
  return researchBlocks(v).flatMap((b): string[] => {
    if (b.kind === "table") return b.rows.map((r) => r.map((cell, i) => (i === 0 ? `${cell}.` : i === 1 ? cell : `${b.header[i]}: ${cell}`)).join(" · ").replace(". · ", ". "));
    if (b.kind === "list") return b.items.map((x) => `- ${x}`);
    if (b.kind === "signature") return b.lines;
    return [b.kind === "heading" ? `\n${b.text}` : b.text];
  }).join("\n");
}
