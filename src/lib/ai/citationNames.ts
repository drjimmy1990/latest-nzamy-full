/**
 * citationNames.ts — reading which law a legal text means (release 29, track C: good documents were
 * refused because one name or one number was misread).
 *
 *   lawKey            the part of a title that tells one law from another. «نظام العمل السعودي»,
 *                     «… في المملكة العربية السعودية», «… الصادر بالمرسوم …» and «… ولائحته
 *                     التنفيذية» are «نظام العمل»; «نظام العمل التطوعي» is another law and stays one.
 *   lawNameLength     where a law's name ends in running text («نظام العمل | يستحق العامل …»).
 *   backReference     «النظام ذاته», «اللائحة»: words that point at a law already named, and name none.
 *   withoutOwnClauses a line without the numbers that are the document's own («المادة 12: القانون
 *                     الواجب التطبيق», «المادة الثامنة من هذا العقد»), so none borrows the next law.
 *
 * Every doubt is settled towards «not found»: a longer name is never shortened into the law it starts
 * with unless the next word cannot belong to a name.
 *
 * Pure: `node --test` runs it.
 */
import { findArticleMentions, toAsciiDigits } from "../library/articleMentions.ts";

const fold = (s: string) => s.replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");

// ── the same law under another name ──────────────────────────────────────────

const SUFFIXES = [
  // «نظام المرافعات أمام ديوان المظالم ولائحته التنفيذية والقرارات والتعاميم المرتبطة بهما».
  / والقرارات والتعاميم المرتبطه ب(?:ه|ها|هما)$/u,
  / (?:في |ب|لل)(?:ال)?(?:مملكه(?: العربيه(?: السعوديه)?)?|سعوديه)$/u,
  /(?: العربيه?)? السعودي(?:ه)?$/u,
  / و(?:ال)?(?:لائح(?:ته|تها|ه)|لوائح(?:ه|ها)?)(?: التنفيذيه)?$/u,
  / وتعديلات(?:ه|ها)$/u,
  / (?:و?الصادره?|بالمرسوم|بموجب المرسوم|ذو الرقم|رقم)(?: .*)?$/u,
];

/** `core` is citationCheck's coreTitle (folded letters, no digits). At least «نظام» and one word stay. */
export function lawKey(core: string): string {
  // «اللوائح التنفيذية لنظام …» and «اللائحة التنفيذية لنظام …» are one bylaw.
  let key = core.replace(/^قانون (?=\S)/u, "نظام ").replace(/^(?:ال)?لوائح (?=التنفيذيه ل)/u, "اللائحه ");
  for (let changed = true; changed; ) {
    changed = false;
    for (const suffix of SUFFIXES) {
      const cut = key.replace(suffix, "");
      if (cut !== key && cut.includes(" ")) {
        key = cut;
        changed = true;
      }
    }
  }
  return key;
}

// ── where a name ends in running text ────────────────────────────────────────

/** Prepositions a law's name goes on through: «… أمام ديوان المظالم», «… من الإيذاء». */
const NAME_PREPOSITIONS = new Set(["امام", "لدي", "ضد", "في", "علي", "من", "عن"]);
/** The ones the question parser stops a name at, whatever follows (questionRefs NAME_STOP). */
const PARSER_STOPS = new Set(["في", "علي", "من", "عن"]);
/** After such a preposition: plain prose, not the rest of a name. */
const PROSE_AFTER_PREPOSITION = new Set(["حال", "حاله", "هذا", "هذه", "ذلك", "ان", "انه", "انها", "حق", "شان", "حين", "حيث", "ما", "كل", "اي", "اساس", "ضوء", "قبل", "خلال", "كون", "عدم", "وجوب", "ضروره", "جواز", "غير", "النحو", "الوجه", "فقرته", "فقرتها"]);
/** Definite, yet never part of a law's name: words about the reference, and the parties of a sentence. */
const DEFINITE_PROSE = new Set([
  "المذكور", "المذكوره", "المشار", "الوارد", "الوارده", "المستشهد", "المتعلق", "المرسل", "المرفق", "المنصوص", "السابق", "السابقه", "الملغي", "الملغاه", "المعدل", "المعدله",
  "النافذ", "النافذه", "الساري", "الساريه", "الحالي", "الحاليه", "المعمول", "الصادر", "الصادره", "الجديد", "القديم", "الاتي", "الاتيه", "التالي", "التاليه",
  "الذي", "التي", "اللذين", "اللذان", "اللتين", "اللتان", "الي", "الا", "الان",
  "العامل", "الموظف", "المنشاه", "الشركه", "المستاجر", "المؤجر", "المدعي", "المدين", "الدائن", "البائع", "المشتري", "الطرف", "الطرفين", "الطرفان",
  "القاضي", "المحكمه", "المتعاقد", "المتعاقدين", "المالك", "المقاول", "الزوج", "الزوجه", "الشريك", "الشركاء", "الحق", "الجهه",
]);
/**
 * After a whole name these open the rest of the sentence («لائحة انتهاء الخدمة | الحكم ذاته»), though a name may end with one
 * («نظام حماية المستهلك»). Checked on 22 Dec 2026 against every title of the library: none goes on with them after a definite word.
 */
