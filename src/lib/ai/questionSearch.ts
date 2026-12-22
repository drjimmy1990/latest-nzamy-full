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

// Prefer the vocabulary of the statute over conversational framing. Keep the
// original words for strict search and for the rest of the bounded concept list.
export function subjectTerms(text: string): string {
  const t = foldWord(text).replace(/[^\p{L}\s]/gu, " ").replace(/\s+/g, " ");
  if (/\b(?:employee|labou?r law|employment)\b/i.test(t)) {
    const terms = ["العامل العمل"];
    if (/\b(?:dismiss\w*|terminat\w*|leave work|quit|resign\w*)\b/i.test(t)) terms.push("ترك");
    if (/\bnotice\b/i.test(t)) terms.push("إشعار");
    if (/\bhours?\b/i.test(t)) terms.push("ساعات تشغيل");
    if (/\b(?:salary|wages?)\b/i.test(t)) terms.push("الأجر");
    return terms.join(" ");
  }
  if (/فتره التجربه|مده التجربه/.test(t)) return "التجربة مدة العامل عقد";
  if (/زواج|اجوز|اتجوز/.test(t) && /قاصر|سن الزواج|توثيق|بنتي|ابني|دون سن/.test(t)) return "توثيق عقد الزواج تأذن المحكمة";
  if (/نهايه الخدمه/.test(t)) return "مكافأة مدة خدمة أجر";
  if (/اوفر تايم|ساعات (?:العمل )?الاضافيه/.test(t)) return "أجر إضافي ساعات العمل";
  if (/ساع(?:ه|ات)/.test(t) && /اشتغل|دوام|ساعات العمل|ساعات الشغل/.test(t) && !/اضافي|رمضان|اسبوع|ليلي/.test(t)) {
    return /اليوم|يوميا|اليومي/.test(t) ? "ساعات تشغيل العامل اليومي" : "ساعات العمل تشغيل فعليا المعيار";
  }
  if (/عبء الاثبات|(?:يثبت|اثبات).*المدعي|البينه علي/.test(t)) return "البينة المدعي اليمين إثبات ادعى";
  if (/الفعل الضار|المسؤوليه التقصيريه/.test(t)) return "خطأ سبب ضرر للغير تعويض";
  if (/نقض العقد|القوه الملزمه للعقد/.test(t) || (/الغي|الغاء|فسخ/.test(t) && /عقد/.test(t) && /لوحد|منفرد/.test(t))) return "العقد نقضه تعديله الاتفاق";
  if (/اشعار.*انهاء.*(?:العقد|عمل)|انهاء.*عقد العمل.*اشعار/.test(t)) return "إنهاء العقد إشعار الطرف";
  if (/بيانات(?:ي|ه|ها)? الشخصيه/.test(t)) return "البيانات الشخصية معالجة";
  if (/ديوان المظالم/.test(t) && /اعتراض|ميعاد|مده|قرار/.test(t)) return "الاعتراض مدة الحكم القرار";
  if (/التزوير|تزوير المحرر/.test(t)) return "تزوير محرر عقوبة";
  if (/تستر تجاري|التستر التجاري/.test(t)) return "التستر ممارسة نشاط";
  if (/محكمه|اختصاص/.test(t) && /شريك|شركاء|الشركات/.test(t)) return "تختص المحكمة المنازعات الشركات";
  if (/محاضر|وثائق/.test(t) && /سريه|الاسرار/.test(t)) return "وثائق سرية إفشاء نشر";
  return "";
}

/** Words whose «و» is their own first letter: «وكالة», «وثائق», «ورثة». */
const OWN_WAW = /^(?:وكال|وكيل|وكلا|وقف|وقائع|واقع|وصي|وصاي|ولاي|وليه|وديع|ودائع|وثيق|وثائق|وظيف|وظائف|وفا|ورث|وزار|وزير|وزرا|واجب|وحد|وساط|وسيط|وسائل|وسيل|وضع|وصف|وجود|ورق|والد|وارد|وافد|واضع|وطن)/;

