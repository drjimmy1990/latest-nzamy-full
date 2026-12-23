/**
 * questionRefs.ts — what a library question names outright, read before any
 * search (owner's live test, 29 Oct):
 *   - «ما هي المادة الأولى من نظام العمل؟» was answered «ungrounded»: the
 *     searches found the first article of some other regulation, never the one
 *     asked about. An article named by number and law is now read directly.
 *   - «تعريف عقد البيع» found nothing useful: every search word must appear in
 *     the text (the tsquery ANDs them), and the definition (المعاملات المدنية،
 *     المادة ٣٠٧ «البيع عقد…») never says «تعريف». Framing words like that are
 *     dropped from a search before it runs.
 *   - A question that names a law («… في نظام الضمان الاجتماعي») is searched
 *     inside that law first.
 *
 * Pure: the one import is pure too, so `node --test` runs it.
 */
import { ARTICLE_NOUN_RE, readArticleNumbers } from "../library/articleMentions.ts";

/** «أ إ آ» → «ا», «ى» → «ي», «ة» → «ه», no tatweel or diacritics: the shape the lists below are keyed on. */
function fold(s: string): string {
  return s
    .replace(/[ً-ْـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");
}

function toAsciiDigits(s: string): string {
  return s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

const UNITS: Record<string, number> = {
  الاولي: 1, الحاديه: 1, الثانيه: 2, الثالثه: 3, الرابعه: 4, الخامسه: 5, السادسه: 6, السابعه: 7, الثامنه: 8, التاسعه: 9,
};
const TENS: Record<string, number> = {
  العشرون: 20, العشرين: 20, الثلاثون: 30, الثلاثين: 30, الاربعون: 40, الاربعين: 40, الخمسون: 50, الخمسين: 50,
  الستون: 60, الستين: 60, السبعون: 70, السبعين: 70, الثمانون: 80, الثمانين: 80, التسعون: 90, التسعين: 90,
};

/**
 * An article number from the words after «المادة»: digits (Arabic-Indic too,
 * in brackets or not) or a feminine ordinal up to 99, plus «المائة» (100).
 * Returns the number and how many words it used, or null.
 */
export function articleNumber(words: readonly string[]): { n: number; used: number } | null {
  const first = toAsciiDigits(words[0] ?? "").replace(/[()[\]{}«»]/g, "");
  if (/^\d{1,4}$/.test(first)) {
    const n = Number(first);
    return n > 0 ? { n, used: 1 } : null;
  }
  const w0 = fold(first);
  if (w0 === "العاشره") return { n: 10, used: 1 };
  if (w0 === "المائه" || w0 === "الميه") return { n: 100, used: 1 };
  if (w0 in TENS) return { n: TENS[w0], used: 1 };
  if (!(w0 in UNITS)) return null;
  const unit = UNITS[w0];
  const w1 = fold(words[1] ?? "");
  if (w1 === "عشره" || w1 === "عشر") return { n: 10 + unit, used: 2 };
  if (w1.startsWith("و") && w1.slice(1) in TENS) return { n: TENS[w1.slice(1)] + unit, used: 2 };
  // «الحادية» alone is not a number.
  return w0 === "الحاديه" ? null : { n: unit, used: 1 };
}

/** Words that end a law's name in a question. */
const NAME_STOP = new Set([
  "في", "عن", "علي", "الي", "اذا", "هل", "متي", "ما", "ماذا", "كيف", "لماذا", "التي", "الذي", "حول", "بشان", "وما", "او", "ثم",
  "تقول", "تنص", "ينص", "وهل", "ام", "بين", "لكن", "من", "مع",
  // Politeness and filler after a name («… من نظام العمل لو تكرمت وشكرا»).
  "لو", "شكرا", "وشكرا", "رجاء", "ارجو", "يا", "فضلك", "الجديد", "الحالي", "الساري", "النافذ", "كامله", "بالكامل", "بالنص",
]);
/** «نظام», «لائحة», «قانون», also with a particle («بنظام», «ونظام», «لنظام»). */
const NAME_START = /^[وب]?(?:ال|ل|لل)?(?:نظام|لائحه|قانون)$/;
/** «اللوائح التنفيذية لنظام …», the plural some bylaws bear; «اللوائح» by itself names none. */
const bylawsOf = (ws: readonly string[], i: number): boolean =>
  /^[وب]?(?:ال|ل|لل)?لوائح$|^للوائح$/.test(fold(ws[i])) && fold(ws[i + 1] ?? "") === "التنفيذيه" && /^لل?(?:نظام|قانون)$/.test(fold(ws[i + 2] ?? ""));
/** A law called without «نظام» after «من» / «في» («المادة 1 من المرافعات الشرعية»). */
const BARE_LAW = new Set(["المرافعات", "الاثبات", "المعاملات", "الاحوال", "التنفيذ", "الافلاس", "الشركات", "المرور"]);
/** The word that makes one of them a law's whole title, not its everyday word («في الأحوال الآتية», «في المعاملات المالية»). */
const TITLE_GOES_ON: Record<string, RegExp> = { المرافعات: /^(?:الشرعيه|امام)$/, الاحوال: /^(?:الشخصيه|المدنيه)$/, المعاملات: /^المدنيه$/, الشركات: /^المهنيه$/ };
/** What may stand between an article's number and its law: «الفقرة الثانية من», «فقرة 2 من», «وما بعدها من», «المنصوص عليها في». */
const PARAGRAPH = /^(?:و?(?:ال)?(?:فقره|فقرات|فقرتان|فقرتين|بند|بنود)|و?\p{L}|\d+|وما|بعدها|يليها|من|في|المنصوص|الوارده|المذكوره|عليها)$/u;
const MAX_NAME_WORDS = 7;
/** «م 81 عمل»: the short names lawyers write after a number (folded, without «ال»). */
const SHORT_NAMES: Record<string, string> = {
  عمل: "نظام العمل", مرافعات: "نظام المرافعات الشرعية", اثبات: "نظام الإثبات", تنفيذ: "نظام التنفيذ",
  شركات: "نظام الشركات", افلاس: "نظام الإفلاس", مرور: "نظام المرور",
};
/** A name that says a bylaw, folded: «اللائحة التنفيذية …», «نظام … ولائحته», «الأدلة الإجرائية …». */
export const BYLAW_WORD = /لائح|لوائح|(?:^|\s)(?:ال|و)?(?:ادله|قواعد|ضوابط)/u;
/** How far past a number list or before «المادة» a law name may sit. */
const MAX_REFS = 10;

/**
 * The text as the article parser reads it: ASCII digits, «ماده» spelled «مادة»,
 * the particle split from «بنظام», and «م/81 من نظام …» read as «المادة 81 …»
 * (never after «مرسوم»: «المرسوم الملكي م/51» is a decree).
 */
function normalizeForRefs(text: string): string {
  return toAsciiDigits(String(text ?? ""))
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/(^|[\s*#_(\[])((?:[وب]|لل)?(?:ال)?)ماد[هة](?=\s|$|\d|[(:_\-])/g, "$1$2مادة")
    .replace(/_/g, " ")
    // «المادة: (81)», «المادة رقم: 81»: a colon here is not the end of the reference.
    .replace(/(مادة|المواد|المادتين|رقم)\s*[:：]\s*/g, "$1 ")
    // «م (81) من نظام …», «نظام العمل، م 81»: the lawyers' «م», only beside a law's name, never a year's «م».
    .replace(/(?<!\d\s?)(^|[\s،,\-(])م\s*\(?\s*(\d{1,4})\s*\)?(?=(?:[\s\S]*)$)/g, (all, lead: string, n: string, at: number, whole: string) =>
      /نظام|قانون/.test(whole) && !/مرسوم|ملكي/.test(whole) ? `${lead}المادة ${n}` : all,
    )
    .replace(/(?<!مرسوم\s|ملكي\s|رقم\s|\()(?<![\p{L}])م\s*\/\s*(\d{1,4})(?=\s+من\s+(?:ال)?(?:نظام|قانون)(?=\s|$))/gu, "المادة $1");
}

interface LawMention {
  /** Word index where the name starts, and where the text after it starts. */
  from: number;
  to: number;
  name: string;
  year?: number;
  /** Written without «نظام» («من المرافعات الشرعية»). */
  bare?: true;
}

/** The law names in a word list, in order: «نظام العمل», «قانون العمل» → «نظام العمل», «… السعودي لعام 1437» → the name and the year. */
function lawMentions(ws: readonly string[]): LawMention[] {
  const out: LawMention[] = [];
  for (let i = 0; i < ws.length; i++) {
    let head = ws[i];
    let f = fold(head);
    let bare = false;
    if (!NAME_START.test(f) && !bylawsOf(ws, i)) {
      const prev = fold(ws[i - 1] ?? "");
      if (!BARE_LAW.has(f) || (prev !== "من" && prev !== "في")) continue;
      bare = true;
    }
    if (!bare) head = head.replace(/^[وب](?=ال|نظام|لا|قانون)/, "").replace(/^لل(?=و?ا)/, "الل").replace(/^لل/, "ال").replace(/^ل(?=نظام|قانون)/, "").replace(/قانون$/, "نظام");
    const name = bare ? ["نظام", head] : [head];
    let j = i + 1;
    let year: number | undefined;
    for (; j < ws.length && name.length < MAX_NAME_WORDS; j++) {
      f = fold(ws[j]);
      if (f === "لعام" || f === "لسنه" || f === "عام") {
        const y = /^(1[34]\d\d)/.exec(ws[j + 1] ?? "");
        if (y) {
          year = Number(y[1]);
          j += 2;
        }
        break;
      }
      // «اللائحة التنفيذية لنظام العمل» is one name; «المادة 1 من نظام …» ends it.
      if (NAME_STOP.has(f) || /^\d/.test(ws[j]) || /^[وفبل]?(?:ال|ل)?(?:ماده|مادتين|مادتان|مواد)$/.test(f)) break;
      name.push(ws[j]);
    }
    while (name.length > 1 && /^(?:ال)?سعودي(?:ه)?$/.test(fold(name[name.length - 1]))) name.pop();
    if (name.length > 1) out.push({ from: i, to: j, name: name.join(" "), ...(year ? { year } : {}), ...(bare ? { bare } : {}) });
    i = Math.max(i, j - 1);
  }
  return out;
}

export interface ArticleRef {
  law: string;
  article: number;
  /** A bylaw's rule numbered under an article, as written: «المادة (1/8)». `article` is its first number. */
  item?: string;
  /** «… لعام 1437»: the edition asked for. */
  year?: number;
}

/**
 * Whether nothing but the rest of the law's own name stands between it and `at`:
 * a name is cut at «في» («… للموارد البشرية في الخدمة المدنية (المادة 231)»).
 */
function endsAt(ws: readonly string[], x: LawMention, at: number): boolean {
  return x.to >= at || (at - x.to <= 4 && fold(ws[x.to] ?? "") === "في");
}

/**
 * Every article the text names, with the law it belongs to (null when the text
 * names no law). The law is the one right after the numbers («المادة 81 من / في
 * نظام العمل»), else the one right before («نظام العمل المادة 81»), else the
 * next one named («المادة 80 والمادة 81 من نظام العمل»), else the last one.
 * In brackets right after a law's name («نظام العمل (المادة 81)، ونظام …») it is
 * that law's, whatever follows. A law without the word «نظام» counts by its whole
 * title anywhere, by one word only beside an article: «المادة 14 فقرة 2 من الإثبات»,
 * not «المادة 88 … إلا في الأحوال الآتية».
 */
function allRefs(text: string): Array<{ article: number; item?: string; law: LawMention | null }> {
  const src = normalizeForRefs(text);
  const out: Array<{ article: number; item?: string; law: LawMention | null }> = [];
  const nouns = [...src.matchAll(ARTICLE_NOUN_RE)].flatMap((m) => {
    const after = src.slice((m.index ?? 0) + m[0].length);
    const { numbers, end } = readArticleNumbers(after);
    const before = words(src.slice(0, m.index ?? 0));
    return numbers.length === 0 ? [] : [{ m, after, numbers, end, before, afterStart: before.length + 1 + words(after.slice(0, end)).length }];
  });
  for (const { m, after, numbers, end, before, afterStart } of nouns) {
    const ws = [...before, "مادة", ...words(after)];
    const mentions = lawMentions(ws).filter((x) => !x.bare || TITLE_GOES_ON[fold(ws[x.from])]?.test(fold(ws[x.from + 1] ?? "")) || nouns.some((n) =>
      (x.from > n.afterStart && ws.slice(n.afterStart, x.from).every((w) => PARAGRAPH.test(fold(w)) || articleNumber([w]))) || (x.to === n.before.length && x.to === x.from + 1)));
    const bracketed = /\(\s*$/.test(src.slice(0, m.index ?? 0)) && /^[^(]*\)/.test(after);
    const law =
      (bracketed ? mentions.filter((x) => x.from < before.length && endsAt(ws, x, before.length)).pop() : undefined) ??
      mentions.find((x) => x.from >= afterStart && x.from <= afterStart + 2) ??
      mentions.filter((x) => x.from < before.length && x.to >= before.length - 1).pop() ??
      mentions.find((x) => x.from > before.length) ??
      mentions.filter((x) => x.from < before.length).pop() ??
      null;
    // «المادة 81 عمل»: the law's short name, when it is all that follows the number.
    const tail = words(after.slice(end));
    const key = !law && tail.length === 1 ? fold(tail[0]).replace(/^ال/, "") : "";
    const short = Object.hasOwn(SHORT_NAMES, key) ? SHORT_NAMES[key] : undefined;
    const named = law ?? (short ? { from: 0, to: 0, name: short } : null);
    // In a law «المادة 5/2» is a paragraph of article 5; in a bylaw it may be the number of a rule.
    const pairs = named && BYLAW_WORD.test(fold(named.name)) ? [...after.slice(0, end).matchAll(/(\d+)\s*[/\\]\s*(\d+)/g)].map((p) => [Number(p[1]), Number(p[2])]) : [];
    for (const n of numbers) {
      const at = pairs.findIndex((p) => p[0] === n);
      const item = at < 0 ? undefined : pairs.splice(at, 1)[0].join("/");
      if (!out.some((r) => r.article === n && r.item === item && r.law?.name === named?.name)) out.push({ article: n, ...(item ? { item } : {}), law: named });
    }
  }
  return out;
}

/** «المادة الأولى من نظام العمل», «المواد 74 و75 من نظام العمل»: each article named with its law, at most `max`. */
export function articleRefs(text: string, max = MAX_REFS): ArticleRef[] {
  return allRefs(text)
    .filter((r) => r.law)
    .slice(0, max)
    .map((r) => ({ law: r.law!.name, article: r.article, ...(r.item ? { item: r.item } : {}), ...(r.law!.year ? { year: r.law!.year } : {}) }));
}

/**
 * «المادة الأولى» with no law named, at most `max`: on a law page it means
 * that law's article («ما هي المادة الأولى؟» asked on نظام العمل).
 */
export function bareArticleNumbers(text: string, max = MAX_REFS): number[] {
  return allRefs(text).filter((r) => !r.law).slice(0, max).map((r) => r.article);
}

/** Words that name no law by themselves: «اللائحة التنفيذية», «اللائحة التنفيذية لنظام» fit hundreds of titles. */
const GENERIC_NAME = new Set(["اللائحه", "لائحه", "اللوائح", "لوائح", "التنفيذيه", "تنفيذيه", "الداخليه", "التنظيميه", "نظام", "النظام", "لنظام", "للنظام"]);

/** Whether a name (or what is left of it once shortened) says only «لائحة تنفيذية», of no law in particular. */
export function isGenericLawName(name: string): boolean {
  return name.split(/\s+/).filter(Boolean).every((w) => GENERIC_NAME.has(fold(w)));
}

/** Folded: «النظام السعودي», «النظام العام», «النظام الأساسي», «نظام المملكة العربية السعودية». */
const LAW_IN_GENERAL = /^(?:النظام (?:السعودي|العام|الاساسي?|الموحد|الداخلي)|نظام المملكه(?: العربيه(?: السعوديه)?)?)$/u;

/**
 * Whether a name (or what is left of it once shortened) is the law of the land, public order or a company's
 * own articles: words of nearly every contract that are also how some statute's title begins.
 */
export function isLawInGeneral(name: string): boolean {
  return LAW_IN_GENERAL.test(fold(name).trim());
}

/** The laws a question names («… في نظام الضمان الاجتماعي»), in order, at most `max`. */
export function lawNames(text: string, max = 2): string[] {
  const names = lawMentions(words(normalizeForRefs(text))).map((m) => m.name);
  return [...new Set(names)].slice(0, max);
}

/** The words only: punctuation, dashes, emoji and markdown are never part of a name or a number. */
function words(text: string): string[] {
  return text.replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").split(/\s+/).filter(Boolean);
}

/** Words that frame a question but never appear in the text that answers it. */
const FRAMING = new Set([
  "تعريف", "التعريف", "مفهوم", "معني", "ماهيه", "المقصود", "يقصد", "شرح", "اشرح", "ما", "ماذا", "هو", "هي", "هل",
  "الماده", "ماده", "رقم", "نص",
]);

/**
 * A search without its framing words and article numbers: «تعريف عقد البيع» →
 * «عقد البيع», «المادة الأولى نظام العمل» → «نظام العمل». Empty when nothing
 * else is left.
 */
export function stripFraming(q: string): string {
  const ws = String(q ?? "").split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < ws.length; i++) {
    const f = fold(ws[i]);
    if (FRAMING.has(f)) {
      // «المادة الأولى» / «المادة 77»: the number goes with it.
      if (f === "الماده" || f === "ماده") {
        const num = articleNumber(ws.slice(i + 1, i + 3));
        if (num) i += num.used;
      }
      continue;
    }
    out.push(ws[i]);
  }
  return out.join(" ");
}