const SENTENCE_NOUNS = new Set((
  "الحكم الحكمان القرار القراران الفقره الفقرتان الفقرات البند البنود السالف السالفه الموما المتضمن المقرر القاضيه الموافق المقصود المانع السابقين المتقدم المتقدمه المبين المبينه المدونه المستند المستنده " +
  "الناص الناصه الصريح الصريحه الواضح القاطع القاطعه الموجب الكافي الكافيه السند الوجه الاوجه الوجوه الاجراء الاجراءات المده المدد المهله المهل الميعاد الجزاء العقوبه العقوبات الشرط الشروط الشرطان الالتزام " +
  "الالتزامات الانذار الاخطار الاشعار الاعذار الدعوي الدفع الدفوع الاصل القاعده المبدا الضرر الخطا السبب الاسباب الاثر الفسخ البطلان العبء المسؤوليه الوفاء التسليم المبيع الثمن العيب العيوب العذر الغياب الانقطاع " +
  "التظلم الاعتراض الاستئناف الطعن الطلب الطلبات المدعيه المستانف المستانفه المطعون المتهم المتهمه الخصم الخصوم الاداره الدائره الوزاره اللجنه النص النصوص المضمون الامر الاعفاء الاستحقاق الاجر الراتب المكافاه " +
  "الاجازه التعويض الحاله الحالات المقدار النسبه الواجبات الصفه المصلحه الاختصاص الولايه البينه البينات الاقرار اليمين الشهاده الكتابه المحررات الخبره الخبير الوكيل الموكل الكفيل المورد العميل المستهلك التاجر " +
  "المستفيد المتضرر المسؤول المخالف المخالفه المخالفات الغرامه السجن الحبس"
).split(" "));
/** Short words that look like they carry a particle (ل / ب / ف / ك) and do not continue a name. */
const PARTICLE_PROSE = new Set([
  "لا", "لم", "لن", "لان", "لانه", "لانها", "لكن", "لذا", "لذلك", "لعدم", "ليس", "ليست", "كما", "كل", "كان", "كانت", "كذلك", "فان", "فلا", "فيكون", "فيما", "فقد", "فهو", "فهي",
  "بان", "بما", "بحيث", "بموجب", "بسبب", "بناء", "بعد", "بل", "بدلا", "باعتبار", "باعتباره", "باعتبارها", "بحق", "بند",
  "بقوله", "بقولها", "بقولهما", "بنصه", "بنصها", "بنصهما", "بمضمونه", "بمضمونها", "بمقتضاه", "بمقتضاها", "بوصفه", "بوصفها", "بصفته", "بصفتها",
  "بانه", "بانها", "بانهما", "بشانه", "بشانها", "بخصوص", "بوجوب", "بجواز", "لكون", "لكونه", "لكونها", "لما", "لمخالفته", "لمخالفتها", "لثبوت", "لانتفاء", "لتحقق", "لقيام", "لذات", "ذاته", "ذاتها", "نفسه",
]);
/** «و» + one of these, or + a present-tense verb in «ي», opens a new statement. */
const AND_PROSE = /^و(?:ي\p{L}{2,}|[لب](?:ه|ها|هم|هما)|من(?:ه|ها)|عن(?:ه|ها)|علي(?:ها|هم)|لكل|هذ[اه]|اذا|كانت?|مع|ردت?|نص(?:ه|ها)|في(?:ه|ها)|الي|ذلك|عليه|بناء|بالتالي|فقا?|وفقا?|حيث|ان|انه|هو|هي|قد|كذلك|كل|لا|لم|لكن|بموجب|ت(?:سري|لتزم|نص|كون|جيز|منع|قضي|وجب|عد|عتبر|ستحق|حدد|طبق|نطبق|شترط|لزم|خول|منح|جوز)|ال(?:ذي|تي|لذين|لتين)|بما|بسبب|بهذا|بذلك|لذلك|لعدم|لان(?:ه|ها)?|لما|لو|لئن|ليس|انما|اما|ذكر|جاء|ورد|ثبت|خلص|حددت?|قررت?|اوجبت?|اكدت?|اشترطت?|مفاد(?:ه|ها)?|مودي|مقتضي|مناط|المحدده?|المتضمنه?)$/u;
/** «و» + what a claim stands on beside the law («نظام المعاملات المدنية | والمستندات المؤيدة», «… | والعقد المبرم»). Checked
 *  on 22 Dec 2026 against every title of the library: only two hold such a word, and AND_THING_NAMES keeps them whole. */
