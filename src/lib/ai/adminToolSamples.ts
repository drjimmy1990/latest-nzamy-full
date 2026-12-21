/**
 * adminToolSamples.ts — owner v10 (19 Dec 2026), OWN19-01: «افتح الأداة ببيانات
 * تجريبية» on the super admin's preview page. One sample per AI tool, or the
 * reason why that tool has none (it runs inside another screen).
 *
 * How it reaches the tool: every AI page already puts back the input it kept
 * for a top-up round trip (useToolDraft, src/lib/payments/topUpDraft.ts). The
 * sample is written in that same per-tool draft, marked `admin_sample`, and the
 * page opens in the same tab: the box is filled and NOTHING starts — the admin
 * presses the tool's own button if he wants a run. AdminPreviewNotice reads the
 * mark and says on the page that the data is a sample.
 *
 * A new tool in tools.ts must be named here (adminToolPreview.test.ts fails
 * until it is), with fictional data only.
 *
 * Pure (storage injected), so `node --test` runs it.
 */
import { AI_TOOL_PAGES } from "./toolLabels.ts";
import { clearToolDraft, loadToolDraft, saveToolDraft, type DraftStorage } from "../payments/topUpDraft.ts";

export const PREVIEW_TITLE_AR = "معاينة الورك فلوز والأدوات";
export const PREVIEW_BADGE_AR = "بيئة معاينة إدارية";
export const PREVIEW_OPEN_AR = "افتح الأداة ببيانات تجريبية";

/** Starts every sample's main text, so a run started from it is recognisable later. */
export const SAMPLE_TAG_AR = "[بيانات تجريبية]";
/** The field that tells a sample from a draft the admin typed himself. */
export const SAMPLE_MARK = "admin_sample";

export interface ToolSample {
  href: string;
  /** The tool page's own draft fields (its useToolDraft handler). */
  draft: Readonly<Record<string, unknown>>;
  /** What the admin still has to add by hand. */
  note?: string;
}

export interface ToolWithoutSample {
  /** Why there is no sample link, in plain words. */
  why: string;
  /** Its page, when it has one. */
  href?: string;
}

export type ToolSampleEntry = ToolSample | ToolWithoutSample;

const page = (tool: string): string => AI_TOOL_PAGES[tool] ?? "/ai";

const CASE_FACTS_AR =
  `${SAMPLE_TAG_AR} تعاقدت شركة المثال الأول مع مؤسسة المثال الثاني على توريد أثاث مكتبي بقيمة ١٢٠٬٠٠٠ ريال، ` +
  "ودفعت نصف القيمة عند التوقيع. تأخر التسليم ستين يوماً عن الموعد المتفق عليه، وسُلِّمت كمية أقل من المتفق عليها، " +
  "وأُرسل إخطار كتابي بالمخالفة ولم يصل رد. تطالب الشركة بإكمال التوريد أو رد ما دُفع عن الكمية الناقصة.";

const MEMO_AR =
  `${SAMPLE_TAG_AR} مذكرة رد مقدمة من مؤسسة المثال الثاني في دعوى شركة المثال الأول.\n` +
  "أولاً: الوقائع. أبرم الطرفان عقد توريد أثاث مكتبي، وسلّمت المؤسسة الدفعة الأولى في موعدها، وتأخرت الدفعة الثانية لعذر أبلغت به المدعية كتابةً.\n" +
  "ثانياً: الدفوع. لم تثبت المدعية ضرراً محدداً من التأخير، ولم تطلب التسليم خلال المهلة التي منحها العقد.\n" +
  "ثالثاً: الطلبات. رد الدعوى، واحتياطياً ندب خبير لحصر الكمية المسلَّمة.";

const CONTRACT_AR =
  `${SAMPLE_TAG_AR} عقد تقديم خدمات بين شركة المثال الأول (العميل) ومؤسسة المثال الثاني (مقدّم الخدمة).\n` +
  "١- يلتزم مقدّم الخدمة بصيانة أجهزة التكييف في مقر العميل مرة كل شهر.\n" +
  "٢- يدفع العميل ٣٬٠٠٠ ريال شهرياً خلال خمسة أيام من استلام الفاتورة.\n" +
  "٣- يحق لمقدّم الخدمة وقف الخدمة فوراً ودون إخطار عند أي تأخر في السداد.\n" +
  "٤- مدة العقد سنة تتجدد تلقائياً ما لم يخطر أحد الطرفين الآخر قبل انتهائها بيوم واحد.";

