/**
 * questionSearch.ts — the keyword search for a question asked as a sentence.
 *
 * The relevance functions AND every word, so «ما مدة الإجازة السنوية للعامل؟»
 * matched nothing while the graph was out (backtest 14-Dec: 28 of 45 subject
 * questions came back empty). Here the question is reduced to its content words,
 * searched as «any two of them», and the candidates are ordered by how many of
 * the words each text actually holds.
 *
 * Pure: relative imports only, so `node --test` runs it.
 */
import { parseSearchQuery, stripTashkeel } from "../../utils/normalizeArabic.ts";

/** Words that frame a question or are too common to search by (folded). */
const STOP = new Set(
  `ما ماذا هل متي كيف لماذا من في علي عن الي اذا ان انه التي الذي هو هي هم هذا هذه ذلك تلك لي ليا له لها لهم به بها فيه فيها فما وما ولا لا لم لن قد ثم او ام مع بين عند بعد قبل كل اي كان يكون كانت غير حال حاله لو يعني ايه ازاي امتي كام عايز عاوز اريد ابي ابغي ممكن ينفع يجوز يحق حق حقي حقوقي وفق وفقا بشان حول تكون يتم تم
   نص نصوص الماده ماده المواد رقم نظام النظام انظمه لائحه اللائحه قانون القانون احكام الاحكام حكم الحكم مبدا المبادئ مبادئ سوابق السوابق قضائيه القضائيه محكمه المحكمه
   اقصي ادني الحد تعريف مفهوم معني المقصود يقصد اشرح شرح اكتب كتابه مذكره رد دعوي مطالبه ارجو المنطبقه المطبقه لو سمحت سمحتم شكرا وشكرا السلام عليكم ممكن تكرمت فضلك فضلا يا باشا استاذ حضرتك والله بس طيب خالص اوي صدر الصادر ينص تنص تقول ادعم دعم ذلك استلمت يوم كم باقي تحسب بتتحسب حساب عايزك احسن`
    .split(/\s+/),
);

/** Everyday words → the words the statutes use. */
const SYNONYMS: Record<string, string[]> = {
  شغل: ["العمل"], الشغل: ["العمل"], مرتب: ["الأجر"], راتب: ["الأجر"], راتبه: ["الأجر"], مرتبي: ["الأجر"],
  ولاده: ["الوضع"], الولاده: ["الوضع"], اسيب: ["ترك"], سايب: ["ترك"], يمشيني: ["فسخ"], يفصلني: ["فسخ"], طرد: ["فسخ"], الفصل: ["فسخ", "إنهاء"],
  اجازه: ["إجازة"], اتجوز: ["زواج"], اجوز: ["زواج"], جواز: ["زواج"], الغي: ["فسخ"], غلطه: ["خطأ"], بغلطه: ["خطأ"], اضرني: ["ضرر"],
  يتعاقب: ["عقوبة", "عقاب"], يثبت: ["إثبات"], خناقه: ["اعتداء"], شتيمه: ["سب"], سبه: ["سب", "قذف"],
};

