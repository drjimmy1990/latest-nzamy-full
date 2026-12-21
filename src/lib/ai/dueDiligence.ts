/**
 * dueDiligence.ts — «العناية الواجبة» (OP-4; owner's prompt BIZ-02, mode «عناية واجبة»).
 *
 * The gate memo: his matrix of findings, what was examined, what was not, the material risks with their
 * treatment, the Saudi track and the decision asked for. The model reads the papers and proposes; the code
 * owns the lists (area, confidence, his six classes of effect, whose decision), and every area with no
 * paper is said to be unexamined whatever the model claims.
 *
 * Pure: `node --test` reads it.
 */
import type { InputCheck } from "./tools.ts";
import { citedSourceIds, stripCitationMarkers } from "./citationMarkers.ts";
import {
  documentDate, NOT_VERIFIED_AR, referencesToCheck, type DocCitation, type DocSection, type DocVerdict, type DroppedSection, type SectionDocument, type SectionItem,
} from "./sectionDocument.ts";
import { asDealFacts, DD_SCOPE_ITEMS, DEAL_ROOM_COMPLETE, dealMissing, dealRows, type DdAreaId, type DealFacts } from "../services/dueDiligenceDeal.ts";

export const DUE_DILIGENCE_TOOL = "due-diligence";
/** Provisional until the owner names one; the tool is off until then. */
export const DUE_DILIGENCE_PRICE = 300;
export const DD_TEXT_MIN = 20;
export const DD_TEXT_MAX = 12_000;
export const DD_DISCLAIMER_AR = "مذكرة فحص داخلية للمحامي؛ لا تُرسل ولا يُبنى عليها توقيع قبل اعتماده.";

export const DD_ENTITY_TYPES = ["شركة", "عقار", "مشروع", "صفقة"] as const;
export const DD_GOAL_LABELS = ["استحواذ", "استثمار", "شراكة", "تسوية نزاع"] as const;
export const DD_SIDES = ["مشترٍ", "بائع", "مستثمر"] as const;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const clip = (v: unknown, max: number): string => {
  const t = str(v);
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};
const strings = (v: unknown, count: number, max: number): string[] =>
  Array.isArray(v) ? v.map((x) => clip(x, max)).filter(Boolean).slice(0, count) : [];
const rowsOf = (v: unknown, count: number): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObject).slice(0, count) : []);
const pick = <T extends string>(list: readonly T[], v: unknown): T | null => list.find((x) => x === v) ?? null;

// ── input ────────────────────────────────────────────────────────────────────

export function ddRunInput(f: {
  deal: DealFacts; entityType: string | undefined; entityName: string; entityNumber: string; goal: string | undefined; side: string;
  scope: Readonly<Record<string, boolean>>; description: string; unreadFiles: readonly string[];
}): Record<string, unknown> {
  return {
    deal: f.deal, entity_type: f.entityType ?? null, entity_name: f.entityName.trim() || null, entity_number: f.entityNumber.trim() || null,
    goal: f.goal ?? null, side: f.side, areas: DD_SCOPE_ITEMS.filter((a) => f.scope[a.id] === true).map((a) => a.id), question: f.description.trim(),
    unread_files: [...f.unreadFiles],
  };
}