/** Over the limit of the Najiz optimizer after its free cleanup, so both of its steps can be tried. */
function longMemoAr(): string {
  const lines = [`${SAMPLE_TAG_AR} مذكرة طويلة لتجربة منقح ناجز 📌`, "رقم الدعوى: .........."];
  for (let n = 1; lines.join("\n").length < 10_800; n += 1) {
    lines.push(
      `• الواقعة رقم ${n}: في اليوم ${n} من مدة التنفيذ سلّمت مؤسسة المثال الثاني جزءاً من الكمية، ودوّن مندوب شركة المثال الأول ملاحظاته على المحضر رقم ${1000 + n}، ` +
        `وبلغ المتبقي من الكمية ${500 - n} قطعة، ولم يُحدَّد موعد جديد لتسليمها.`,
    );
  }
  return lines.join("\n");
}

const party = (name: string) => ({ type: "company", companyName: name, representative: "اسم تجريبي", address: "الرياض" });

const CONTRACT_FORM = {
  type_id: "service",
  form: {
    provider: "مؤسسة المثال الثاني",
    client: "شركة المثال الأول",
    service_desc: `${SAMPLE_TAG_AR} صيانة شهرية لأجهزة التكييف في مقر العميل`,
    price: "36000",
    start_date: "2027-01-10",
    delivery: "أسبوعان",
  },
};

const MEMO_WIZARD = {
  memoType: "case",
  memoSubType: "حقوقية (مدني/تجاري/عائلي)",
  clientRole: "plaintiff",
  legalBranch: "تجاري",
  caseText: CASE_FACTS_AR,
  lawyerNotes: "بيانات تجريبية: ركّز على أثر التأخير والكمية الناقصة.",
  plaintiffName: "شركة المثال الأول",
  defendantName: "مؤسسة المثال الثاني",
};

export const ADMIN_TOOL_SAMPLES: Readonly<Record<string, ToolSampleEntry>> = Object.freeze({
  "echo-fast": { why: "اختبار اتصال داخلي، لا شاشة له." },
  "echo-job": { why: "اختبار اتصال داخلي، لا شاشة له." },
  communicate: {
    href: page("communicate"),
    draft: {
      type: "email",
      tone: "رسمي",
      recipient: "مؤسسة المثال الثاني",
      subject: "متابعة موعد التسليم",
      body: `${SAMPLE_TAG_AR} نطلب تأكيد الموعد الجديد لتسليم الكمية المتبقية من الأثاث المكتبي.`,
    },
  },
  "business-letter": {
    href: page("business-letter"),
    draft: {
      type: "letter",
      tone: "رسمي",
      recipient: "مؤسسة المثال الثاني",
      subject: "تحديد موعد اجتماع",
      body: `${SAMPLE_TAG_AR} نود تحديد موعد اجتماع الأسبوع القادم لمراجعة جدول التوريد.`,
    },
  },
  "najiz-optimizer": { href: page("najiz-optimizer"), draft: { inputText: longMemoAr() } },
  "quick-answer": { href: page("quick-answer"), draft: { question: `${SAMPLE_TAG_AR} ما مدة فترة التجربة في عقد العمل؟` } },
  floating: { why: "نافذة «مساعد نظامي» تظهر فوق صفحات الموقع لحساب الفرد، ولا صفحة مستقلة لها." },
  "library-assistant": {
    // Its own page is outside /ai; ResearchStudio reads the same draft.
    href: "/laws/research",
    draft: { question: `${SAMPLE_TAG_AR} متى يحق للمشتري فسخ عقد البيع لتأخر التسليم؟` },
  },
  assistant: {
    href: page("assistant"),
    draft: { message: `${SAMPLE_TAG_AR} تأخر المورّد ستين يوماً عن موعد التسليم. ما الخيارات النظامية المتاحة للمشتري؟` },
  },
  "canvas-card": { why: "زر داخل لوحة القضية في مساحة المحامي، يعمل على بطاقات قضية محفوظة." },
  "case-brief": {
    href: page("case-brief"),
    draft: { role_note: `${SAMPLE_TAG_AR} وكيل المدعية في دعوى تأخر توريد أثاث مكتبي`, want_requests: true },
    note: "أرفق ملف القضية بنفسك؛ الأداة لا تعمل دون ملف.",
  },
  "brief-check": {
    href: page("brief-check"),
    draft: {
      clientRole: "defendant",
      courtType: "المحكمة التجارية",
      caseType: "دعوى توريد",
      notes: "بيانات تجريبية",
      memoMode: "paste",
      memoPaste: MEMO_AR,
    },
  },
  wargaming: {
    href: page("wargaming"),
    draft: { role: "plaintiff", area: "", areaOther: "", summary: CASE_FACTS_AR, targets: ["opponent", "court"] },
  },
  "analyze-strength": {
    href: page("analyze-strength"),
    draft: {
      role: "plaintiff",
      case_summary: CASE_FACTS_AR,
      evidence_notes: "عقد التوريد، ومحضر استلام الدفعة الأولى، والإخطار الكتابي (بيانات تجريبية).",
      opponent_points: "يدفع الخصم بأن التأخير كان لعذر أبلغ به.",
    },
  },
  "contract-drafter": { href: page("contract-drafter"), draft: CONTRACT_FORM },
  "simple-contract": { href: page("simple-contract"), draft: CONTRACT_FORM },
  "contracts-pro": {
    href: page("contracts-pro"),
    draft: {
      complexity: "simple",
      party1: party("شركة المثال الأول"),
      party2: party("مؤسسة المثال الثاني"),
      contractDesc: CASE_FACTS_AR,
      draftSide: "first",
    },
  },
  "contract-review": {
    href: page("contract-review"),
    draft: {
      rPartyFocus: "شركة المثال الأول (العميل)",
      rFears: "بيانات تجريبية: وقف الخدمة دون إخطار، والتجديد التلقائي",
      rOtherParty: "مؤسسة المثال الثاني",
      rContractText: CONTRACT_AR,
    },
  },
  "contract-negotiator": { why: "أُغلقت شاشتها؛ مواقف التفاوض أصبحت ضمن مراجعة العقد.", href: page("contract-negotiator") },
  "legal-opinion-consult": { href: page("legal-opinion-consult"), draft: { description: CASE_FACTS_AR, topicArea: "commercial" } },
  "legal-research": { href: page("legal-research"), draft: { description: CASE_FACTS_AR, researchType: "topic" } },
  "legal-study": { href: page("legal-study"), draft: { description: CASE_FACTS_AR, topicArea: "commercial", caseType: "تجاري", stage: "ما قبل الدعوى", position: "مدعٍ محتمل" } },
  "due-diligence": {
    href: page("due-diligence"),
    draft: {
      description: `${SAMPLE_TAG_AR} تنوي شركة المثال الأول شراء ستين في المئة من حصص شركة مقاولات، ويهمها وضع عقودها والتزاماتها تجاه العاملين والزكاة.`,
      entityName: "شركة المثال للمقاولات", entityType: "company", goal: "acquisition", side: "buyer", scope: "legal_structure,contracts,employment,tax",
      structure: "شراء حصص أو أسهم", legalForm: "ذات مسؤولية محدودة", listed: "لا أحد منهما", foreign: "لا يوجد", room: "مقيدة الوصول أو لم تكتمل", sector: "مقاولات عامة", cutoff: "",
    },
  },
  "legal-opinion-letter": {
    href: page("legal-opinion-letter"),
    draft: {
      letterType: "demand",
      senderRole: "company",
      senderName: "شركة المثال الأول",
      recipientType: "company",
      recipientName: "مؤسسة المثال الثاني",
      letterSubject: `${SAMPLE_TAG_AR} المطالبة بتسليم الكمية الناقصة من الأثاث المكتبي أو رد قيمتها`,
    },
  },
  "legal-drafter": { href: page("legal-drafter"), draft: MEMO_WIZARD },
  // No address of its own (AI_TOOL_PAGES): the super admin meets its studio on the drafting page.
  "sayegh-v2": { href: page("legal-drafter"), draft: MEMO_WIZARD },
});

