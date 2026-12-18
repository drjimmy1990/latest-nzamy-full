/**
 * businessLetter.ts — «خطاب رسمي» for companies and small establishments
 * (owner v9, 16 Dec 2026, rule ح١٢: «مسار خطاب إداري/تجاري مبسط فقط دون عرائض
 * ترافع أو صلاحيات محامٍ»).
 *
 *  - For the company and the small-establishment account only; a lawyer or a
 *    law firm has «الرأي الفصل» and its letters, which stay closed to these two.
 *  - Three kinds only: a letter, a reply and an official e-mail. The legal
 *    notice (`notice`) is a lawyer's letter and is not offered.
 *  - A request for a court paper, or a letter addressed to a court, is refused
 *    before the run starts, so before any point is charged.
 *  - It runs the same writing workflow as the lawyer's short message
 *    (`communicate`), so nothing new has to be installed; the tool itself ships
 *    off until the admin turns it on.
 *
 * Pure and import-free: tools.ts, the page and `node --test` all read it.
 */

export const BUSINESS_LETTER_TOOL = "business-letter";
export const BUSINESS_LETTER_PAGE = "/ai/business-letter";
export const BUSINESS_LETTER_ROLES = ["corporate", "micro"] as const;
/** Where a company orders a paper only a licensed lawyer writes. */
export const BUSINESS_LETTER_SERVICES_HREF = "/dashboard/client/services";

export const BUSINESS_LETTER_TYPES = [
  { id: "letter", label: "خطاب إداري أو تجاري", hint: "إلى عميل أو مورد أو موظف أو جهة إدارية" },
  { id: "reply", label: "رد على خطاب أو شكوى", hint: "رد مهذب يوضح موقفكم والخطوة التالية" },
  { id: "email", label: "بريد إلكتروني رسمي", hint: "بسطر موضوع وتحية وخاتمة" },
] as const;
export type BusinessLetterType = (typeof BUSINESS_LETTER_TYPES)[number]["id"];

export const BUSINESS_LETTER_NOTICE_AR =
  "خطاب إداري أو تجاري مبسّط. ليس رأياً قانونياً، ولا يصلح مذكرةً أو لائحةً تُقدَّم إلى محكمة. راجعه قبل إرساله.";
export const BUSINESS_LETTER_COURT_REFUSAL_AR =
  "هذا المسار للخطابات الإدارية والتجارية فقط. المذكرات واللوائح وما يُوجَّه إلى المحاكم يعدّه محامٍ مرخّص؛ اطلب الخدمة من «اطلب خدمة».";

/** One spelling per letter, no diacritics: «لائحةُ الدعوى» → «لائحه الدعوي». */
function plain(text: string): string {
  return text
    .replace(/[ً-ْٰـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ");
}

const COURT_PAPER =
  /(?:لائحه|صحيفه|مذكره|عريضه)\s+(?:ال)?(?:دعوي|ادعاء|اعتراض|اعتراضيه|استئناف|استئنافيه|نقض|جوابيه|دفاع|دفوع|قضائيه|ترافع|مرافعه|التماس)|التماس\s+اعاده\s+(?:ال)?نظر|(?:بصفتي|بصفتنا)\s+(?:محامي|محاميا|المحامي|وكيلا\s+شرعيا)|(?:^|[\s،.:؛])(?:موكلي|موكلتي|موكلنا)(?=$|[\s،.:؛])/;
const COURT_RECIPIENT = /محكمه|المحاكم|ديوان المظالم|النيابه العامه|قاضي|فضيله|الدائره\s+(?:التجاريه|العماليه|القضائيه|الاداريه|الجزائيه|الحقوقيه)/;

/** True when the request is for a court paper, or the letter goes to a court. */
export function asksForCourtPaper(input: { recipient?: string | null; subject?: string | null; body: string }): boolean {
  if (input.recipient && COURT_RECIPIENT.test(plain(input.recipient))) return true;
  return COURT_PAPER.test(plain(`${input.subject ?? ""}\n${input.body}`));
}

export function isBusinessLetterType(value: unknown): value is BusinessLetterType {
  return BUSINESS_LETTER_TYPES.some((t) => t.id === value);
}
