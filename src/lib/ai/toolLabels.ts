/**
 * toolLabels.ts — an AI run's tool as a person reads it: the Arabic name, and
 * the page that runs the tool (null when the tool has no page of its own). Used
 * by /ai/runs/[id] and the activity log.
 *
 * toolLabels.test.ts walks AI_TOOLS: a unit that adds a registry tool adds its
 * two entries here in the same commit. An `ai_runs.tool` id is never looked up
 * in the human-service catalogue, or the reverse (preflight R19).
 *
 * Pure and import-free, so a page may import it and `node --test` runs it.
 */

export const AI_TOOL_LABELS_AR: Readonly<Record<string, string>> = {
  "echo-fast": "أداة اختبار",
  "echo-job": "أداة اختبار",
  // l28 item B (owner ٩): the short message of «الخطابات والمراسلات» in «الرأي الفصل».
  communicate: "الرأي الفصل — رسالة قصيرة",
  // Owner v9 (16 Dec 2026), rule ح١٢.
  "business-letter": "خطاب رسمي",
  "najiz-optimizer": "منقح ناجز",
  // l28 item A (owner ٩): both run on one page, «المستشار القانوني الذكي».
  "quick-answer": "المستشار القانوني الذكي — سؤال سريع",
  // Q181 (batch l13): the floating help window's free legal questions.
  floating: "مساعد نظامي — سؤال قانوني مجاني",
  "library-assistant": "مساعد المكتبة",
  assistant: "المستشار القانوني الذكي — محادثة",
  "canvas-card": "بطاقة الكانفاس الذكية",
  // l28 item E (owner ٩): the brief's name; it replaces the owner-٤٤١ name.
  "case-brief": "إحاطة القضية وطلبات الموكل",
  "brief-check": "مراجعة وتدقيق مذكرة",
  wargaming: "المحاكي الشامل",
  // l28 item C (owner ٩): a path of «المحاكي الشامل للقضايا».
  "analyze-strength": "المحاكي الشامل — تقييم قوة الموقف السريع",
  "contract-drafter": "محترف العقود المختصر",
  "simple-contract": "صائغ العقود المبسّط",
  "contracts-pro": "محترف العقود",
  "contract-review": "مراجعة العقد بالذكاء الاصطناعي",
  "contract-negotiator": "مفاوض العقود",
  "legal-opinion-consult": "الرأي الفصل — استشارة",
  "legal-research": "الرأي الفصل — بحث قانوني",
  "legal-study": "الرأي الفصل — دراسة قانونية",
  "due-diligence": "الرأي الفصل — العناية الواجبة",
  "legal-opinion-letter": "الرأي الفصل — خطاب",
  "legal-drafter": "الصائغ القانوني",
  // l21 (owner v4.5, zero tech leak): the customer's name for it is «الصائغ القانوني», never a version.
  "sayegh-v2": "الصائغ القانوني",
};

export const AI_TOOL_PAGES: Readonly<Record<string, string | null>> = {
  "echo-fast": null,
  "echo-job": null,
  // l28 (owner ٩): the short message inside «الرأي الفصل» (no redirect hop, R3).
  communicate: "/ai/legal-opinion?type=letter&style=short",
  "business-letter": "/ai/business-letter",
  "najiz-optimizer": "/ai/najiz-optimizer",
  // l28 (owner ٩): one page, two modes — each id opens its own mode (no redirect hop, R3).
  "quick-answer": "/ai/assistant?mode=quick",
  // A window on the site's pages, not a page of its own.
  floating: null,
  "library-assistant": null,
  assistant: "/ai/assistant?mode=chat",
  "canvas-card": null,
  "case-brief": "/ai/analyze",
  // l28 item F (owner ٩): the second tab of «الصائغ القانوني» (no redirect hop, R3).
  "brief-check": "/ai/draft?tab=review",
  // l28 (owner ٩): one page, two paths — each id opens its own path (no redirect hop, R3).
  wargaming: "/ai/wargaming?path=full",
  "analyze-strength": "/ai/wargaming?path=strength",
  "contract-drafter": "/ai/contract-drafter",
  "simple-contract": "/ai/simple-contract",
  "contracts-pro": "/ai/contracts",
  // l28 item D (owner ٩): the review opens itself (app/ai/contracts/_mode.ts); the
  // negotiator's page is deleted and its old runs open the review, whose clauses
  // carry the three stances now.
  "contract-review": "/ai/contracts?mode=review",
  "contract-negotiator": "/ai/contracts?mode=review",
  "legal-opinion-consult": "/ai/legal-opinion",
  "legal-research": "/ai/legal-opinion",
  "legal-study": "/ai/legal-opinion",
  "due-diligence": "/ai/legal-opinion",
  "legal-opinion-letter": "/ai/legal-opinion",
  "legal-drafter": "/ai/draft",
  "sayegh-v2": null,
};

export function aiToolLabelAr(id: string): string {
  return Object.prototype.hasOwnProperty.call(AI_TOOL_LABELS_AR, id) ? AI_TOOL_LABELS_AR[id] : "أداة ذكاء اصطناعي";
}