export function toolSampleEntry(tool: string): ToolSampleEntry | null {
  return Object.prototype.hasOwnProperty.call(ADMIN_TOOL_SAMPLES, tool) ? ADMIN_TOOL_SAMPLES[tool] : null;
}

export function isToolSample(entry: ToolSampleEntry | null): entry is ToolSample {
  return entry !== null && "draft" in entry;
}

/** Drops every sample still waiting in this tab; a draft the admin typed himself is left alone. */
export function clearToolSamples(storage: DraftStorage | null | undefined, nowMs: number): void {
  for (const tool of Object.keys(ADMIN_TOOL_SAMPLES)) {
    if (loadToolDraft(storage, tool, nowMs)?.[SAMPLE_MARK] === true) clearToolDraft(storage, tool);
  }
}

/**
 * Writes the tool's sample where its page will look for it and returns the
 * address to open, or null (no sample, blocked storage). The other samples are
 * dropped first: two tools may share one page, and only the one asked for may fill it.
 */
export function prepareToolSample(storage: DraftStorage | null | undefined, tool: string, nowMs: number): string | null {
  const entry = toolSampleEntry(tool);
  if (!isToolSample(entry)) return null;
  clearToolSamples(storage, nowMs);
  return saveToolDraft(storage, tool, { ...entry.draft, [SAMPLE_MARK]: true }, nowMs) ? entry.href : null;
}

/** The tool whose sample this page (pathname) is showing, or null. */
export function sampleToolOnPage(storage: DraftStorage | null | undefined, pathname: string, nowMs: number): string | null {
  for (const [tool, entry] of Object.entries(ADMIN_TOOL_SAMPLES)) {
    if (!isToolSample(entry) || entry.href.split("?")[0] !== pathname) continue;
    if (loadToolDraft(storage, tool, nowMs)?.[SAMPLE_MARK] === true) return tool;
  }
  return null;
}