export function concepts(text: string): Concept[] {
  const out: Concept[] = [];
  const seen = new Set<string>();
  const input = String(text ?? "");
  for (const raw of `${subjectTerms(input)} ${input}`.replace(/[^\p{L}\p{M}\s]/gu, " ").split(/\s+/)) {
    const f = foldWord(raw);
    if (f.length < 3 || STOP.has(f) || STOP.has(f.replace(/^[وف]/, "")) || STOP.has(f.replace(/^(?:وال|ال)/, ""))) continue;
    const keyWord = Object.hasOwn(SYNONYMS, f) ? f : f.replace(/^(?:وال|ال|و|لل|ب)/, "");
    const alts = Object.hasOwn(SYNONYMS, keyWord) ? SYNONYMS[keyWord] : undefined;
    const plain = stripTashkeel(raw).replace(/^لل/, "ال").replace(/^و(?=ال)/, "");
    // «لساعات», «لفترة», «ومناقشة»: the joined «ل» or «و» — searched with and without it.
    const joined = plain.length >= 5 && (plain.startsWith("ل") || (plain.startsWith("و") && !OWN_WAW.test(foldWord(plain))));
    const words = alts ?? (joined ? [plain.slice(1), plain] : [plain]);
    const key = stem(words[0]);
    if (key.length < 2 || seen.has(key)) continue;
    seen.add(key);
    out.push({ words });
    if (out.length >= MAX_CONCEPTS) break;
  }
  return out;
}

/** Words that are in most questions and say nothing of this one's subject. */
const GENERAL = new Set("محكمه محاكم قضاء قضائيه قضايا قضيه لائحته لوائح تنفيذيه نظاميه فجاه بدون دون غير عند امام".split(" ").map(stem));

/**
 * What a question is about, as single searches (the retrieval lab, owner v11): `concepts`, without the
 * names of the laws it mentions — those pin the law on their own — and without general words. A question
 * that is nothing else keeps its words.
 */
export function subjectWords(question: string, lawNames: readonly string[], max: number): string[] {
  const named = new Set(lawNames.join(" ").split(/\s+/).filter(Boolean).map(stem));
  const own = String(question ?? "").split(/[^\p{L}\p{M}]+/u).filter((w) => w && !named.has(stem(w)) && !GENERAL.has(stem(w)));
  const list = concepts(own.join(" "));
  return (list.length > 0 ? list : concepts(question)).map((c) => c.words[0]).slice(0, max);
}

/**
 * Words two texts may share and still be about different things: what a law's text is called, and what
 * any contract's story says (a sale, a lease, a company, a sum).
 */
const NO_SUBJECT = new Set(
  `نظام انظمه لائحه لوائح لائحته لوائحه تنفيذيه قواعد دليل ادله ارشادي ارشاديه استفسارات مواضيع قرار وزاري وزاريه تعليمات سياسه نموذج جزء اول ثاني مشروع مشروعات عامه عام خاصه خاص مجموعه مدونه ضوابط
   عقد عقود تعاقد اتفاق بيع مبيع مبيعات شراء مشتريات تاجير ايجار اجره توريد صيانه خدمه خدمات مقاول مقاولون مقاولات اعمال عمل قرض تعويض
   شركه شركات مؤسسه مؤسسات تجاري تجاريه مدني مدنيه مال اموال ماليه مبلغ ثمن طلب حق حقوق مده موعد شخص اشخاص`
    .split(/\s+/)
    .map(stem),
);
const subjectStems = (text: string): string[] =>
  String(text ?? "").split(/[^\p{L}\p{M}]+/u).filter((w) => w && !STOP.has(foldWord(w))).map(stem).filter((s) => s.length >= 3 && !NO_SUBJECT.has(s));

/** Whether a law's title names something the question itself speaks of: «… على الخارطة», «النقل البري», «المشتريات الحكومية». Pure. */
export function titleIsAsked(question: string, title: string): boolean {
  const asked = subjectStems(question);
  return subjectStems(title).some((t) => asked.some((q) => q === t || (Math.min(q.length, t.length) >= 4 && (q.startsWith(t) || t.startsWith(q)))));
}

