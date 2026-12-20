/**
 * businessLetter.ts — «خطاب رسمي» for companies and small establishments
 * (owner v9, 16 Dec 2026, rule ح١٢: «مسار خطاب إداري/تجاري مبسط فقط دون عرائض
 * ترافع أو صلاحيات محامٍ»).
 *
 *  - For the company and the small-establishment account only; a lawyer or a
 *    law firm has «الرأي الفصل» and its letters, which stay closed to these two.
 *  - Three kinds only: a letter, a reply and an official e-mail. The legal
 *    notice (`notice`) is a lawyer's letter and is not offered.
 *  - A request for a court paper, or a letter addressed to a court, is no
 *    longer refused (owner v10, 19 Dec 2026, OWN18-07 and R29-R30 row ١٦,
 *    replacing ح١٢'s refusal): the server turns it into a simplified outline
 *    (`outline`), the idea and the structure only — no article texts, no
 *    pleading wording (Law Practice Art. 18: a pleading stays a licensed
 *    lawyer's work). Same price as the letter (5 points). Its own output
 *    check: the workflow's `outline` mark, no article number or pleading
 *    formula (else refunded), and the owner's stamp added by the server.
 *  - It runs the same writing workflow as the lawyer's short message
 *    (`communicate`), so nothing new has to be installed; the tool itself ships
 *    off until the admin turns it on.
 *
 * Pure and import-free: tools.ts, the page and `node --test` all read it.
 */

export const BUSINESS_LETTER_TOOL = "business-letter";
export const BUSINESS_LETTER_PAGE = "/ai/business-letter";
export const BUSINESS_LETTER_ROLES = ["corporate", "micro"] as const;

export const BUSINESS_LETTER_TYPES = [
  { id: "letter", label: "خطاب إداري أو تجاري", hint: "إلى عميل أو مورد أو موظف أو جهة إدارية" },
  { id: "reply", label: "رد على خطاب أو شكوى", hint: "رد مهذب يوضح موقفكم والخطوة التالية" },
  { id: "email", label: "بريد إلكتروني رسمي", hint: "بسطر موضوع وتحية وخاتمة" },
] as const;
export type BusinessLetterType = (typeof BUSINESS_LETTER_TYPES)[number]["id"];

export const BUSINESS_LETTER_NOTICE_AR =
  "خطاب إداري أو تجاري مبسّط. ليس رأياً قانونياً، ولا يصلح مذكرةً أو لائحةً تُقدَّم إلى محكمة. راجعه قبل إرساله.";

/** OWN18-07: the kind the server sets for a court paper; never chosen in the browser. */
export const BUSINESS_LETTER_OUTLINE_TYPE = "outline";
/** OWN18-07, verbatim: the stamp at the end of every outline (added by the server). */
export const BUSINESS_LETTER_OUTLINE_STAMP_AR =
  "هذه صياغة أولية مبسّطة لتوضيح الفكرة؛ ولصياغة قانونية احترافية قابلة للتقديم أمام القضاء تواصل مع محامٍ مرخّص من نظامي";
/** The line above the result. */
export const BUSINESS_LETTER_OUTLINE_NOTE_AR =
  "طلبك ورقة تُقدَّم إلى جهة قضائية، فكتبنا صياغة أولية مبسّطة للفكرة والهيكل فقط؛ وليست لائحة أو مذكرة جاهزة للتقديم.";
/** Before the press: the same price buys an outline, not a letter; and how to ask for the letter. */
export const BUSINESS_LETTER_OUTLINE_AHEAD_AR =
  "طلبك يذكر ورقة تُقدَّم إلى جهة قضائية أو خطاباً موجَّهاً إليها، فسنكتب لك صياغة أولية مبسّطة للفكرة والهيكل فقط، بالسعر نفسه. إن أردت خطاباً إدارياً عادياً فأعد صياغة طلبك بلا ذكرها.";
/** OWN18-07: the button to the existing request form. */
export const BUSINESS_LETTER_LAWYER_BUTTON_AR = "حوّل طلبك لمحامٍ من نظامي";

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

/** An article number or a pleading formula: what an outline must not carry. */
const PLEADING_IN_OUTLINE =
  /ماده\s*(?:رقم\s*)?[(\[]?\s*[0-9٠-٩]|(?:اصحاب|صاحب)\s+الفضيله|فضيلتكم|(?:^|[\s،.:؛])[ونف]?[ني]لتمس|الحكم\s+بالزام/;

/** OWN18-07: the reason an outline is refused (refunded), or null. */
export function outlinePleadingIssue(text: string): string | null {
  return PLEADING_IN_OUTLINE.test(plain(text)) ? "pleading wording or an article number" : null;
}