const AND_THINGS = new Set(["المستندات", "المرفقات", "الوقائع", "القرائن", "العقد", "الاتفاق", "البنود", "المحضر", "الفاتورة", "الفواتير", "التعويض", "السوابق", "المطالبة", "المراسلات", "المحررات", "الإقرار"].map((w) => fold(`و${w}`)));
const AND_THING_NAMES = new Set(["المستندات ذات", "العقد النموذجي"].map((w) => fold(`و${w}`)));
const andThing = (word: string, next = "") => AND_THINGS.has(word) && !AND_THING_NAMES.has(`${word} ${next}`);
/** A proper name may follow these without «ال»: «مدينة الملك عبدالله». */
const BEFORE_PROPER_NAME = new Set(["الملك", "الامير", "الاميره", "الشيخ", "الامام"]);
const DEFINITE = /^(?:[وفبك]?ال|و?لل)\p{L}/u;

/** «… وتمويله», «… وفرزها»: the name may end here too. Read before folding, where «ه» is still not «ة». */
const OWNED_END = /^و\p{L}{3,}(?:ه|ها|هم|هما)$/u;

/** How many of `words` (a law's name and the words after it) are the name; «نظام» and one word at least. */
export function lawNameLength(words: readonly string[]): number {
  for (let i = 2; i < words.length; i++) {
    const before = fold(words[i - 1]);
    const word = fold(words[i]);
    // Until its last word is definite the name is not complete («نظام مكافحة غسل …»).
    const definite = DEFINITE.test(before) && !DEFINITE_PROSE.has(before);
    if (!definite && !OWNED_END.test(words[i - 1])) continue;
    // «المادة 419 من نظام المعاملات المدنية | المتعلقة بالتزام المؤجر»: the article's word. No «نظام» of the library has it in its title (26 Dec 2026).
    if (word === "المتعلقه" && /^(?:ال)?نظام$/u.test(words[0])) return i;
    if (DEFINITE_PROSE.has(word) || SENTENCE_NOUNS.has(word) || PARTICLE_PROSE.has(word) || AND_PROSE.test(word) || andThing(word, fold(words[i + 1] ?? ""))) return i;
    // «… في الخدمة المدنية على ذلك», «… من هذا»: the sentence goes on, not the name.
    if (PARSER_STOPS.has(word) && PROSE_AFTER_PREPOSITION.has(fold(words[i + 1] ?? ""))) return i;
    if (!definite || DEFINITE.test(word) || NAME_PREPOSITIONS.has(word) || BEFORE_PROPER_NAME.has(before)) continue;
    // «ولوائح», «لدول مجلس التعاون», «بالتقسيط»: may well go on with the name.
    if (/^[ولبفك]/u.test(word)) continue;
    // An indefinite word after a definite one cannot continue it: «نظام العمل يستحق / صاحب / رقم».
    return i;
  }
  return words.length;
}

/** May this word after a whole title be more of a name («… ذوي الإعاقة | الذهنية»)? */
export const mayGoOn = (word: string): boolean => DEFINITE.test(fold(word)) && !DEFINITE_PROSE.has(fold(word)) && !SENTENCE_NOUNS.has(fold(word)) && !AND_PROSE.test(fold(word)) && !AND_THINGS.has(fold(word));

