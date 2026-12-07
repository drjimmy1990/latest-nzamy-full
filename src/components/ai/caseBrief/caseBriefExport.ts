/**
 * l28 Track M item E (owner ٩): «إحاطة القضية وطلبات الموكل» — the brief of
 * /ai/analyze (tool id case-brief, unchanged) as a clean case file:
 *   - «تصدير ملف القضية المنقّح (.md)»: caseBriefMarkdown;
 *   - the copied text, its .txt and its Word file (AiResultActions), and what
 *     «أرسِل إلى الصائغ القانوني» and the send menu's drafter carry: caseBriefText;
 *   - what the send menu hands the assistant: caseBriefAssistantText (l28 fix
 *     round 1, M5: the client requests first, then what fits in its box).
 * Both hold the case card, the story, what stood out, the assessment, the
 * options, the questions and the client requests — never raw JSON (the old
 * export put the case card through JSON.stringify).
 *
 * Pure: no imports, so node --test runs it.
 */

export const CASE_BRIEF_TITLE_AR = "إحاطة القضية وطلبات الموكل";
export const CASE_BRIEF_MD_EXPORT_AR = "تصدير ملف القضية المنقّح (.md)";
export const CASE_BRIEF_MD_FILENAME = "case-brief.md";
export const CASE_BRIEF_SEND_TO_DRAFTER_AR = "أرسِل إلى الصائغ القانوني";

export interface CaseBriefClientRequest {
  /** Its place in the list, 1-based, for the badge. */
  id: number;
  /** الطلب الموجّه للعميل */
  request: string;
  /** لماذا هذا الطلب — مرتبط بثغرة محددة في الأوراق */
  reason: string;
  priority: "critical" | "high" | "normal";
  type: "document" | "info" | "witness" | "financial";
}

export interface CaseBriefResult {
  caseCard: {
    type: string;
    stage: string;
    position: string;
    parties: string;
    court: string;
    caseNo: string;
    claim: string;
  };
  story: string;
  highlights: Array<{ kind: "error" | "warning" | "info"; text: string }>;
  /** null: the brief gave no assessment (owner ١٧٤ — never a made-up «متوسط»). */
  assessment: "strong" | "medium" | "weak" | null;
  assessmentReason: string;
  // No link comes from the model: the server's shape has none (tools.ts caseBriefOutput).
  options: Array<{ label: string; requires: string }>;
  questions: string[];
  /** الطلبات الذكية التي يجب توجيهها للعميل — مشتقة من الثغرات المكتشفة */
  clientRequests: CaseBriefClientRequest[];
}

/** The server's brief, with each client request numbered for its badge. */
export function asCaseBrief(output: Record<string, unknown> | null): CaseBriefResult | null {
  if (!output || typeof output.story !== "string") return null;
  const brief = output as unknown as CaseBriefResult;
  return {
    ...brief,
    caseCard: { ...(brief.caseCard ?? {}) } as CaseBriefResult["caseCard"],
    highlights: Array.isArray(brief.highlights) ? brief.highlights : [],
    options: Array.isArray(brief.options) ? brief.options : [],
    questions: Array.isArray(brief.questions) ? brief.questions : [],
    clientRequests: (Array.isArray(brief.clientRequests) ? brief.clientRequests : []).map((r, i) => ({ ...r, id: i + 1 })),
  };
}

export const CASE_CARD_ROWS_AR: ReadonlyArray<readonly [keyof CaseBriefResult["caseCard"], string]> = [
  ["type", "نوع القضية"],
  ["stage", "المرحلة"],
  ["position", "موقفنا"],
  ["claim", "المبلغ / المطالبة"],
  ["court", "المحكمة"],
  ["caseNo", "رقم القضية"],
  ["parties", "الأطراف"],
];
export const CASE_BRIEF_ASSESSMENT_AR: Readonly<Record<"strong" | "medium" | "weak", string>> = { strong: "قوي", medium: "متوسط", weak: "ضعيف" };
export const CASE_BRIEF_UNRATED_AR = "لم يُحدَّد في التحليل";
const HIGHLIGHT_AR: Readonly<Record<CaseBriefResult["highlights"][number]["kind"], string>> = { error: "خطأ", warning: "تنبيه", info: "ملاحظة" };
export const CLIENT_REQUEST_PRIORITY_AR: Readonly<Record<CaseBriefClientRequest["priority"], string>> = { critical: "عاجل جداً", high: "مهم", normal: "اعتيادي" };
export const CLIENT_REQUEST_TYPE_AR: Readonly<Record<CaseBriefClientRequest["type"], string>> = { document: "مستند", financial: "مالي", witness: "شاهد", info: "معلومة" };

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const or = (v: unknown): string => str(v) || "—";

export function caseBriefAssessmentAr(a: CaseBriefResult["assessment"]): string {
  return a && Object.prototype.hasOwnProperty.call(CASE_BRIEF_ASSESSMENT_AR, a) ? CASE_BRIEF_ASSESSMENT_AR[a] : CASE_BRIEF_UNRATED_AR;
}

function requestTags(r: CaseBriefClientRequest): string {
  return [CLIENT_REQUEST_PRIORITY_AR[r.priority], CLIENT_REQUEST_TYPE_AR[r.type]].filter(Boolean).join(" · ");
}