export function foldWord(w: string): string {
  return stripTashkeel(w).replace(/ـ/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");
}

/** The word without «و», «ب», «ل», «لل», «ال»: what a substring match looks for. */
function stem(w: string): string {
  let s = foldWord(w);
  s = s.replace(/^(?:وال|بال|كال|فال|لل|ال)/, "");
  if (s.length > 4 && /^[وبل]/.test(s)) s = s.slice(1);
  return s.replace(/(?:ها|هم|ه|يه|ين|ون|ات)$/, (x) => (s.length - x.length >= 3 ? "" : x));
}

/** One idea in the question, with every word that may carry it. */
export interface Concept {
  words: string[];
}

export const MAX_CONCEPTS = 7;

export function concepts(text: string): Concept[] {
  const out: Concept[] = [];
  const seen = new Set<string>();
  for (const raw of String(text ?? "").replace(/[^\p{L}\p{M}\s]/gu, " ").split(/\s+/)) {
    const f = foldWord(raw);
    if (f.length < 3 || STOP.has(f) || STOP.has(f.replace(/^[وف]/, "")) || STOP.has(f.replace(/^(?:وال|ال)/, ""))) continue;
    const keyWord = Object.hasOwn(SYNONYMS, f) ? f : f.replace(/^(?:وال|ال|و|لل|ب)/, "");
    const alts = Object.hasOwn(SYNONYMS, keyWord) ? SYNONYMS[keyWord] : undefined;
    const plain = stripTashkeel(raw).replace(/^لل/, "ال").replace(/^و(?=ال)/, "");
    // «لساعات»، «لفترة»: the joined «ل» — searched with and without it.
    const words = alts ?? (plain.length >= 5 && plain.startsWith("ل") ? [plain.slice(1), plain] : [plain]);
    const key = stem(words[0]);
    if (key.length < 2 || seen.has(key)) continue;
    seen.add(key);
    out.push({ words });
    if (out.length >= MAX_CONCEPTS) break;
  }
  return out;
}

function conceptQuery(c: Concept): string {
  const parts: string[] = [];
  for (const w of c.words) {
    try {
      const q = parseSearchQuery(w).tsquery;
      if (q) parts.push(q);
    } catch {
      /* a word the parser refuses is not searched */
    }
  }
  return parts.length > 1 ? `(${parts.join(" | ")})` : (parts[0] ?? "");
}

/** «Any two of the words» — one word alone when the question has only one. */
export function anyTwoQuery(list: readonly Concept[]): string {
  const q = list.map(conceptQuery).filter(Boolean);
  if (q.length < 2) return q[0] ?? "";
  const pairs: string[] = [];
  for (let i = 0; i < q.length; i++) for (let j = i + 1; j < q.length; j++) pairs.push(`(${q[i]} & ${q[j]})`);
  return pairs.join(" | ");
}

/** «Any of the words» — for a search inside one law, ordered afterwards by coverage. */
export function anyQuery(list: readonly Concept[]): string {
  return list.map(conceptQuery).filter(Boolean).join(" | ");
}

/** How many ideas a text holds, and how many neighbouring pairs it holds close together. */
export function coverage(text: string, list: readonly Concept[]): { words: number; near: number } {
  const t = foldWord(text);
  const at = list.map((c) => {
    for (const w of c.words) {
      const i = t.indexOf(stem(w));
      if (i >= 0) return i;
    }
    return -1;
  });
  let near = 0;
  for (let i = 1; i < at.length; i++) if (at[i] >= 0 && at[i - 1] >= 0 && Math.abs(at[i] - at[i - 1]) <= 30) near++;
  return { words: at.filter((i) => i >= 0).length, near };
}

/** The fewest ideas a text of the law the question is about must hold: half of them, at least two. */
export function enough(list: readonly Concept[]): number {
  return list.length <= 2 ? list.length : Math.max(2, Math.ceil(list.length * 0.5));
}

/**
 * The same for a text of any other law, or a principle: all of a short
 * question, most of a long one — two common words («طريقة عمل») are no answer
 * to a question about cooking.
 */
export function enoughElsewhere(list: readonly Concept[]): number {
  return list.length <= 3 ? list.length : Math.ceil(list.length * 0.6);
}

/** Subject words → the statute they are governed by. Adds that law to the search; never restricts to it. */
const SUBJECTS: Array<[RegExp, string]> = [
  [/عامل|صاحب العمل|صاحب الشغل|الاجر|اجازه|نهايه الخدمه|فتره التجربه|عقد العمل|ساعات العمل|الشغل/, "labor-law"],
  [/حضانه|طلاق|خلع|نفقه|زواج|الخاطب|اجوز|ميراث/, "personal-status-law"],
  [/شيك|كمبياله|سند لامر|السند لامر/, "commercial-papers-law"],
  [/افلاس|تصفيه المدين|اعاده التنظيم المالي/, "bankruptcy-law"],
  [/المدعي العام|المتهم|التوقيف|النيابه|الحكم الجزائي/, "criminal-procedure-law"],
  [/استئناف|الاعتراض|سبق الفصل|صك الحكم|صحيفه الدعوي|التبليغ/, "sharia-pleading-law-qadha-edition"],
  [/عبء الاثبات|البينه|الشهود|اليمين|يثبت/, "evidence-law-qadha-edition"],
  [/عقد|العقد|المتعاقدين|الفعل الضار|التعويض|اضرني|بيع|البيع|ايجار|الاجره|المقاوله/, "civil-transactions-law"],
  [/محضر تنفيذ|السند التنفيذي|الحجز التنفيذي|قاضي التنفيذ/, "execution-law-qadha-edition"],
  [/جريمه|العقوبه شخصيه|المتعاقب|يتعاقب|عقاب/, "basic-law-of-governance"],
];

export const SUBJECT_LAWS_MAX = 3;

export function subjectLaws(text: string): string[] {
  const t = foldWord(String(text ?? ""));
  return SUBJECTS.filter(([re]) => re.test(t)).map(([, slug]) => slug).slice(0, SUBJECT_LAWS_MAX);
}

/** Words that make a question a legal one. Without any, the any-two-words search is not run: it answers anything. */
const LEGAL = /نظام|قانون|لايحه|ماده|مبدا|مبادي|احكام|حكم|محكمه|قضا|قاضي|دعوي|مذكره|عقد|عقوبه|جريمه|جزا|تعويض|حق|فسخ|طلاق|حضانه|نفقه|زواج|ميراث|ايجار|اجر|عامل|عمل العامل|صاحب العمل|الشغل|اجازه|خدمه|شيك|دين|افلاس|شركه|شريك|مرسوم|تعميم|قرار|وزاره|هييه|ديوان|استيناف|اعتراض|تنفيذ|تزوير|بينه|شهود|اثبات|مخالفه|غرامه|سجن|ترخيص|ضريبه|تامين|ملكيه|عقار|خصم|سبه|قذف|متهم|مدعي|محام|يتعاقب|اضرني|يجوز|ينفع|المستهلك/;

export function looksLegal(question: string): boolean {
  return LEGAL.test(foldWord(String(question ?? "")).replace(/ئ/g, "ي"));
}

/** A statute, not a model form, a guide or a decision about one — what a legal question wants first. */
export function isStatuteTitle(title: string): boolean {
  return /^(?:ال)?نظام|^اللائحة التنفيذية|^النظام/.test(String(title ?? "").trim());
}

/** A whole document kept as one «article». */
export function isWholeDocument(numberText: unknown): boolean {
  return typeof numberText === "string" && numberText.includes("نص الوثيقة الكامل");
}

/** A principle asked by its number: «مبدأ رقم 48». */
export function principleNumberAsked(question: string): string | null {
  const m = /(?:ال)?مبد[أا]\s*(?:رقم\s*)?\(?\s*([0-9٠-٩]{1,12})/.exec(String(question ?? ""));
  return m ? m[1].replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)) : null;
}