/** A request for case law can include a whole narrative. Search the legal
 * description, not the opening words of the quoted conversation. */
export function principleConcepts(sentence: string): Concept[] {
  const t = foldWord(sentence);
  if (/مبادئ|احكام|قضائي/.test(t) && /سبه|شتيمه|السباب|الشتم/.test(t)) {
    return [{ words: ["السب", "الشتم", "شتيمة", "القذف"] }];
  }
  return concepts(sentence);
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
/** Match a whole expression, including common Arabic clitics on the first word.
 * Use explicit separators because JavaScript word boundaries are ASCII-based. */
export function arabicPhrase(pattern: RegExp, prefixes = true): RegExp {
  const prefix = prefixes ? "و?(?:ب?ال|لل|ب|ل)?" : "";
  return new RegExp("(?:^|[^\\p{L}\\p{N}])" + prefix + "(?:" + pattern.source + ")(?=$|[^\\p{L}\\p{N}])", "iu");
}

/** The general law of private contracts and debts. */
export const CIVIL_LAW = "civil-transactions-law";

const SUBJECTS: Array<[RegExp, string]> = [
  [/ديوان المظالم|قضاء (?:ال)?اداري/, "grievance-board-litigation-law"],
  [/تزوير/, "forgery-crimes-penal-law"],
  [/تستر (?:ال)?تجاري/, "anti-concealment-law"],
  [/بيانات(?:ي|ه|ها)? الشخصيه/, "personal-data-protection-law"],
  [/(?:محكمه|اختصاص)(?: \p{L}+){0,12}? و?(?:ب?ال|لل|ب|ل)?(?:شريك|شركاء|شركات)|محاكم (?:ال)?تجاريه/u, "commercial-courts-law"],
  [/(?:محاضر|وثائق)(?: \p{L}+){0,12}? (?:ال)?سريه|افشاء الاسرار/u, "classified-documents-disclosure-penalties-law"],
  [/employee|labou?r law|employment|اشتغل(?: \p{L}+){0,12}? (?:ال)?ساع(?:ه|ات)|ساعات (?:الشغل|الدوام)|اوفر تايم|اشعار(?: \p{L}+){0,12}? ب?انهاء(?: \p{L}+){0,12}? العقد/u, "labor-law"],
  [/عامل(?:ه|ين|ون)?|عمال|صاحب العمل|صاحب الشغل|اجر(?:ي|ها)?|اجور|اجازه|اجازات|اجازتي|نهايه الخدمه|فتره التجربه|عقد العمل|ساعات العمل|شغل/, "labor-law"],
  [/حضانه|طلاق|خلع|نفقه|زواج|خاطب|اتجوز|اتزوج|ميراث/, "personal-status-law"],
  [/شيك(?:ات)?|كمبياله|سند لامر/, "commercial-papers-law"],
  [/افلاس|تصفيه المدين|اعاده التنظيم المالي/, "bankruptcy-law"],
  [/مدعي العام|متهم|توقيف|نيابه|حكم الجزائي/, "criminal-procedure-law"],
  [/استئناف|اعتراض|سبق الفصل|صك الحكم|صحيفه الدعوي|تبليغ/, "sharia-pleading-law-qadha-edition"],
  [/عبء الاثبات|بينه|شهود|يمين|يثبت/, "evidence-law-qadha-edition"],
  [/عقد|عقود|متعاقدين|تعاقد(?:ت|نا|وا)|تعاقد(?: \p{L}+){0,6}? مع|توريد|فعل الضار|تعويض|اضرني|بيع|ايجار|اجره|مقاوله|(?:ا|ي)?قرض(?:ت|ه|ته|ني)?|اقترض|مقترض|مقرض|معاملات (?:ال)?مدنيه/u, CIVIL_LAW],
  [/محضر تنفيذ|سند التنفيذي|حجز التنفيذي|قاضي التنفيذ/, "execution-law-qadha-edition"],
  [/نظام الاساسي للحكم|عقوبه شخصيه|لا جريمه (?:ولا عقوبه )?الا بنص|شرعيه الجرائم والعقوبات/, "basic-law-of-governance"],
];

const SUBJECT_PATTERNS = SUBJECTS.map(([pattern, slug]) => [arabicPhrase(pattern), slug] as const);

export const SUBJECT_LAWS_MAX = 3;

export function subjectLaws(text: string): string[] {
  const t = foldWord(String(text ?? "")).replace(/[^\p{L}\s]/gu, " ").replace(/\s+/g, " ");
  return [...new Set(SUBJECT_PATTERNS.filter(([re]) => re.test(t)).map(([, slug]) => slug))].slice(0, SUBJECT_LAWS_MAX);
}

/** Contracts that a law of their own governs first. */
const NOT_PRIVATE = new Set(["labor-law", "personal-status-law"]);

/**
 * The civil law's other named contracts and the parties to a debt, from its own chapters (release 38): the
 * suretyship, the gift, the mudaraba, the loan for use, the deposit, the agency; and harm done outside any
 * contract. Beside SUBJECTS, not in it: they say the dispute is a private one, and do not pin a law for
 * any other search. A story told with none of these words is searched as before.
 */
const PRIVATE_DEALINGS = arabicPhrase(
  /كفاله|كفيل|كفل(?:ه|ت|ني)?|مكفول|هبه|وهب(?:ت|ه|ني)?|مضاربه|نسبه من (?:ال)?(?:ربح|ارباح)|اعار(?:ه|ت|ني)?|استعار(?:ه|ت)?|عاريه|اودع(?:ت|ه)?|ايداع|وديعه|مودع|وكاله|توكيل|مقايضه|مدين(?:ه|ين)?|دائن(?:ه|ين)?|مديونيه|مقاول|مستاجر(?:ه|ين)?|استاجر(?:ت|ه)?|موجر|اثراء بلا سبب|غير المستحق|بالخطا|عربون|اتعاب(?:ه|ها|ي)?|ضرر|اضرار|تضرر(?:ت)?|اتلف(?:ت|ه|ها)?|جار(?:ه|ته| موكلي| موكلتي)|جيران|جوار/u,
);

/** What has a law of its own although it, too, tells of a debtor, a guarantor or a harm: PRIVATE_DEALINGS says nothing there. */
const OTHER_BUSINESS = arabicPhrase(
  /سند(?:ات|ا)? (?:ال)?تنفيذي(?:ه|ا)?|(?:قاضي|محكمه|محاكم|طلب|اجراءات) (?:ال)?تنفيذ|سند(?:ات|ا)? لامر|شيك(?:ات|ا)?|كمبياله|كمبيالات|افلاس|(?:قرار|قرارات) (?:ال)?اداري(?:ه|ا)?|جهه (?:ال)?اداريه|اصابه (?:ال)?عمل|اصابات (?:ال)?عمل/u,
);

/**
 * A dispute over a private contract or debt: the civil law governs it, whatever else the story mentions
 * (a cheque, an appeal). Not an employment or a family one.
 */
export function isPrivateContract(text: string): boolean {
  const t = foldWord(String(text ?? "")).replace(/[^\p{L}\s]/gu, " ").replace(/\s+/g, " ");
  const slugs = SUBJECT_PATTERNS.filter(([re]) => re.test(t)).map(([, slug]) => slug);
  return (slugs.includes(CIVIL_LAW) || (PRIVATE_DEALINGS.test(t) && !OTHER_BUSINESS.test(t))) && !slugs.some((s) => NOT_PRIVATE.has(s));
}

/** Longer than this, a question is a story: its first words are who and when, not what the law calls it. */
const STORY_WORDS = 25;

/**
 * The ideas to look for in a law's own articles: a question's words, or, of a story («تعاقدت شركة … مع
 * مؤسسة …»), the legal terms the search writer drew from it.
 */
export function issueConcepts(text: string, queries: readonly string[]): Concept[] {
  const words = String(text ?? "").split(/\s+/).filter(Boolean).length;
  const drawn = words > STORY_WORDS ? concepts(`${subjectTerms(text)} ${queries.join(" ")}`) : [];
  return drawn.length >= 2 ? drawn : concepts(text);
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