export function dueDiligenceInput(raw: unknown): InputCheck {
  if (!isObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  const deal = asDealFacts(raw.deal);
  if (!deal) return { ok: false, error: "بيانات الصفقة غير صالحة — اختر من القوائم" };
  const missing = dealMissing(deal);
  if (missing.length) return { ok: false, error: `أكمل بيانات الصفقة في خطوة السياق: ${missing.join("، ")}` };
  const chosen = DD_SCOPE_ITEMS.filter((a) => Array.isArray(raw.areas) && raw.areas.includes(a.id));
  if (chosen.length === 0) return { ok: false, error: "اختر محوراً واحداً على الأقل من محاور الفحص" };
  const question = str(raw.question);
  if (question.length < DD_TEXT_MIN || question.length > DD_TEXT_MAX) {
    return { ok: false, error: `اكتب تفاصيل الفحص المطلوب (من ${DD_TEXT_MIN.toLocaleString("ar-SA")} إلى ${DD_TEXT_MAX.toLocaleString("ar-SA")} حرف)` };
  }
  return {
    ok: true,
    input: {
      deal: { ...deal }, areas: chosen.map((a) => a.id), question,
      // The areas as the prompt lists them: their wording lives with the form, not in the workflow.
      scope: chosen.map((a) => `${a.id} — ${a.label}: ${a.covers}`),
      entity_type: pick(DD_ENTITY_TYPES, raw.entity_type), entity_name: clip(raw.entity_name, 160) || null, entity_number: clip(raw.entity_number, 60) || null,
      goal: pick(DD_GOAL_LABELS, raw.goal), side: pick(DD_SIDES, raw.side), unread_files: strings(raw.unread_files, 12, 120),
    },
  };
}

/**
 * What the library is searched for: the questions his prompt opens for such a deal («حقوق الاسترداد أو
 * الأولوية»، «موافقة التركز الاقتصادي»، …), then the lawyer's own words. Search words, never claims.
 */
const STRUCTURE_SEARCH: Readonly<Record<string, string>> = {
  "شراء حصص أو أسهم": "التنازل عن الحصص والأسهم وحق الشركاء في الاسترداد في نظام الشركات",
  "شراء أصول": "بيع أصول الشركة وصلاحية المدير في التصرف في نظام الشركات",
  "اندماج": "اندماج الشركات واعتراض الدائنين في نظام الشركات",
  "مشروع مشترك": "تأسيس الشركة بين الشركاء وحقوقهم والتزاماتهم في نظام الشركات",
};
const AREA_SEARCH: Readonly<Partial<Record<DdAreaId, string>>> = {
  legal_structure: "سجل الشركاء وقيد نقل ملكية الحصص والمستفيد الحقيقي",
  regulatory: "ترخيص النشاط ونقله أو تعديل ملكيته",
  contracts: "التنازل عن العقد وحوالة الحق والدين في نظام المعاملات المدنية",
  employment: "انتقال ملكية المنشأة واستمرار عقود العمل في نظام العمل",
  tax: "الزكاة وضريبة القيمة المضافة عند نقل النشاط وديون الشركة الضريبية",
  disputes: "مسؤولية الشركة عن ديونها والتزاماتها بعد انتقال الملكية",
  real_estate: "نقل ملكية العقار ورهنه وعقد الإيجار",
  ip: "نقل ملكية العلامة التجارية وترخيصها",
  data: "الإفصاح عن البيانات الشخصية ونقلها في نظام حماية البيانات الشخصية",
};
export function ddSearchText(input: Record<string, unknown>): string {
  const deal = asDealFacts(input.deal);
  const areas = Array.isArray(input.areas) ? input.areas : [];
  return [
    deal ? STRUCTURE_SEARCH[deal.structure] : undefined,
    "التركز الاقتصادي وإبلاغ الهيئة العامة للمنافسة في نظام المنافسة",
    deal && ["في الهدف", "في المستحوذ", "في الطرفين"].includes(deal.foreign) ? "تسجيل المستثمر الأجنبي في نظام الاستثمار" : undefined,
    deal && ["الهدف", "المستحوذ", "كلاهما"].includes(deal.listed) ? "الاندماج والاستحواذ على الشركات المدرجة في السوق المالية" : undefined,
    ...DD_SCOPE_ITEMS.filter((a) => areas.includes(a.id)).map((a) => AREA_SEARCH[a.id]),
    str(input.question),
  ].filter(Boolean).join("\n");
}

// ── output ───────────────────────────────────────────────────────────────────

const CONFIDENCE_AR = { confirmed: "مؤكد", likely: "ظني", needs_doc: "يحتاج مستند" } as const;
/** His six classes, in the order the memo lists them: what stops the deal first, what is accepted last. */
const IMPACT_AR = {
  blocker: "مانع إتمام", condition: "شرط سابق للإقفال", indemnity: "تعويض خاص", price: "تخفيض أو تسوية في السعر", verify: "يحتاج تحقق", disclosed: "إفصاح مقبول",
} as const;
const OWNER_AR = { board: "المجلس", committee: "لجنة الاستثمار", counsel: "المحامي" } as const;
const DOC_STATE_AR = { complete: "مكتمل", partial: "ناقص", old: "قديم، يُطلب أحدث منه", unreadable: "تعذرت قراءته" } as const;
export type DdConfidence = keyof typeof CONFIDENCE_AR;
export type DdImpact = keyof typeof IMPACT_AR;
export type DdOwner = keyof typeof OWNER_AR;
const IMPACTS = Object.keys(IMPACT_AR) as DdImpact[];
/** The classes whose finding is explained and treated in its own right («المخاطر المادية»). */
const MATERIAL: readonly DdImpact[] = ["blocker", "condition", "indemnity", "price"];

export interface DdFinding {
  area: string; finding: string; document: string; confidence: DdConfidence; impact: DdImpact;
  /** What it would be once a paper proves it; "" when the class already stands. */
  if_proven: DdImpact | "";
  effect: string; basis: string; treatment: string; clause: string; owner: DdOwner;
}
export interface DueDiligenceOutput {
  subject: string;
  /** The form's answers, kept with the memo. */
  asked: { deal: DealFacts; areas: DdAreaId[]; entity_type: string | null; entity_name: string | null; entity_number: string | null; goal: string | null; side: string | null; unread_files: string[] };
  summary: { deal: string; why: string; decision: string };
  documents: { name: string; date: string; source: string; state: keyof typeof DOC_STATE_AR | ""; gist: string }[];
  findings: DdFinding[];
  areas: { area: DdAreaId; examined: string; gap: string; effect: string; requests: string[] }[];
  steps: { step: string; law: string; trigger: string; condition: string; who: string; proof: string }[];
  escalate: string[];
  /** How many files the workflow read; the areas are judged by it. */
  files_read: number;
  written_at: string | null;
}

const areaIds = DD_SCOPE_ITEMS.map((a) => a.id) as DdAreaId[];
const AREA_LABEL = new Map<string, string>(DD_SCOPE_ITEMS.map((a) => [a.id, a.label]));

/** What may be stored: a summary is needed; anything longer than its place is cut, never refused. */
export function dueDiligenceOutput(raw: unknown, input: Record<string, unknown>): Record<string, unknown> | null {
  const deal = asDealFacts(input.deal);
  if (!isObject(raw) || !deal) return null;
  const summary = isObject(raw.summary) ? raw.summary : {};
  const why = clip(summary.why, 1500);
  if (!why) return null;
  const findings = rowsOf(raw.findings, 25).map((f): DdFinding => {
    const document = clip(f.document, 300);
    const said = pick(IMPACTS, f.impact) ?? "verify";
    // His sixth class: with no paper behind it a finding is a request, not a fact — whatever the model says.
    const confidence = document ? pick(Object.keys(CONFIDENCE_AR) as DdConfidence[], f.confidence) ?? "needs_doc" : "needs_doc";
    const waits = confidence === "needs_doc";
    return {
      area: pick(areaIds, f.area) ?? "", finding: clip(f.finding, 700), document, confidence,
      impact: waits ? "verify" : said, if_proven: waits && said !== "verify" ? said : "",
      effect: clip(f.effect, 1200), basis: clip(f.basis, 2000), treatment: clip(f.treatment, 700), clause: clip(f.clause, 1500),
      owner: pick(Object.keys(OWNER_AR) as DdOwner[], f.owner) ?? "counsel",
    };
  }).filter((f) => f.finding);
  const out: DueDiligenceOutput = {
    subject: clip(raw.subject, 300) || clip(input.question, 160),
    asked: {
      deal, areas: areaIds.filter((a) => Array.isArray(input.areas) && input.areas.includes(a)),
      entity_type: str(input.entity_type) || null, entity_name: str(input.entity_name) || null, entity_number: str(input.entity_number) || null,
      goal: str(input.goal) || null, side: str(input.side) || null, unread_files: strings(input.unread_files, 12, 120),
    },
    summary: { deal: clip(summary.deal, 1200), why, decision: clip(summary.decision, 1200) },
    documents: rowsOf(raw.documents, 15).map((d) => ({
      name: clip(d.name, 200), date: clip(d.date, 60), source: clip(d.source, 160), gist: clip(d.gist, 600),
      state: pick(Object.keys(DOC_STATE_AR) as (keyof typeof DOC_STATE_AR)[], d.state) ?? ("" as const),
    })).filter((d) => d.name),
    findings: [...findings].sort((a, b) => IMPACTS.indexOf(a.impact) - IMPACTS.indexOf(b.impact)),
    areas: rowsOf(raw.areas, 12).flatMap((a) => {
      const area = pick(areaIds, a.area);
      return area ? [{ area, examined: clip(a.examined, 600), gap: clip(a.gap, 800), effect: clip(a.effect, 600), requests: strings(a.requests, 8, 250) }] : [];
    }),
    steps: rowsOf(raw.steps, 12).map((s) => ({
      step: clip(s.step, 300), law: clip(s.law, 400), trigger: clip(s.trigger, 400), condition: clip(s.condition, 500), who: clip(s.who, 200), proof: clip(s.proof, 300),
    })).filter((s) => s.step),
    escalate: strings(raw.escalate, 8, 400),
    files_read: typeof raw.files_read === "number" && Number.isInteger(raw.files_read) && raw.files_read > 0 ? raw.files_read : 0,
    written_at: typeof raw.written_at === "string" && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(raw.written_at) ? raw.written_at : null,
  };
  return { ...out };
}

/** A run's stored output as a gate memo, or null when it is another tool's. */
export function asDueDiligence(output: Record<string, unknown> | null | undefined): DueDiligenceOutput | null {
  if (!isObject(output) || !isObject(output.asked) || !isObject(output.asked.deal) || !isObject(output.summary) || !Array.isArray(output.findings) || !Array.isArray(output.areas) || !Array.isArray(output.steps)) return null;
  return output as unknown as DueDiligenceOutput;
}

// ── the memo ─────────────────────────────────────────────────────────────────

const num = (n: number) => n.toLocaleString("ar-SA");
const TITLES = {
  data: "الصفقة ونطاق الفحص", summary: "خلاصة البوابة", matrix: "مصفوفة فحص غرفة البيانات", examined: "ما فُحص", unexamined: "ما لم يُفحص",
  risks: "المخاطر المادية ومعالجتها", saudi: "المسار السعودي: الإجراءات والموافقات", decision: "القرار التجاري المطلوب", closing: "الخاتمة وخانة المحامي",
} as const;
const TO_VERIFY = "(يحتاج تحقق)";
const NO_PAPER_EFFECT = "غياب المستند فجوة في الفحص، وليس نفياً للمخاطر.";
/** Rule zero: a rate, a threshold or a period with no source is not a rule. */
const figure = (s: string): string => (s && /[0-9٠-٩۰-۹]/.test(stripCitationMarkers(s)) && citedSourceIds(s).length === 0 ? `${s} ${TO_VERIFY}` : s);

export function dueDiligenceDocument(out: DueDiligenceOutput, cites: readonly DocCitation[], checks: readonly DocVerdict[] = []): SectionDocument {
  const sids = new Set(cites.map((c) => c.sid));
  const cited = (s: string) => citedSourceIds(s).some((sid) => sids.has(sid));
  const t = (label: string, text: string): SectionItem[] => (text ? [{ kind: "text", label, text }] : []);
  const p = (text: string): SectionItem => ({ kind: "text", text });
  const l = (label: string, items: string[]): SectionItem[] => (items.length ? [{ kind: "list", label, items }] : []);
  const areaLabel = (id: string) => AREA_LABEL.get(id) ?? "مجال آخر";
  const impact = (f: DdFinding) => (f.if_proven ? `${IMPACT_AR[f.impact]} (إن ثبت: ${IMPACT_AR[f.if_proven]})` : IMPACT_AR[f.impact]);
  const { asked } = out;

  const read = out.files_read > 0;
  const rowOf = (id: string) => out.areas.find((a) => a.area === id);
  const covered = (id: string) => read && (out.findings.some((f) => f.area === id && f.document) || Boolean(rowOf(id)?.examined));
  const examined = asked.areas.filter(covered);
  const open = asked.areas.filter((id) => !covered(id) || rowOf(id)?.gap);
  const outOfScope = DD_SCOPE_ITEMS.filter((a) => !asked.areas.includes(a.id)).map((a) => a.label);
  const incomplete = open.length > 0 || asked.deal.room !== DEAL_ROOM_COMPLETE || asked.unread_files.length > 0;
  const material = out.findings.filter((f) => MATERIAL.includes(f.impact) || (f.if_proven && MATERIAL.includes(f.if_proven)));
  const toCheck = referencesToCheck(cites, checks);

  const all: DocSection[] = [
    { id: "data", title: TITLES.data, removable: false, items: [
      ...t("بشأن", out.subject), ...t(asked.entity_type ?? "الهدف", [asked.entity_name ?? "[اسم الهدف]", asked.entity_number ?? ""].filter(Boolean).join(" — ")),
      ...t("هدف الفحص", asked.goal ?? ""), ...t("موكل المحامي", asked.side ?? ""),
      ...dealRows(asked.deal).flatMap((r) => t(r.label, r.value)), ...(asked.deal.cutoff ? [] : t("تاريخ القطع", "لم يُحدد")),
      ...t("محاور الفحص", asked.areas.map(areaLabel).join("، ")), ...t("تاريخ الإعداد", documentDate(out.written_at)), ...t("الحالة", "سري"),
    ] },
    { id: "summary", title: TITLES.summary, removable: true, items: [
      ...t("الصفقة", out.summary.deal), ...t("الخلاصة", out.summary.why),
      ...(out.findings.length ? l("الاكتشافات حسب أثرها", IMPACTS.map((k) => `${IMPACT_AR[k]}: ${num(out.findings.filter((f) => f.impact === k).length)}`)) : []),
    ] },
    { id: "matrix", title: TITLES.matrix, removable: false, items: [
      out.findings.length
        ? { kind: "table", head: ["مجال الفحص", "الاكتشاف وسنده", "درجة الثقة", "أثره على الصفقة", "المعالجة المقترحة", "مالك القرار"],
          rows: out.findings.map((f) => [areaLabel(f.area), `${f.finding} — ${f.document || "لا مستند"}`, CONFIDENCE_AR[f.confidence], impact(f), f.treatment || "—", OWNER_AR[f.owner]]) }
        : p(read ? "لم يظهر في المستندات التي قُرئت اكتشاف يُسجَّل؛ وهذا لا ينفي المخاطر، وما لم يُفحص في قسمه." : "لم تُقرأ مستندات، فلا اكتشاف قبل قراءة غرفة البيانات."),
    ] },
    { id: "examined", title: TITLES.examined, removable: false, items: read ? [
      ...(out.documents.length ? [{ kind: "table", head: ["المستند", "تاريخه ومصدره", "حاله", "ما يفيده"], rows: out.documents.map((d) => [
        d.name, [d.date, d.source].filter(Boolean).join("، ") || "—", d.state ? DOC_STATE_AR[d.state] : "—", d.gist || "—"]) } as SectionItem] : []),
      ...l("المجالات", examined.map((id) => `${areaLabel(id)}: ${rowOf(id)?.examined || "من المستندات المذكورة في المصفوفة"}${
        out.findings.some((f) => f.area === id) ? "" : " — لم يظهر فيها اكتشاف، وهذا لا ينفي المخاطر"}`)),
      ...(out.documents.length || examined.length ? [] : [p("قُرئت الملفات المرفقة ولم يُعثر فيها على مستند يخص المحاور التي اخترتها.")]),
    ] : [p("لم تُقرأ مستندات: المذكرة مبنية على ما كتبته وحده، وما فيه يحتاج مستنداً يثبته.")] },
    { id: "unexamined", title: TITLES.unexamined, removable: false, items: [
      open.length
        ? { kind: "table", head: ["المجال", "ما لم يُفحص", "أثره المحتمل", "المستند المطلوب"], rows: open.map((id) => {
          const row = rowOf(id);
          return [areaLabel(id), row?.gap || "لم يُقرأ فيه مستند", row?.effect || NO_PAPER_EFFECT, row?.requests.join("؛ ") || "—"];
        }) }
        : p("كل المجالات التي اخترتها قُرئ فيها مستند، ولم تُسجَّل فيها فجوة."),
      ...t("أُرفق ولم يُقرأ", asked.unread_files.join("، ")), ...t("خارج النطاق الذي اخترته", outOfScope.join("، ")),
      ...(incomplete ? [{ kind: "unverified", text: `${NOT_VERIFIED_AR} — الفحص لم يكتمل؛ المذكرة مسودة تحتاج استيفاء.` } as SectionItem] : []),
    ] },
    { id: "risks", title: TITLES.risks, removable: true, items: material.flatMap((f, i): SectionItem[] => [
      { kind: "heading", text: `${num(i + 1)}. ${impact(f)}: ${f.finding}` },
      ...t("المستند", f.document || "لا مستند — يُطلب قبل البناء عليه"), ...t("أثره على الصفقة", f.effect), ...t("السند النظامي", f.basis),
      ...(cited(f.basis) || cited(f.effect) ? [] : [{ kind: "unverified", text: `${NOT_VERIFIED_AR} — لا مصدر من المكتبة لأثره النظامي.` } as SectionItem]),
      ...t("المعالجة", f.treatment), ...t("نص البند المقترح", f.clause),
    ]) },
    { id: "saudi", title: TITLES.saudi, removable: true, items: out.steps.length ? [
      { kind: "table", head: ["الإجراء", "النظام أو قرار الجهة", "الواقعة المنشئة", "شرط الانطباق", "صاحب القرار والتنفيذ", "المستند المطلوب"], rows: out.steps.map((s) => [
        s.step, s.law ? (cited(s.law) ? s.law : `${s.law} ${TO_VERIFY}`) : TO_VERIFY, figure(s.trigger) || "—", figure(s.condition) || "—", s.who || "—", s.proof || "—"]) },
      p("مسارات فحص؛ الجهة المختصة والحدود والمهل تُراجع في مصدرها قبل أي إجراء."),
    ] : [] },
    { id: "decision", title: TITLES.decision, removable: true, items: [
      p(out.summary.decision || "يُعرض على صاحب القرار التجاري: الاستمرار، أو الاستمرار بشروط، أو التوقف."), ...l("مسائل تُصعَّد إلى مالكها", out.escalate),
      p("هذا فحص قانوني؛ ليس قرار استثمار ولا رأياً في السعر أو جدواه."),
    ] },
    { id: "closing", title: TITLES.closing, removable: false, items: [
      p("لا تُمارس سيطرة على الهدف ولا تُتبادل معه بيانات أسعار أو عملاء قبل تحقق الموافقات ونفاذ الإقفال."),
      p(`[اسم المحامي] — ${documentDate(out.written_at)}`), ...l("يحتاج تحققاً قبل الاستشهاد", toCheck),
      ...l("يُنقل إلى هيكلة الصفقة والإقفال", out.findings.filter((f) => f.impact !== "disclosed").map((f) => `${impact(f)}: ${f.finding}`)),
      p(DD_DISCLAIMER_AR),
    ] },
  ];

  const dropped: DroppedSection[] = [];
  if (material.length === 0) dropped.push({ title: TITLES.risks, why: "لم يظهر اكتشاف مادي فيما قُرئ؛ وهذا لا ينفي المخاطر." });
  if (out.steps.length === 0) dropped.push({ title: TITLES.saudi, why: "لم تكفِ المعطيات لترتيب إجراءات؛ تُراجع الجهات المختصة قبل أي خطوة." });
  return { title: "مذكرة عناية واجبة", sections: all.filter((s) => s.items.length > 0), dropped, toCheck };
}
