/**
 * legalStudy.ts — «الدراسة القانونية» (OP-3; owner's study prompt v4.5 and his v10 preview).
 *
 * The owner's eleven sections in his binding order. The model writes what goes inside them; the order,
 * the titles, the data and closing sections, the words of the scale, the judicial line and what still
 * needs a check are the code's. A section the case does not need is left out and its reason said.
 *
 * Pure: `node --test` reads it.
 */
import type { InputCheck } from "./tools.ts";
import { citedSourceIds, stripCitationMarkers } from "./citationMarkers.ts";
import { statusPill } from "./citationStatus.ts";
import { asOpinionClassification, type OpinionClassification } from "../services/opinionClassification.ts";
import { JUDICIAL_NONE_AR, NOT_VERIFIED_AR, type DocSection, type DroppedSection, type SectionItem } from "./sectionDocument.ts";

export const LEGAL_STUDY_TOOL = "legal-study";
/** Provisional until the owner names one; the tool is off until then. */
export const LEGAL_STUDY_PRICE = 300;
export const STUDY_QUESTION_MIN = 20;
export const STUDY_QUESTION_MAX = 12_000;
export const STUDY_DISCLAIMER_AR = "دراسة تحليلية داخلية للمحامي — ليست مذكرة قضائية، ولا تُقدَّم إلى جهة قبل اعتماده.";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const clip = (v: unknown, max: number): string => {
  const t = str(v);
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};
const strings = (v: unknown, count: number, max: number): string[] =>
  Array.isArray(v) ? v.map((x) => clip(x, max)).filter(Boolean).slice(0, count) : [];
const rowsOf = (v: unknown, count: number): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObject).slice(0, count) : []);

// ── input ────────────────────────────────────────────────────────────────────

export function studyRunInput(f: { classification: unknown; areaLabel: string | undefined; description: string }): Record<string, unknown> {
  return { classification: f.classification, area: f.areaLabel?.trim() || null, question: f.description.trim() };
}