/** «تصدير ملف القضية المنقّح (.md)»: the brief as a Markdown case file; an empty section is left out. */
export function caseBriefMarkdown(r: CaseBriefResult): string {
  const out: string[] = [`# ${CASE_BRIEF_TITLE_AR}`];
  out.push("## بطاقة القضية", CASE_CARD_ROWS_AR.map(([key, label]) => `- **${label}:** ${or(r.caseCard[key])}`).join("\n"));
  out.push("## القصة باختصار", or(r.story));
  const highlights = r.highlights.filter((h) => str(h?.text));
  if (highlights.length > 0) out.push("## ما لفت الانتباه", highlights.map((h) => `- **${HIGHLIGHT_AR[h.kind] ?? HIGHLIGHT_AR.info}:** ${str(h.text)}`).join("\n"));
  const reason = str(r.assessmentReason);
  out.push("## التقييم الأولي", `**${caseBriefAssessmentAr(r.assessment)}**${reason ? ` — ${reason}` : ""}\n\n> تقييم مبدئي قائم على المعطيات المتاحة — وليس حكماً نهائياً.`);
  const options = r.options.filter((o) => str(o?.label));
  if (options.length > 0) out.push("## الخيارات المتاحة", options.map((o, i) => `${i + 1}. ${str(o.label)}${str(o.requires) ? ` — يتطلب: ${str(o.requires)}` : ""}`).join("\n"));
  const questions = r.questions.map(str).filter(Boolean);
  if (questions.length > 0) out.push("## أسئلة للمحامي", questions.map((q, i) => `${i + 1}. ${q}`).join("\n"));
  const requests = r.clientRequests.filter((q) => str(q?.request));
  if (requests.length > 0) {
    out.push(
      "## طلبات ذكية من العميل",
      requests.map((q, i) => `${i + 1}. **${str(q.request)}** (${requestTags(q)})${str(q.reason) ? `\n   السبب: ${str(q.reason)}` : ""}`).join("\n"),
    );
  }
  return `${out.join("\n\n")}\n`;
}

/** The plain-text file's sections, in its order: the case file, then the client requests (null when none). */
function caseBriefTextSections(r: CaseBriefResult): { body: string[]; requests: string | null } {
  const out: string[] = [];
  out.push(["بطاقة القضية:", ...CASE_CARD_ROWS_AR.map(([key, label]) => `${label}: ${or(r.caseCard[key])}`)].join("\n"));
  out.push(`القصة باختصار:\n${or(r.story)}`);
  const highlights = r.highlights.filter((h) => str(h?.text));
  if (highlights.length > 0) out.push(["ما لفت الانتباه:", ...highlights.map((h) => `- ${HIGHLIGHT_AR[h.kind] ?? HIGHLIGHT_AR.info}: ${str(h.text)}`)].join("\n"));
  const reason = str(r.assessmentReason);
  out.push(`التقييم الأولي: ${caseBriefAssessmentAr(r.assessment)}${reason ? ` — ${reason}` : ""}\n(تقييم مبدئي قائم على المعطيات المتاحة — وليس حكماً نهائياً.)`);
  const options = r.options.filter((o) => str(o?.label));
  if (options.length > 0) out.push(["الخيارات المتاحة:", ...options.map((o, i) => `${i + 1}. ${str(o.label)}${str(o.requires) ? ` — يتطلب: ${str(o.requires)}` : ""}`)].join("\n"));
  const questions = r.questions.map(str).filter(Boolean);
  if (questions.length > 0) out.push(["أسئلة للمحامي:", ...questions.map((q, i) => `${i + 1}. ${q}`)].join("\n"));
  const requests = r.clientRequests.filter((q) => str(q?.request));
  return {
    body: out,
    requests: requests.length > 0
      ? ["طلبات ذكية من العميل:", ...requests.map((q, i) => `${i + 1}. ${str(q.request)} (${requestTags(q)})${str(q.reason) ? ` — السبب: ${str(q.reason)}` : ""}`)].join("\n")
      : null,
  };
}

/** The same file in plain lines: what the page copies, saves as .txt or Word, and hands to the drafter. */
export function caseBriefText(r: CaseBriefResult): string {
  const { body, requests } = caseBriefTextSections(r);
  return [CASE_BRIEF_TITLE_AR, ...body, ...(requests ? [requests] : [])].join("\n\n");
}

/**
 * l28 fix round 1 (M5): what «إرسال مع السياق» hands the assistant, whose message
 * box takes `maxChars` of context (ASSISTANT_HANDOFF_MAX_CHARS). The file ends
 * with the client requests, so a cut from the end lost them: here they come
 * FIRST, then the other sections in the file's order, each whole while it fits;
 * the first that does not fit is cut with «…» and the rest left out. `cut`
 * says the assistant got a shortened copy (the menu item and its page say so).
 */
export function caseBriefAssistantText(r: CaseBriefResult, maxChars: number): { text: string; cut: boolean } {
  const { body, requests } = caseBriefTextSections(r);
  const sep = "\n\n";
  let text = "";
  for (const part of [CASE_BRIEF_TITLE_AR, ...(requests ? [requests] : []), ...body]) {
    const next = text ? `${text}${sep}${part}` : part;
    if (next.length <= maxChars) {
      text = next;
      continue;
    }
    const lead = text ? `${text}${sep}` : "";
    const room = maxChars - lead.length - 1;
    if (room >= 40) text = `${lead}${part.slice(0, room).trimEnd()}…`;
    return { text, cut: true };
  }
  return { text, cut: false };
}
