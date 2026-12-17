/**
 * aiAdminLabels.ts — owner note 6 (8 Dec 2026): the admin AI usage page
 * («تشغيلات الذكاء الاصطناعي») speaks Arabic: every tool by its name, every
 * error a run ends with by what happened, the two connection-test tools apart
 * from the customers' tools, and a run's points in words.
 *
 * The customer-facing names come from toolLabels.ts; the admin page adds only
 * what an admin needs to tell two tools apart (the two drafters share the
 * customer's name «الصائغ القانوني»). Each label is shown with the tool's id
 * beside it, so an id in a log still matches a row.
 *
 * Pure: relative imports only, so `node --test` runs it.
 */
import { AI_TOOL_LABELS_AR } from "./toolLabels.ts";

const ADMIN_OVERRIDES: Readonly<Record<string, string>> = Object.freeze({
  "legal-drafter": "الصائغ القانوني — المسار المعتاد (تحليل ثم صياغة)",
  "sayegh-v2": "الصائغ القانوني المتكامل (الإصدار الثاني)",
  "echo-fast": "اختبار الاتصال — فوري",
  "echo-job": "اختبار الاتصال — مؤجَّل",
});

const TEST_TOOLS: ReadonlySet<string> = new Set(["echo-fast", "echo-job"]);

/** The tool's Arabic name on the admin page; an unknown id is shown as it is. */
export function adminToolLabelAr(id: string): string {
  if (Object.prototype.hasOwnProperty.call(ADMIN_OVERRIDES, id)) return ADMIN_OVERRIDES[id];
  if (Object.prototype.hasOwnProperty.call(AI_TOOL_LABELS_AR, id)) return AI_TOOL_LABELS_AR[id];
  return id;
}

/** The two connection-test tools (shown apart, never with the customers' tools). */
export function isTestTool(id: string): boolean {
  return TEST_TOOLS.has(id);
}

/** What each error a run can end with means (ai_runs.error_code). */
export const AI_RUN_ERROR_LABELS_AR: Readonly<Record<string, string>> = Object.freeze({
  ungrounded: "إجابة لم تستند إلى المصادر المرسلة",
  citation_invented: "إحالة نظامية لا توجد في المكتبة ولا في مستند المستخدم",
  citation_unread_file: "إحالة لا توجد في المكتبة، والمرفق لا تُقرأ نصوصه",
  citation_malformed: "إحالة نظامية ناقصة",
  citation_unavailable: "لم تُجب المكتبة عند التحقق من الإحالات",
  citation_limit: "إحالات نظامية أكثر من حد التحقق",
  model_error: "تعذّر الاتصال بالنموذج",
  schema_invalid: "رد النموذج بشكل غير صالح",
  output_truncated: "انقطع رد النموذج قبل اكتماله",
  model_refused: "رفض النموذج الطلب",
  input_rejected: "رُفضت المدخلات",
  download_failed: "تعذّر تنزيل الملفات المرفوعة",
  no_queries: "لم تُكتب عبارات بحث في المكتبة",
  no_sources: "لم يُعثر على نصوص مطابقة في المكتبة",
  timeout: "انتهت المهلة دون رد",
  bad_reply: "رد غير مفهوم من خادم الأتمتة",
  output_blocked: "حُجب الرد (نقل من التعليمات الداخلية)",
  store_failed: "تعذّر حفظ النتيجة",
  internal: "خطأ داخلي",
  paste_link_failed: "تعذّر قراءة الرابط الملصق",
});

/** An error code in Arabic; an unknown code is shown as it is, nothing for none. */
export function aiRunErrorLabelAr(code: string | null | undefined): string {
  if (!code) return "";
  return Object.prototype.hasOwnProperty.call(AI_RUN_ERROR_LABELS_AR, code) ? AI_RUN_ERROR_LABELS_AR[code] : code;
}

/**
 * A run's points in words. Not charged with a price of 0: a free question or
 * the plan's own allowance (ai_start_free_question / ai_start_plan_allowance_run).
 * Not charged with a price: an admin's run, or charging was off.
 */
export function runPointsLabelAr(r: { charged: boolean; charged_points: number; price_points: number; refunded_at: string | null; conversation_id?: string | null }): string {
  if (r.charged) return `${r.charged_points}${r.refunded_at ? " (أُعيدت)" : ""}`;
  // A conversation tool charges its first message; every later message is stored at price 0.
  if (!r.price_points && r.conversation_id) return "ضمن سعر المحادثة (رسالة متابعة)";
  if (!r.price_points) return "مجاني (سؤال مجاني أو من رصيد الباقة)";
  return `لم يُخصم (سعرها ${r.price_points})`;
}
