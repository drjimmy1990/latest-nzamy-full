/**
 * citationLabels.ts — how a checked reference reads (release 29, C1 and C2). One wording for the list on
 * the screens, the copied and exported reports and the run page.
 *
 * A reference of the client's own that the library does not confirm is delivered, so it must always say
 * whose it is and that it is not confirmed: it never reads as a checked one.
 *
 * Pure: the browser and `node --test` import it.
 */
import type { CitationResult } from "./citationCheck.ts";

type Verdict = Pick<CitationResult, "status" | "missing" | "origin">;

/** What an unconfirmed reference says instead of the plain verdict; null when the plain verdict stands. */
export function citationNoteAr(c: Verdict): string | null {
  if (c.missing === "law_name") return "لم يُذكر معها اسم النظام، فلم نتحقق منها";
  if (c.status !== "not_found" && c.status !== "unchecked") return null;
  const checked = c.status === "not_found";
  if (c.origin === "document") {
    if (!checked) return "وردت في مستندك، ولم نتحقق منها";
    return c.missing === "law" ? "وردت في مستندك، ولم نجد هذا النظام في المكتبة" : "وردت في مستندك، ولا تطابق مادة في هذا النظام";
  }
  if (c.origin === "attachment") {
    return `نقلتها الأداة من مرفقك، ${checked ? "ولا تطابق مادة في المكتبة" : "ولم نتحقق منها"} — راجع الأصل`;
  }
  if (c.origin === "removed") return "لم نطابقها بالمكتبة، فعُدّلت أو حُذفت من النص. راجعها إن كانت في أوراقك";
  if (c.origin === "notes") {
    return `وردت في ملاحظات المراجعة لا في المستند، ${checked ? "ولا تطابق مادة في المكتبة" : "ولم نتحقق منها"}`;
  }
  return null;
}

/** An article of a law that is issued and not yet in force (lawInForce.ts). */
export const PENDING_AR = "لم يبدأ نفاذ نظامها بعد، راجع النظام الساري";

/** The library's verdict as CitationCheckList prints it. */
export function citationVerdictAr(c: Verdict): string {
  const note = citationNoteAr(c);
  if (note) return note;
  switch (c.status) {
    case "ok": return "سارية";
    case "amended": return "معدّلة — راجع نصها الحالي";
    case "repealed": return "ملغاة";
    case "pending": return PENDING_AR;
    case "not_found": return c.missing === "law" ? "لم يُعثر على النظام في المكتبة" : "لا توجد مادة بهذا الرقم في النظام";
    default: return "لم يُتحقق منها";
  }
}

/** The number to show, in Arabic digits: «٨٠», or a bylaw's rule «١/٨». */
export const citedNumberAr = (c: { article: number; item?: string }): string =>
  c.item ? c.item.split("/").map((n) => Number(n).toLocaleString("ar-SA")).join("/") : c.article.toLocaleString("ar-SA");

/**
 * The simplified contract's user is not sent the list of references (he is not a lawyer), so one of his
 * own that is repealed or not confirmed is named in a line of the contract itself; null when there is none.
 */
export function clientReferenceNoticeAr(checks: readonly CitationResult[]): string | null {
  const named = checks
    .filter((c) => c.origin && c.status !== "ok" && c.status !== "amended")
    .map((c) => `المادة ${c.item ?? c.article} من ${c.law}${c.status === "repealed" ? " (ملغاة)" : c.status === "pending" ? " (لم يبدأ نفاذ نظامها بعد)" : ""}`);
  return named.length > 0
    ? `تنبيه: لم تؤكد مكتبة نظامي إحالات وردت في بياناتك: ${named.join("، ")}. راجعها مع محامٍ قبل استخدام العقد.`
    : null;
}