export interface DecreeAsk {
  /** «م/51», «115921»: the instrument's number when one is written. */
  ref: string | null;
  /** «المرسوم الصادر به نظام العمل»: the instrument that issued the law named. */
  issuing: boolean;
}

/** Null unless the question asks for an instrument (مرسوم، أمر، قرار، تعميم). */
export function decreeAsked(question: string): DecreeAsk | null {
  const q = String(question ?? "").replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  if (!/مرسوم|المرسوم|تعميم|التعميم|أمر ملكي|أمر سامي|الأمر الملكي|قرار/.test(q)) return null;
  const ref = /م\s*\/\s*\d{1,4}/.exec(q)?.[0].replace(/\s+/g, "") ?? /رقم\s*\(?\s*([0-9أ-ي]{0,3}\/?\d{1,7})/.exec(q)?.[1] ?? null;
  const issuing = /الصادر|صدر|أصدر|اصدر/.test(q);
  return ref || issuing ? { ref, issuing } : null;
}

/** Page markup that means nothing to a reader or a model: comments, tags, rules of «***». */
export function cleanSourceText(text: string): string {
  return String(text ?? "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?(?:details|summary|div|span|p|b|i|u|strong|em|sup|sub|center|font|table|tbody|thead|tr|td|th|ul|ol|li|a)\b[^>]*>/gi, " ")
    .replace(/^\s*(?:\*\s*){3,}$/gm, "")
    .replace(/\*{3}/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