const wordsOf = (text: string) => text.replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").split(/\s+/).filter(Boolean);

/** The parser's name with the prose after it cut off. */
export function shortLawName(name: string): string {
  const ws = name.split(" ");
  return ws.slice(0, lawNameLength(ws)).join(" ");
}

const QUOTED = /[:：«"“”]/u;

/** The words of a text, each with whether a colon, a quotation mark or a source marker («[S1]») stands before it. */
export function markedWords(text: string): Array<{ word: string; quoted: boolean }> {
  const marked = text.replace(/[\u064B-\u0652\u0670\u0640]/gu, "").replace(/\[S\d{1,3}\]/gu, " : ");
  let from = 0;
  return [...marked.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map((m) => {
    const quoted = QUOTED.test(marked.slice(from, m.index));
    from = m.index + m[0].length;
    return { word: m[0], quoted };
  });
}

/**
 * «نظام العمل [S1]: «العقود المحددة المدة …»»: what follows is what the law says, not more of its name.
 * The name up to there, once it can end there; undefined where no such mark stands inside it.
 */
export function nameBeforeQuote(name: string, words: ReturnType<typeof markedWords>): string | undefined {
  const own = name.split(" ");
  const rest = own.slice(1);
  for (let at = 0; at + rest.length <= words.length; at++) {
    if (!rest.every((w, k) => words[at + k].word === w)) continue;
    const cut = rest.findIndex((_, k) => {
      const last = own[k];
      return k > 0 && words[at + k].quoted && ((DEFINITE.test(fold(last)) && !DEFINITE_PROSE.has(fold(last))) || OWNED_END.test(last));
    });
    if (cut > 0) return own.slice(0, cut + 1).join(" ");
  }
  return undefined;
}

/** The name with the text that follows it, uncut: where a longer title stands whole, whatever the parser stopped at. */
export function nameInText(name: string, text: string): string | undefined {
  const [head, ...rest] = name.split(" ");
  const ws = wordsOf(text);
  const at = ws.findIndex((_, i) => rest.every((w, k) => ws[i + k] === w));
  return at < 0 ? undefined : [head, ...ws.slice(at, at + 25)].join(" ");
}

/**
 * The name as the text goes on past the parser's stop («نظام الحماية» → «نظام الحماية من الإيذاء») or
 * past its seven words; undefined when the parser had it all.
 */
export function longLawName(name: string, text: string): string | undefined {
  const own = name.split(" ");
  if (lawNameLength(own) < own.length) return undefined;
  const ws = wordsOf(text);
  const rest = own.slice(1);
  const at = ws.findIndex((_, i) => rest.every((w, k) => ws[i + k] === w));
  if (at < 0) return undefined;
  const tail = ws.slice(at + rest.length, at + rest.length + 10);
  const digit = tail.findIndex((w) => /^\d/.test(w) || /ماد[ةه]/.test(w));
  const more = digit < 0 ? tail : tail.slice(0, digit);
  if (more.length < 2 && own.length < 7) return undefined;
  if (more.length === 0) return undefined;
  if (PARSER_STOPS.has(fold(more[0])) ? PROSE_AFTER_PREPOSITION.has(fold(more[1] ?? "")) : own.length < 7) return undefined;
  const all = [...own, ...more];
  const long = all.slice(0, lawNameLength(all)).join(" ");
  return long === name ? undefined : long;
}

// ── words that point at a law already named ──────────────────────────────────

const POINTING_HEAD = /^(?:النظام|اللائحه)$/u;
const HEAD_ADJECTIVES = new Set(["التنفيذيه", "الداخليه", "التنظيميه"]);

/**
 * «النظام ذاته», «اللائحة المذكورة» («same»: the last one named) and a bare «النظام», «اللائحة التنفيذية»
 * with prose after it («any» law the text names); null for a name of its own («النظام الأساسي للحكم»,
 * «اللائحة التنفيذية لنظام العمل»).
 */
export function backReference(name: string): "same" | "any" | null {
  const ws = wordsOf(name).map(fold);
  if (!POINTING_HEAD.test(ws[0] ?? "")) return null;
  const at = ws.findIndex((w, i) => i > 0 && !HEAD_ADJECTIVES.has(w));
  if (at < 0) return "any";
  const next = ws[at];
  // «اللائحة | لحالة الانقطاع», «النظام | والحكم»: no title of the library has a joined word right after the bare word (23 Dec 2026).
  if (at === 1 && /^[ولفبك]/u.test(next)) return "any";
  // «اللائحة التنفيذية للنظام», but «اللائحة التنفيذية للنظام الموحد للجمارك» is a name.
  if (next === "للنظام" && !/^ال/u.test(ws[at + 1] ?? "")) return "any";
  if (/^(?:(?:ذات|نفس)(?:ه|ها)|المذكوره?|المشار)$/u.test(next)) return "same";
  if (DEFINITE_PROSE.has(next) || PARTICLE_PROSE.has(next) || AND_PROSE.test(next)) return "any";
  return DEFINITE.test(next) || next.startsWith("ل") ? null : "any";
}

/** After a law's whole name, one of these makes it another law's: a state, a nationality or branch («الكويتي»), «الموحد», «والعمال». */
export const ANOTHER_LAW = /^(?:[لب](?:دول|دوله|مملكه|سلطنه|اماره|امارات|جمهوريه|ولايه)|(?!(?:التي|الذي)$)ال\p{L}+ي|الموحد|وال\p{L}+)$/u;

/** The same after a bylaw's, a feminine word: «لائحة انتهاء الخدمة | العسكرية», «… | الموحدة». */
export const ANOTHER_BYLAW = /^ال(?:\p{L}+يه|موحده|عامه|خاصه|مشتركه|موقته|مؤقته|جديده|داخليه)$/u;

/** «للموارد», «والموارد» → «الموارد»; «لنظام» → «نظام». Folded words, as in a law's key. */
const bareWord = (w: string) => w.replace(/^[وفبك]?لل/u, "ال").replace(/^[وفبك](?=ال\p{L})/u, "").replace(/^ل(?=نظام$)/u, "");
const kindOf = (w: string) => w.replace(/^ال/u, "");

/**
 * Is `name` the law that `full` names, written shorter («لائحة الموارد البشرية» for «اللائحة التنفيذية للموارد البشرية
 * في الخدمة المدنية») or run on into its sentence («نظام المرافعات أمام ديوان المظالم | ومدة السكوت»)? Both are
 * sameLawKey's. Only for the same article number, and only when the library has no law by `name` itself: a short
 * form keeps the kind and at least the first two words that tell the law, and no word after it may belong to a name.
 */
export function namesSameLaw(name: string, full: string): boolean {
  const words = name.split(" ");
  const own = full.split(" ").map(bareWord);
  if (kindOf(words[0]) !== kindOf(own[0])) return false;
  const core = (ws: readonly string[]) => ws.slice(1).filter((w) => !HEAD_ADJECTIVES.has(w) && w !== "نظام");
  const fullCore = core(own);
  for (let n = words.length; n >= 2; n--) {
    const next = words[n];
    if (next !== undefined && (mayGoOn(next) || NAME_PREPOSITIONS.has(next) || ANOTHER_LAW.test(next))) continue;
    const part = core(words.slice(0, n).map(bareWord));
    if (part.length === 0 || !part.every((w, k) => w === fullCore[k])) continue;
    if (part.length === fullCore.length || part.length >= 2) return true;
  }
  return false;
}

/** The word the text points back at («اللائحة التنفيذية وإلى» → «اللائحة التنفيذية»). */
export function backReferenceHead(name: string): string {
  const ws = wordsOf(name);
  return ws.slice(0, 1 + (HEAD_ADJECTIVES.has(fold(ws[1] ?? "")) ? 1 : 0)).join(" ");
}

/** A listed «law» that is a judicial principle («ديوان المظالم — المبدأ رقم 36»): its number is no article's. */
export function namesPrinciple(law: string): boolean {
  const ws = wordsOf(law).map(fold);
  return !/^[وب]?(?:ال)?(?:نظام|لائحه|قانون)$/u.test(ws[0] ?? "") && ws.some((w) => /^و?(?:ال)?(?:مبدا|مبادئ)$/u.test(w));
}

// ── the document's own numbers ───────────────────────────────────────────────

const LAW_WORD = "(?:نظام|لائحه|قانون)";
/** «القانون الواجب التطبيق», «النظام المطبق», «القانون والاختصاص القضائي»: a clause's subject, no law's name. */
const UNNAMED_LAW = /(?:ال)?(?:قانون|نظام|قوانين|[أا]نظم[ةه])\s+(?:(?:ال)?(?:واجب[ةه]?(?:\s+(?:ال)?تطبيق)?|مطبق[ةه]?|مختص[ةه]?|حاكم[ةه]?|متبع[ةه]?|معمول\s+بها?)|و(?:ال)?(?:[إا]ختصاص|جه[ةه]|محكم[ةه]|قضاء|لغ[ةه]))(?:\s+هو)?(?!\p{L})/gu;
const STARTS_UNNAMED_LAW = new RegExp(`^[\\s)\\]»"'*:：–—-]*(?:${UNNAMED_LAW.source})`, "u");
/** «من هذا العقد», «من الاتفاقية», «من قرار مجلس الوزراء»: another document, never the next law named. */
const OTHER_DOCUMENT =
  /^[\s)\]»"'،]*(?:\([^)]{0,80}\)\s*)?(?:من|في)\s+(?:(?:هذا|هذه|نفس|ذات|مسوده|مشروع|نص|احكام)\s+)*(?:ال)?(?:عقد|اتفاقيه|اتفاق|ملحق|وثيقه|كراسه|مرسوم|قرار|مذكره|صك|عرض|امر|شروط)(?!\p{L})/u;
/** A listed «law» that is the client's document or a clause's subject: «هذا العقد», «الاتفاقية», «القانون الواجب التطبيق». */
export function namesNoLaw(law: string): boolean {
  const name = fold(law).trim();
  return /^(?:(?:هذا|هذه|نفس|ذات)\s+)?(?:(?:ال)?عقد(?!\p{L})|(?:الاتفاقيه|الاتفاق|الملحق|الوثيقه)(?:\s+(?:هذا|هذه|نفسها|نفسه|محل\s.*))?$|هذه\s+الاتفاقيه)/u.test(name) ||
    STARTS_UNNAMED_LAW.test(name);
}

/** What may stand between an article's number and «من نظام …»: a part of it, a bracket, or what is said of it. */
const PART =
  "(?:(?:[وب]|لل)?(?:ال)?(?:فقر|بند|مكرر|رقم)\\p{L}*|و?(?:الاولي|الثانيه|الثالثه|الرابعه|الخامسه|السادسه|السابعه|الثامنه|التاسعه|العاشره)|منها|وما\\s+(?:بعدها|يليها)|\\([^)]{0,80}\\)|ال(?:\\p{L}+ه|منصوص|مشار)(?:\\s+(?:عليها|اليها|بها))?|\\d+|\\p{L}(?!\\p{L}))";
const TIED_AFTER = new RegExp(
  `^((?:[\\s)\\](،,/-]*${PART})*[\\s)\\](،,]*)(?:(?:من|في|ب|ل)\\s*(?:(?:ذات|نص|احكام)\\s+|(?:ال)?(?:باب|فصل)\\s+(?:ال)?\\p{L}+\\s+من\\s+)*(?:ال|لل)?${LAW_WORD}\\s|(?:من|في)\\s+(?:المرافعات|الاثبات|المعاملات|الاحوال|التنفيذ|الافلاس|الشركات|المرور)(?!\\p{L}))`,
  "u",
);
/** «المادة 80 نظام العمل»: side by side, unless it opens a clause («المادة 8 نظام العمل والإجازات: …»). */
const BESIDE_AFTER = new RegExp(`^[\\s)\\]]*(?:ال)?${LAW_WORD}\\s(?!.{0,80}:)`, "u");
/** Words between a law and its article: «نظام العمل، وتحديداً المادة 80». */
const SINGLING_OUT = /[\s،,]+(?:(?:و?لا\s+سيما|و?خاصه|و?خصوصا|و?تحديدا|و?بالتحديد|و?بالاخص|و?منه|اي)|(و?في|بموجب))$/u;
/** Nothing but «و» or «أو» between two numbers: they share one law. */
const SAME_LIST = /^[\s)(،,]*(?:و|[أا]و|ثم)?[\s(]*$/u;

/** «نظام العمل، المادة 80», «نظام العمل (المادة 80)», «نظام العمل ينص في المادة 80»: the law stands right before the number. */
function tiedBefore(before: string): boolean {
  let text = fold(before.slice(Math.max(before.lastIndexOf("؛"), before.lastIndexOf(".")) + 1)).replace(/[\s(،,:–—-]+$/u, "");
  const connector = SINGLING_OUT.exec(text);
  if (connector) text = text.slice(0, connector.index);
  const ws = wordsOf(text).slice(-12);
  const head = ws.findLastIndex((w) => new RegExp(`^[وب]?(?:ال|لل|ل)?${LAW_WORD}$`, "u").test(w));
  if (head < 0 || head === ws.length - 1) return false;
  const name = ws.slice(head);
  // «نظام العمل ينص صراحة في المادة 80»: the verb's few words only before «في / بموجب».
  return name.length - lawNameLength(name) <= (connector?.[1] ? 3 : 0);
}

/**
 * `line` without the article numbers that are not a law's: those of another document, and a heading
 * about «the applicable law». In a `contract` a bare «المادة 12» is the contract's own clause, so only a
 * number tied to a named law stays.
 */
export function withoutOwnClauses(line: string, contract: boolean): string {
  const text = (contract ? line.replace(/^[\s#*]*م\s*[/.(]?\s*[\d٠-٩۰-۹]+\s*\)?\s*[:：–—-]/u, "") : line)
    .replace(/(^|[^\p{L}])((?:[وبف]|لل)?(?:ال)?)ماد[هة](?=[^\p{L}]|$)/gu, "$1$2مادة")
    .replace(/(مادة|المواد|المادتين|رقم)\s*[:：]\s*(?=[(\d٠-٩۰-۹])/gu, "$1 ")
    // «نظام العمل في مادته الثمانين».
    .replace(/((?:نظام|لائح[ةه])\s[^:؛]{2,60}?\s(?:في|بموجب)\s+)ماد(?:ته|تها)(?=\s*[(\d٠-٩]|\s+ال)/gu, "$1المادة");
  const mentions = findArticleMentions(text).filter((m, i, all) => i === 0 || m.start >= all[i - 1].end);
  const after = (end: number, next: number) => fold(toAsciiDigits(text.slice(end, Math.min(end + 200, next))));
  const foreign: boolean[] = [];
  const tied: boolean[] = [];
  mentions.forEach((m, i) => {
    const rest = after(m.end, mentions[i + 1]?.start ?? text.length);
    const before = text.slice(0, m.start);
    foreign[i] = OTHER_DOCUMENT.test(rest) || STARTS_UNNAMED_LAW.test(rest);
    tied[i] = TIED_AFTER.test(rest) || BESIDE_AFTER.test(rest) || tiedBefore(before);
  });
  const listed = (i: number) => i > 0 && i < mentions.length && SAME_LIST.test(text.slice(mentions[i - 1].end, mentions[i].start));
  // «المادة 5 والمادة 80 من نظام العمل», «نظام العمل، المادة 5 والمادة 80», «المادة 8 والمادة 9 من هذا العقد».
  for (let i = mentions.length - 1; i > 0; i--) {
    if (!listed(i)) continue;
    tied[i - 1] ||= tied[i] && !foreign[i];
    foreign[i - 1] ||= foreign[i];
  }
  for (let i = 1; i < mentions.length; i++) if (listed(i)) tied[i] ||= tied[i - 1] && !foreign[i - 1];
  let out = "";
  let from = 0;
  mentions.forEach((m, i) => {
    if (foreign[i] || (contract && !tied[i])) {
      out += text.slice(from, m.start) + " ";
      from = m.end;
      return;
    }
    // «المادة 80 المنصوص عليها في نظام العمل» → «المادة 80 من نظام العمل»: the parser reads the plain form.
    const filler = TIED_AFTER.exec(after(m.end, mentions[i + 1]?.start ?? text.length))?.[1];
    if (filler === undefined) return;
    out += text.slice(from, m.end) + " ";
    from = m.end + filler.length;
    if (/^في\s/u.test(text.slice(from))) {
      out += "من";
      from += 2;
    }
  });
  return (out + text.slice(from)).replace(UNNAMED_LAW, " ").replace(/[\s،,]+و?(?:لا\s+سيما|تحديد[اًا]+|بالتحديد|خاص[ةه]|خصوص[اًا]+)\s+(?=(?:ال)?ماد)/gu, "، ");
}