/** The classification is rebuilt from the owner's lists: its focus line is never the caller's. */
export function legalStudyInput(raw: unknown): InputCheck {
  if (!isObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  const classification = asOpinionClassification(raw.classification);
  if (!classification) return { ok: false, error: "صنّف الدراسة أولاً: نوع القضية ومرحلتها وموقف العميل" };
  const question = str(raw.question);
  if (question.length < STUDY_QUESTION_MIN || question.length > STUDY_QUESTION_MAX) {
    return { ok: false, error: `اكتب موضوع الدراسة ووقائعها (من ${STUDY_QUESTION_MIN.toLocaleString("ar-SA")} إلى ${STUDY_QUESTION_MAX.toLocaleString("ar-SA")} حرف)` };
  }
  return { ok: true, input: { classification: { ...classification }, area: clip(raw.area, 60) || null, question } };
}

// ── output ───────────────────────────────────────────────────────────────────

/** His five words, no figure (owner ١٩٣). A word outside them reads «متوسط»: the outcome is not assured. */
const LEVEL_AR: Readonly<Record<string, string>> = {
  very_strong: "قوي جداً", strong: "قوي", medium: "متوسط", weak: "ضعيف", very_weak: "ضعيف جداً",
};
const FACT_AR: Readonly<Record<string, string>> = { agreed: "متفق عليها", disputed: "متنازع عليها", unproven: "لم يثبت مصدرها" };
const levelOf = (v: unknown): string => (typeof v === "string" && Object.hasOwn(LEVEL_AR, v) ? v : "medium");

/** What the model may leave out, with its reason. */
const SKIPPABLE = ["opponent", "plan"] as const;
type Skippable = (typeof SKIPPABLE)[number];

export interface StudyIssue {
  title: string; principle: string; basis: string; quotes: { sid: string; quote: string }[];
  link: string; conclusion: string; counter: string; judicial: string;
}
export interface StudyScenario {
  title: string; explain: string; level: string; why: string; effect: string;
  pros: string[]; risks: string[]; steps: string[]; evidence: string[]; cost_time: string;
}
export interface StudyPlea { plea: string; basis: string; reply: string }
export interface StudyOutput {
  subject: string;
  reference: string;
  classification: OpinionClassification;
  summary: { nature: string; level: string; why: string; risk: string; next: string };
  facts: { date: string; text: string; source: string; state: string }[];
  documents: { name: string; gist: string }[];
  qualification: { relation: string; laws: string; forum: string; deadlines: string; alternatives: string };
  issues: StudyIssue[];
  scenarios: StudyScenario[];
  opponent: { formal: StudyPlea[]; substantive: StudyPlea[]; evidence: string[]; judicial: string };
  plan: { action: string; deadline: string; owner: string; document: string }[];
  warnings: string[];
  /** `scenario` is the place of the recommended one in `scenarios`, or null. */
  recommendation: { text: string; why: string; condition: string; scenario: number | null };
  missing: { what: string; effect: string }[];
  skipped: { section: Skippable; why: string }[];
  /** When the workflow wrote it; the date the study carries. */
  written_at: string | null;
}

const plea = (r: Record<string, unknown>): StudyPlea => ({ plea: clip(r.plea, 600), basis: clip(r.basis, 1200), reply: clip(r.reply, 1500) });

/**
 * What may be stored. The study needs a summary, an issue, a scenario and one recommendation (a question
 * put with no case has no facts); anything longer than its place is cut, never refused.
 */
export function legalStudyOutput(raw: unknown, input: Record<string, unknown>): Record<string, unknown> | null {
  const classification = asOpinionClassification(input.classification);
  if (!isObject(raw) || !classification) return null;
  const summary = isObject(raw.summary) ? raw.summary : {};
  const qualification = isObject(raw.qualification) ? raw.qualification : {};
  const opponent = isObject(raw.opponent) ? raw.opponent : {};
  const rec = isObject(raw.recommendation) ? raw.recommendation : {};

  const facts = rowsOf(raw.facts, 40).map((f) => ({
    date: clip(f.date, 60), text: clip(f.text, 800), source: clip(f.source, 200),
    // A fact with no source named is not an agreed one, whatever the model says.
    state: str(f.source) && typeof f.state === "string" && Object.hasOwn(FACT_AR, f.state) ? f.state : "unproven",
  })).filter((f) => f.text);
  const issues = rowsOf(raw.issues, 8).map((i): StudyIssue => ({
    title: clip(i.title, 200), principle: clip(i.principle, 2000), basis: clip(i.basis, 3000),
    // Words the workflow did not match to the library's text are not kept: they could pass for the law's own.
    quotes: rowsOf(i.quotes, 3).flatMap((q) => (q.quoted === true && typeof q.sid === "string" && /^S\d{1,3}$/.test(q.sid) && str(q.quote) ? [{ sid: q.sid, quote: clip(q.quote, 1500) }] : [])),
    link: clip(i.link, 3000), conclusion: clip(i.conclusion, 2000), counter: clip(i.counter, 2000), judicial: clip(i.judicial, 1500),
  })).filter((i) => i.title && (i.basis || i.principle) && i.conclusion);
  const scenarios = rowsOf(raw.scenarios, 6).map((s): StudyScenario => ({
    title: clip(s.title, 200), explain: clip(s.explain, 2000), level: levelOf(s.level), why: clip(s.why, 800), effect: clip(s.effect, 400),
    pros: strings(s.pros, 8, 400), risks: strings(s.risks, 8, 400), steps: strings(s.steps, 10, 400), evidence: strings(s.evidence, 10, 300),
    cost_time: clip(s.cost_time, 400),
  })).filter((s) => s.title && s.explain);
  const recommendation = clip(rec.text, 2500);
  const why = clip(summary.why, 1500);
  // «لا تجيب النصوص…» has no sections: kept as it is, so the run reads it as unanswered and says so.
  if (/^لا تجيب النصوص/.test(why.replace(/[\u064B-\u0652]/g, "")) && issues.length === 0) return { summary: { why } };
  if (!why || !recommendation || issues.length === 0 || scenarios.length === 0) return null;

  const picked = typeof rec.scenario === "number" && Number.isInteger(rec.scenario) && scenarios[rec.scenario - 1] ? rec.scenario - 1 : null;
  const out: StudyOutput = {
    subject: clip(raw.subject, 300) || clip(input.question, 160),
    reference: clip(raw.reference, 120),
    classification,
    summary: { nature: clip(summary.nature, 600), level: levelOf(summary.level), why, risk: clip(summary.risk, 800), next: clip(summary.next, 600) },
    facts,
    documents: rowsOf(raw.documents, 12).map((d) => ({ name: clip(d.name, 200), gist: clip(d.gist, 600) })).filter((d) => d.name),
    qualification: {
      relation: clip(qualification.relation, 2500), laws: clip(qualification.laws, 2500), forum: clip(qualification.forum, 1500),
      deadlines: clip(qualification.deadlines, 1500), alternatives: clip(qualification.alternatives, 2500),
    },
    issues,
    scenarios,
    opponent: {
      formal: rowsOf(opponent.formal, 6).map(plea).filter((p) => p.plea), substantive: rowsOf(opponent.substantive, 8).map(plea).filter((p) => p.plea),
      evidence: strings(opponent.evidence, 8, 400), judicial: clip(opponent.judicial, 1500),
    },
    plan: rowsOf(raw.plan, 15).map((p) => ({ action: clip(p.action, 500), deadline: clip(p.deadline, 200), owner: clip(p.owner, 120), document: clip(p.document, 300) })).filter((p) => p.action),
    warnings: strings(raw.warnings, 8, 400),
    recommendation: { text: recommendation, why: clip(rec.why, 2000), condition: clip(rec.condition, 800), scenario: picked },
    missing: rowsOf(raw.missing, 12).map((m) => ({ what: clip(m.what, 400), effect: clip(m.effect, 400) })).filter((m) => m.what),
    skipped: rowsOf(raw.skipped, 4).flatMap((s) => {
      const section = SKIPPABLE.find((x) => x === s.section);
      return section && str(s.why) ? [{ section, why: clip(s.why, 300) }] : [];
    }),
    written_at: typeof raw.written_at === "string" && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(raw.written_at) ? raw.written_at : null,
  };
  return { ...out };
}

/** A run's stored output as a study, or null when it is another tool's. */
export function asStudy(output: Record<string, unknown> | null | undefined): StudyOutput | null {
  if (!isObject(output) || !isObject(output.summary) || !Array.isArray(output.issues) || !Array.isArray(output.scenarios) || !isObject(output.qualification) || !isObject(output.recommendation)) return null;
  return output as unknown as StudyOutput;
}

// ── the sections ─────────────────────────────────────────────────────────────

/** A citation as the run stored it (CitedAnswer.Citation). */
export interface StudyCitation { sid: string; kind: string; title: string; url: string; status?: string }
/** A verdict of the library on an article the study names (citationCheck.ts). */
export interface StudyVerdict { cited: string; status: string; url?: string }

export interface StudyDocument {
  title: string;
  sections: DocSection[];
  /** What the study itself left out. */
  dropped: DroppedSection[];
  /** Cited articles that are not in force as they read, and named ones the library did not confirm. */
  toCheck: string[];
}

const num = (n: number) => n.toLocaleString("ar-SA");
const dateLine = (iso: string | null): string => {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "[التاريخ]";
  const on = (calendar: string) => d.toLocaleDateString(`ar-SA-u-ca-${calendar}`, { timeZone: "Asia/Riyadh", year: "numeric", month: "long", day: "numeric" });
  return `${on("islamic-umalqura")} الموافق ${on("gregory")}`;
};
const DEFAULT_WHY: Readonly<Record<Skippable, string>> = {
  opponent: "لا خصم في الموضوع كما وُصف، أو لم تكفِ المعطيات لتوقّع دفوعه.",
  plan: "لم تكفِ المعطيات لترتيب خطوات عملية.",
};
const TITLES = {
  data: "العنوان والبيانات", summary: "الخلاصة التنفيذية", facts: "الوقائع والمعطيات", qualification: "التكييف القانوني",
  analysis: "التحليل القانوني التفصيلي", scenarios: "السيناريوهات والحلول", opponent: "دفوع الخصم المتوقعة", plan: "الخطة العملية",
  recommendation: "التوصية النهائية", missing: "المعلومات المطلوبة", closing: "الخاتمة وخانة المحامي",
} as const;

/** A day count or a date with no source is a suggestion, not a statutory deadline: said beside it. */
const planDeadline = (s: string): string =>
  !s ? "—" : /[0-9٠-٩۰-۹]/.test(stripCitationMarkers(s)) && citedSourceIds(s).length === 0 ? `${s} (موعد مقترح، لا ميعاد نظامي)` : s;

export function studyDocument(out: StudyOutput, cites: readonly StudyCitation[], checks: readonly StudyVerdict[] = []): StudyDocument {
  const bySid = new Map(cites.map((c) => [c.sid, c]));
  const cited = (s: string, kind?: string) => citedSourceIds(s).some((sid) => bySid.has(sid) && (!kind || bySid.get(sid)!.kind === kind));
  const t = (label: string, text: string): SectionItem[] => (text ? [{ kind: "text", label, text }] : []);
  const l = (label: string, items: string[]): SectionItem[] => (items.length ? [{ kind: "list", label, items }] : []);
  const judicial = (s: string): SectionItem => {
    if (!cited(s, "principle")) return { kind: "judicial", text: JUDICIAL_NONE_AR };
    return { kind: "judicial", text: s, source: citedSourceIds(s).flatMap((sid) => (bySid.get(sid)?.kind === "principle" ? [bySid.get(sid)!.title] : [])).join("؛ ") };
  };
  const unverified = (what: string): SectionItem => ({ kind: "unverified", text: `${NOT_VERIFIED_AR} — ${what}` });
  const c = out.classification;
  const best = out.recommendation.scenario === null ? null : out.scenarios[out.recommendation.scenario];

  const toCheck = [
    ...cites.filter((x) => x.kind === "article" && x.status !== "active").map((x) => `${x.title}: ${
      x.status === "repealed" || x.status === "amended" ? `مادة ${statusPill(x.status)!.label}، راجع نصها الحالي قبل الاستشهاد` : "المكتبة لا تذكر حالة سريانها"}`),
    ...checks.filter((x) => ["not_found", "unchecked", "repealed", "amended"].includes(x.status) && !cites.some((k) => x.url && k.url === x.url))
      .map((x) => `${x.cited}: ${x.status === "repealed" ? "مادة ملغاة" : x.status === "amended" ? "مادة معدّلة، راجع نصها الحالي" : "لم تؤكدها المكتبة"}`),
  ];

  const pleaItems = (label: string, list: StudyPlea[]): SectionItem[] => list.flatMap((p, i) => [
    { kind: "heading", text: `${label} ${num(i + 1)}: ${p.plea}` } as SectionItem, ...t("سنده المتوقع", p.basis), ...t("الرد عليه", p.reply),
  ]);
  const pleas = [...out.opponent.formal, ...out.opponent.substantive];

  const all: DocSection[] = [
    { id: "data", title: TITLES.data, removable: false, items: [
      ...t("بشأن", out.subject), ...t("المُعَدّة لـ", "[اسم العميل]"), ...t("تاريخ الإعداد", dateLine(out.written_at)), ...t("المرجع", out.reference),
      ...t("التصنيف", [c.caseType, c.stage, c.position].join(" · ")), ...t("محور التركيز", c.focus), ...t("الحالة", "سري"),
    ] },
    { id: "summary", title: TITLES.summary, removable: true, items: [
      ...t("طبيعة الموقف", out.summary.nature), ...t("تقييم الموقف", `${LEVEL_AR[out.summary.level]} — ${out.summary.why}`),
      ...t("السيناريو الموصى به", best?.title ?? ""), ...t("أبرز خطر", out.summary.risk), ...t("الخطوة التالية", out.summary.next),
    ] },
    { id: "facts", title: TITLES.facts, removable: true, items: [
      out.facts.length
        ? { kind: "table", head: ["الواقعة", "تاريخها", "مصدرها", "حالتها"], rows: out.facts.map((f) => [f.text, f.date || "—", f.source || "—", FACT_AR[f.state]]) }
        : { kind: "text", text: "لم ترد في المعطيات وقائع محددة؛ الدراسة على السؤال كما ورد." },
      ...l("المستندات التي قُرئت", out.documents.map((d) => (d.gist ? `${d.name}: ${d.gist}` : d.name))),
      ...(out.missing.length ? [{ kind: "text", text: "تنبيه: الوقائع ناقصة، وبيان ما ينقص وأثره في قسم «المعلومات المطلوبة»." } as SectionItem] : []),
    ] },
    { id: "qualification", title: TITLES.qualification, removable: true, items: [
      ...t("العلاقة القانونية", out.qualification.relation), ...t("الأنظمة المنطبقة", out.qualification.laws),
      ...t("الجهة المختصة", cited(out.qualification.forum) ? out.qualification.forum : "لم يُعثر في النصوص على سند في الاختصاص؛ يُتحقق منه قبل أي إجراء."),
      // Owner's rule zero: a deadline comes from a text, never from memory.
      ...t("المواعيد والتقادم", cited(out.qualification.deadlines) ? out.qualification.deadlines : "لم يُعثر في النصوص على سند في المواعيد؛ يُتحقق منها قبل أي إجراء."),
      ...t("تكييفات بديلة", out.qualification.alternatives),
    ] },
    { id: "analysis", title: TITLES.analysis, removable: true, items: out.issues.flatMap((x, i): SectionItem[] => {
      const quotes = x.quotes.filter((q) => bySid.has(q.sid));
      return [
        { kind: "heading", text: `المحور ${num(i + 1)}: ${x.title}` },
        ...t("الفكرة القانونية", x.principle), ...t("السند النظامي", x.basis),
        ...quotes.map((q): SectionItem => ({ kind: "quote", text: `«${q.quote}» [${q.sid}]`, source: bySid.get(q.sid)!.title })),
        ...(cited(x.basis) || quotes.length > 0 ? [] : [unverified("لا مصدر من المكتبة لسند هذا المحور.")]),
        ...t("الارتباط بالوقائع", x.link), ...t("الاستنتاج", x.conclusion), ...t("حجة الخصم المتوقعة", x.counter),
        judicial(x.judicial),
      ];
    }) },
    { id: "scenarios", title: TITLES.scenarios, removable: true, items: [
      { kind: "table", head: ["السيناريو", "التقييم", "الأثر"], rows: out.scenarios.map((s) => [s.title, LEVEL_AR[s.level], s.effect || "—"]) },
      ...out.scenarios.flatMap((s, i): SectionItem[] => [
        { kind: "heading", text: `السيناريو ${num(i + 1)}: ${s.title}` },
        ...t("الشرح", s.explain), ...t("تقييم الموقف", s.why ? `${LEVEL_AR[s.level]} — ${s.why}` : LEVEL_AR[s.level]),
        ...l("المميزات", s.pros), ...l("المخاطر", s.risks), ...l("الإجراءات المطلوبة", s.steps), ...l("الأدلة المطلوبة", s.evidence), ...t("التكلفة والوقت", s.cost_time),
      ]),
    ] },
    { id: "opponent", title: TITLES.opponent, removable: true, items: pleas.length === 0 ? [] : [
      ...pleaItems("دفع شكلي", out.opponent.formal), ...pleaItems("دفع موضوعي", out.opponent.substantive), ...l("أدلة قد يقدمها الخصم", out.opponent.evidence),
      ...(pleas.some((p) => cited(p.basis) || cited(p.reply)) ? [] : [unverified("لا مصدر من المكتبة لهذه الدفوع والردود.")]),
      judicial(out.opponent.judicial),
    ] },
    { id: "plan", title: TITLES.plan, removable: true, items: out.plan.length === 0 ? [] : [
      { kind: "table", head: ["الإجراء", "الموعد", "المسؤول", "المستند"], rows: out.plan.map((p) => [p.action, planDeadline(p.deadline), p.owner || "—", p.document || "—"]) },
      ...l("تحذيرات", out.warnings),
    ] },
    { id: "recommendation", title: TITLES.recommendation, removable: true, items: [
      { kind: "text", text: out.recommendation.text }, ...t("السيناريو الموصى به", best?.title ?? ""), ...t("سبب التوصية", out.recommendation.why), ...t("شرطها", out.recommendation.condition),
    ] },
    { id: "missing", title: TITLES.missing, removable: true, items: out.missing.length === 0 ? [] : [
      { kind: "table", head: ["المطلوب", "أثره في الدراسة"], rows: out.missing.map((m) => [m.what, m.effect || "—"]) },
    ] },
    { id: "closing", title: TITLES.closing, removable: false, items: [
      { kind: "text", text: "هذا ما تيسر إعداده في ضوء المعطيات المتاحة." },
      { kind: "text", text: `[اسم المحامي] — ${dateLine(out.written_at)}` },
      ...l("يحتاج تحققاً قبل الاستشهاد", toCheck),
      ...l("يُسلَّم إلى أداة التحرير أو الرد", [
        ...(best ? [`السيناريو الموصى به: ${best.title}`] : []),
        `المحاور: ${out.issues.map((x) => x.title).join("؛ ")}`,
        ...(cites.length ? [`الأسانيد من المكتبة: ${cites.map((x) => x.title).join("؛ ")}`] : []),
      ]),
      { kind: "text", text: STUDY_DISCLAIMER_AR },
    ] },
  ];

  const dropped = SKIPPABLE.filter((id) => all.find((s) => s.id === id)!.items.length === 0)
    .map((id) => ({ title: TITLES[id], why: out.skipped.find((s) => s.section === id)?.why ?? DEFAULT_WHY[id] }));
  return { title: "دراسة قانونية", sections: all.filter((s) => s.items.length > 0), dropped, toCheck };
}
