/**
 * A-34 (profile audit 2026-12-10): the invoice functions and routes answer a
 * few refusals in English; the lawyer's screens show them in Arabic. A known
 * server sentence is translated, an Arabic one is shown as it is, anything
 * else gives the caller's own Arabic fallback. Pure.
 */

const FINANCE_ERROR_AR: Record<string, string> = {
  "Invoice not found": "لم يُعثر على بيان الأتعاب هذا — قد يكون أُلغي أو حُذف.",
  "Forbidden": "لا تملك صلاحية على بيان الأتعاب هذا.",
  "Failed to create invoice": "تعذّر إصدار بيان الأتعاب. حاول مرة أخرى.",
  "Failed to update payment": "تعذّر تسجيل التحصيل. حاول مرة أخرى.",
  "Failed to void invoice": "تعذّر إلغاء بيان الأتعاب. حاول مرة أخرى.",
  "Invoice is not collectable": "بيان الأتعاب هذا لم يعد قابلاً للتحصيل — قد يكون حُصّل بالفعل. حدّث الصفحة.",
  "paymentId required": "تعذّر تحديد بيان الأتعاب المطلوب.",
  "Internal server error": "حدث خطأ في الخادم. حاول مرة أخرى.",
};

const hasArabic = (text: string) => /[؀-ۿ]/.test(text);

export function financeErrorAr(raw: unknown, fallbackAr: string): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return fallbackAr;
  if (FINANCE_ERROR_AR[text]) return FINANCE_ERROR_AR[text];
  return hasArabic(text) ? text : fallbackAr;
}
