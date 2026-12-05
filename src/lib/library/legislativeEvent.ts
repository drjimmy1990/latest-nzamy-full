/**
 * legislativeEvent — a law's ONE public date and its guest-safe موجز
 * (owner answers ٣١٧ / ٣١٨ / ٣١٩, 2026-10-30).
 * ─────────────────────────────────────────────────────────────────────────────
 * ٣١٧ (أ): the catalogue is browsed by ONE date — the latest official
 *   legislative event. ٣١٨ (أ, amended by the 28-Oct decision): a visitor sees
 *   «آخر تحديث تشريعي» — that date ALONE (no instrument, no number); the
 *   issue date, decree numbers and official links stay subscribers'. JSON-LD
 *   `dateModified` carries only what the visitor sees, i.e. this same date.
 * ٣١٩ (ب): the موجز stays open to everyone, but for a non-subscriber the
 *   SERVER strips decree numbers and issue dates out of it (never CSS).
 *
 * The date is the later of the two official dates the database holds:
 *   - library.laws.latest_update->>'date_hijri' (the owner's frontmatter: the
 *     latest amendment, or — for a merged file — the latest event of the whole
 *     merged container, e.g. the executive regulation issued 1448/01/08);
 *   - library.laws.issue_date_hijri.
 * It is the same date library.laws.catalogue_recency_key orders by
 * (20261025_40): hijriDateSortKey below is that SQL parser, line for line, so
 * the date a visitor reads and the order he browses in cannot disagree
 * (catalogue-order-277.test.ts pins the SQL; legislativeEvent.test.ts pins
 * this twin on the same shapes).
 *
 * Both source columns are column-locked for anon (20261004_01, T28-22): the
 * routes read them with the service role and send only what this module
 * returns.
 *
 * Pure: `node --test` loads it directly.
 */

import { isoFromParts } from "../services/dualCalendar.ts";

const DIGITS_IN = "٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹";

function asciiDigits(s: string): string {
  return s.replace(/[٠-٩۰-۹]/g, (d) => String(DIGITS_IN.indexOf(d) % 10));
}

/**
 * library.hijri_date_sort_key in JS: the FIRST Hijri date in the text as
 * YYYYMMDD (month-only YYYYMM00, year-only YYYY0000), or null.
 *   1. year first:  (13xx|14xx) [/-] M [ [/-] D ]
 *   2. day first:   D [/-] M [/-] (13xx|14xx)
 *   3. a bare year: 13xx|14xx
 */
export function hijriDateSortKey(input: unknown): number | null {
  if (typeof input !== "string" && typeof input !== "number") return null;
  const t = asciiDigits(String(input));
  let y: number;
  let mo: number;
  let d: number | null;
  let m = /(?:^|[^0-9])(1[34][0-9]{2})\s*[/-]\s*([0-9]{1,2})(?![0-9])(?:\s*[/-]\s*([0-9]{1,2})(?![0-9]))?/.exec(t);
  if (m) {
    y = Number(m[1]);
    mo = Number(m[2]);
    d = m[3] === undefined ? null : Number(m[3]);
  } else {
    m = /(?:^|[^0-9])([0-9]{1,2})\s*[/-]\s*([0-9]{1,2})\s*[/-]\s*(1[34][0-9]{2})(?![0-9])/.exec(t);
    if (m) {
      d = Number(m[1]);
      mo = Number(m[2]);
      y = Number(m[3]);
    } else {
      m = /(?:^|[^0-9])(1[34][0-9]{2})(?![0-9])/.exec(t);
      return m ? Number(m[1]) * 10000 : null;
    }
  }
  if (mo < 1 || mo > 12) return null;
  if (d !== null && (d < 1 || d > 30)) return null;
  return y * 10000 + mo * 100 + (d ?? 0);
}

/** «1448/01/08هـ», «1446/02هـ», «1446هـ» — Western digits, the way the reader prints dates. */
export function formatHijriKey(key: number | null | undefined): string {
  if (!key || !Number.isInteger(key) || key < 13000000) return "";
  const y = Math.floor(key / 10000);
  const mo = Math.floor((key % 10000) / 100);
  const d = key % 100;
  if (mo === 0) return `${y}هـ`;
  const mm = String(mo).padStart(2, "0");
  return d === 0 ? `${y}/${mm}هـ` : `${y}/${mm}/${String(d).padStart(2, "0")}هـ`;
}

/** The Gregorian ISO day (YYYY-MM-DD) of a full Hijri key, or null (month/year-only keys have no day). */
export function isoFromHijriKey(key: number | null | undefined): string | null {
  if (!key || !Number.isInteger(key)) return null;
  const y = Math.floor(key / 10000);
  const mo = Math.floor((key % 10000) / 100);
  const d = key % 100;
  if (mo === 0 || d === 0) return null;
  return isoFromParts("hijri", y, mo, d);
}

export interface LegislativeEventSource {
  /** library.laws.latest_update (jsonb) as read with the service role. */
  latest_update?: unknown;
  /** library.laws.issue_date_hijri. */
  issue_date_hijri?: unknown;
}

export interface LegislativeEvent {
  /** YYYYMMDD Hijri, the catalogue_recency_key value. */
  key: number;
  /** «1448/01/08هـ» — the date alone: what a visitor may see (٣١٨). */
  dateHijri: string;
  /** Gregorian YYYY-MM-DD for JSON-LD, null when the date has no day or does not convert. */
  iso: string | null;
  /** Which source won: an amendment / later event, or the issue itself. */
  kind: "update" | "issue";
}

function latestUpdateDate(v: unknown): unknown {
  if (!v || typeof v !== "object") return null;
  return (v as Record<string, unknown>).date_hijri ?? null;
}

/** The law's latest official legislative event (٣١٧), or null when neither date reads. */
export function latestLegislativeEvent(law: LegislativeEventSource): LegislativeEvent | null {
  const updateKey = hijriDateSortKey(latestUpdateDate(law.latest_update));
  const issueKey = hijriDateSortKey(law.issue_date_hijri);
  const key = Math.max(updateKey ?? 0, issueKey ?? 0);
  if (!key) return null;
  return {
    key,
    dateHijri: formatHijriKey(key),
    iso: isoFromHijriKey(key),
    kind: updateKey !== null && updateKey === key && updateKey !== issueKey ? "update" : "issue",
  };
}

/* ── ٣١٩: the موجز a non-subscriber receives ─────────────────────────────── */

const D = "[0-9٠-٩۰-۹]";
const HIJRI_MONTHS =
  "محرم|المحرم|صفر|ربيع الأول|ربيع الأولى|ربيع الآخر|ربيع الثاني|ربيع الاخر|جمادى الأولى|جمادى الأول|جمادى الآخرة|جمادى الآخر|جمادى الثانية|جمادى الاخرة|رجب|شعبان|رمضان|شوال|ذو القعدة|ذي القعدة|ذو الحجة|ذي الحجة";
const GREG_MONTHS =
  "يناير|فبراير|مارس|أبريل|ابريل|مايو|يونيو|يوليو|أغسطس|اغسطس|سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر";
const BIDI = /[‎‏؜‪-‮⁦-⁩]/g;
const ERA = `\\s*(?:هـ|ه|م)?(?![\\p{L}])`;

/**
 * l26 final review (I5, ٣١٩): a Hijri year/month in either order — «1446/3»,
 * «١٤٤٦/٠٣», «3/1446» — never inside a longer number or a three-part date (no
 * digit, «/» or digit + separator before it; no digit or separator + digit
 * after it).
 */
const HIJRI_YEAR = `(?:1[34]|١[٣٤]|۱[۳۴])${D}{2}`;
const HIJRI_YEAR_MONTH =
  `(?<![0-9٠-٩۰-۹/]|[0-9٠-٩۰-۹]\\s*[/.\\-]\\s*)(?:${HIJRI_YEAR}\\s*/\\s*${D}{1,2}|${D}{1,2}\\s*/\\s*${HIJRI_YEAR})(?![0-9٠-٩۰-۹]|\\s*[/.\\-]\\s*${D})`;
/**
 * A date word right before it: «وتاريخ», «بتاريخ», «تاريخ», «في». A lookbehind —
 * seen, not taken — so the patterns built from DATE_PATTERNS below still take
 * the word themselves.
 */
const DATE_WORD_BEFORE = `(?<=(?<![\\p{L}])(?:و|ب)?تاريخ\\s*|(?<![\\p{L}])و?في\\s+)`;
/**
 * A year/month is a date only with «هـ» after it or a date word before it: a
 * bare «1/1354» is a decree NUMBER's shape («رقم 1/1354»), left to the number
 * step.
 */
const HIJRI_YEAR_MONTH_HIJRI = `${HIJRI_YEAR_MONTH}\\s*(?:هـ|ه)(?![\\p{L}])`;

/** Dates in every shape the corpus uses (numeric with / - . and named months). */
const DATE_PATTERNS: RegExp[] = [
  new RegExp(`${D}{1,4}\\s*[/.\\-]\\s*${D}{1,2}\\s*[/.\\-]\\s*${D}{1,4}${ERA}`, "gu"),
  new RegExp(`(?:${D}{1,2}\\s+)?(?:${HIJRI_MONTHS}|${GREG_MONTHS})\\s+(?:سنة|عام|لعام)?\\s*${D}{3,4}${ERA}`, "gu"),
  // after the full dates: the year/month (l26 final review, I5)
  new RegExp(`${DATE_WORD_BEFORE}${HIJRI_YEAR_MONTH}${ERA}|${HIJRI_YEAR_MONTH_HIJRI}`, "gu"),
  new RegExp(`(?:سنة|عام|لعام)\\s+${D}{3,4}${ERA}`, "gu"),
  new RegExp(`(?<![0-9٠-٩۰-۹/])(?:1[34]|١[٣٤]|۱[۳۴])${D}{2}\\s*(?:هـ|ه)(?![\\p{L}])`, "gu"),
  new RegExp(`(?<![0-9٠-٩۰-۹/])(?:19|20|١٩|٢٠|۱۹|۲۰)${D}{2}\\s*م(?![\\p{L}])`, "gu"),
];

/**
 * l26 (library 2.7ب-1): a date goes with the «وتاريخ» / «بتاريخ» in front of
 * it. Alone, the date's removal left «… رقم … وتاريخ المتضمن …» — a sentence
 * cut mid-way. A «تاريخ» that is a noun («مكان وتاريخ الاجتماع») has no date
 * after it and stays.
 */
// The space in front stays: an instrument number before it («رقم أ/12 وتاريخ
// …») takes one trailing space with it (INSTRUMENT_NUMBER), and the words on
// either side must not run together («أمر ملكيبشأن»).
const CONNECTOR_DATE_PATTERNS: RegExp[] = DATE_PATTERNS.map(
  (re) => new RegExp(`(?<![\\p{L}])(?:و|ب)?تاريخ\\s*(?:${re.source})`, "gu"),
);

/**
 * An instrument's number: «رقم (م/14)», «رقم م/١٤», «(م/14)», «رقم (43)», «رقم 5595».
 * l26: the space after a number with no «)» is not the number's — «رقم أ/12
 * بشأن» kept «بشأن» glued to the word before the number once both went.
 */
const INSTRUMENT_NUMBER: RegExp[] = [
  new RegExp(`\\s*(?:ذي\\s+|ذو\\s+)?(?:ال)?رقم\\s*\\(?\\s*(?:[أا]/|م\\s*/|[\\p{L}]{1,3}\\s*/)?\\s*${D}[0-9٠-٩۰-۹/.\\-]*(?:\\s*\\))?`, "gu"),
  new RegExp(`\\s*\\(\\s*(?:[أا]|م)\\s*/\\s*${D}[0-9٠-٩۰-۹/.\\-]*\\s*\\)`, "gu"),
  new RegExp(`(?<![\\p{L}])(?:[أا]|م)\\s*/\\s*${D}[0-9٠-٩۰-۹/.\\-]*`, "gu"),
];

/** Connectors left behind once the number and date are gone. */
const DANGLING: Array<[RegExp, string]> = [
  [/\s*(?:و|ب)?(?:تاريخ|بتاريخ)\s*(?=[،,.؛;:)\]»]|$|\s+(?:و|ثم|،))/gu, ""],
  [/\s*(?:و|ب)?تاريخ\s*$/gu, ""],
  [/\(\s*\)/g, ""],
  [/\s+([،,.؛;:])/g, "$1"],
  [/([،,؛;])\s*\1+/g, "$1"],
  [/ {2,}/g, " "],
];

/** What must never survive in a guest's موجز: an instrument number or a Hijri/Gregorian date. */
const GUEST_SUMMARY_FORBIDDEN = [
  new RegExp(`(?:[أا]|م)\\s*/\\s*${D}`, "u"),
  new RegExp(`${D}{1,4}\\s*[/.\\-]\\s*${D}{1,2}\\s*[/.\\-]\\s*${D}{1,4}`, "u"),
  new RegExp(`(?:1[34]|١[٣٤]|۱[۳۴])${D}{2}\\s*(?:هـ|ه)(?![\\p{L}])`, "u"),
  new RegExp(`رقم\\s*\\(?\\s*${D}`, "u"),
  new RegExp(`(?:${HIJRI_MONTHS})\\s+${D}{3,4}`, "u"),
  // l26 final review (I5): the year/month, anchored as in DATE_PATTERNS
  new RegExp(`${DATE_WORD_BEFORE}${HIJRI_YEAR_MONTH}|${HIJRI_YEAR_MONTH_HIJRI}`, "u"),
];

/** True when the text still holds a decree number or a date (the fail-closed check). */
export function summaryLeaksOfficialRefs(text: string): boolean {
  const t = text.replace(BIDI, "");
  return GUEST_SUMMARY_FORBIDDEN.some((re) => re.test(t));
}

/* ── l26 (library 2.7ب-1): the «بموجب …» instrument chain ─────────────────── */

/** «بموجب» / «وبموجب» opening an instrument chain. */
const BY_VIRTUE_RE = /(?<![\p{L}])و?بموجب(?![\p{L}])/gu;
/** Tashkeel between letters, for a word written with or without it («المصادِق»). */
const TASHKEEL_CLASS = "[\\u064B-\\u0652\\u0670]*";
const TASHKEEL_AND_TATWEEL = /[\u064B-\u0652\u0670\u0640]/gu;
const loose = (word: string) => [...word].join(TASHKEEL_CLASS);
/**
 * fix round 1: a verb opening the rest of the sentence — «ويعمل», «يسري»,
 * «وتهدف» … An instrument's name never holds one; its description stops
 * before «و» + one (DESCRIPTION_END_RE).
 */
const PRESENT_T_VERBS = ["هدف", "سري", "كون", "لغى", "حل", "عمل", "ختص", "تولى", "نشر", "بدأ"];
const VERB_SHAPE = `(?:ي\\p{L}{2,}|ت(?:${PRESENT_T_VERBS.join("|")}))`;
/** fix round 2: the same shape with tashkeel allowed anywhere («ويُعمل» = «ويعمل»), for text that is not stripped. */
const VERB_SHAPE_LOOSE = `(?:ي${TASHKEEL_CLASS}(?:\\p{L}${TASHKEEL_CLASS}){2,}|ت${TASHKEEL_CLASS}(?:${PRESENT_T_VERBS.map(loose).join("|")}))`;
/** A word that ends an instrument's name: a verb, or a time / scope preposition («بعد تسعين يوماً», «من تاريخ نشره»). */
const CHAIN_STOP_WORD_RE = new RegExp(
  `^(?:[وف]?${VERB_SHAPE}|بعد|قبل|من|منذ|خلال|حتى|إلى|الى|على|عن|اعتبارا)$`,
  "u",
);
/**
 * fix round 2: the first word of an instrument joined to the chain by «و» —
 * «وقرار مجلس الوزراء رقم …», «والأمر السامي رقم …», «وبالمرسوم الملكي رقم …».
 * Anything else after «و» («وعُدّل», «وألغى», «ونُشر», «ودخل» …) is the
 * sentence going on, never another instrument. Matched on the bare word.
 */
const JOINED_INSTRUMENT_HEAD_RE =
  /^و(?:بال|ال|ب|لل)?(?:مرسوم|مراسيم|[أا]مر|[أا]وامر|قرار|قرارات|تعميم|نظام|لائحة|قانون|اتفاقية|برقية|خطاب|توجيه)$/u;
/** fix round 2: a bare «وتاريخ» / «بتاريخ» (no readable date after it) right after an instrument's number. Sticky. */
const BARE_DATE_CONNECTOR_RE = /\s*(?<![\p{L}])(?:و|ب)?تاريخ(?![\p{L}])/uy;
/** One word of an instrument's name («المرسوم», «الملكي», «وقرار», «مجلس» …). Sticky. */
const CHAIN_WORD_RE = /\s+([\p{L}\u064B-\u0652\u0670\u0640]+)/uy;
/** An instrument's name has at most this many words before its number / date. */
const CHAIN_MAX_NAME_WORDS = 6;
/** Sticky, at the current position: an instrument number, or a date with its «وتاريخ» / «بتاريخ» / «في». */
const CHAIN_REFS: RegExp[] = [
  ...INSTRUMENT_NUMBER.map((re) => new RegExp(`\\s*(?:${re.source})`, "uy")),
  ...DATE_PATTERNS.map((re) => new RegExp(`\\s*(?:(?:و|ب)?تاريخ\\s*|في\\s+)?(?:${re.source})`, "uy")),
];
/**
 * The dropped instrument's own description right after it — «المتضمن …»,
 * «، المصادِق على …», «القاضي ب…», «المعدل …», «الصادر …» (and their feminine).
 * Left alone it would describe nothing («أُضيفت هذه المادة، المصادِق على …»). Sticky.
 */
const INSTRUMENT_PARTICIPLE_RE = new RegExp(
  `\\s*[،,]?\\s*(?:${["المتضمن", "القاضي", "المصادق", "المعدل", "الصادر"].map(loose).join("|")})${TASHKEEL_CLASS}[ةه]?(?![\\p{L}])`,
  "uy",
);
/** Where that description ends: «،» «؛» «;», a sentence-final «.», or before «و» + a verb («… ويعمل بها»). */
const DESCRIPTION_END_RE = new RegExp(`[،؛;]|\\.(?=\\s|$)|\\s(?=و${TASHKEEL_CLASS}${VERB_SHAPE_LOOSE}(?![\\p{L}]))`, "u");
/** «الصادر» / «الصادرة» / «والصادر» right before «بموجب»: it introduced the chain and goes with it. */
const ISSUED_BEFORE_CHAIN_RE = /(?<![\p{L}\u064B-\u0652\u0670])(?:و[\u064B-\u0652\u0670]*)?(?:ال)?صادر[\u064B-\u0652\u0670]*[ةه]?[\u064B-\u0652\u0670]*$/u;

/**
 * End of the numbers / dates that start at `pos` (one after another) — `pos`
 * when none does — and whether an instrument NUMBER was among them. Once a
 * number is read, a bare «وتاريخ» with no readable date belongs to it too
 * (fix round 2: «… رقم (1234) وتاريخ المتضمن …»).
 */
function chainRefsEnd(text: string, pos: number): { end: number; number: boolean } {
  let at = pos;
  let number = false;
  for (;;) {
    let next = at;
    let nextIsNumber = false;
    CHAIN_REFS.forEach((re, i) => {
      re.lastIndex = at;
      const m = re.exec(text);
      if (m && m[0].trim() && re.lastIndex > next) {
        next = re.lastIndex;
        nextIsNumber = i < INSTRUMENT_NUMBER.length;
      }
    });
    if (next === at && number) {
      BARE_DATE_CONNECTOR_RE.lastIndex = at;
      if (BARE_DATE_CONNECTOR_RE.exec(text)) next = BARE_DATE_CONNECTOR_RE.lastIndex;
    }
    if (next === at) return { end: at, number };
    number ||= nextIsNumber;
    at = next;
  }
}

/**
 * End of one instrument starting at `pos` — its name (at most
 * CHAIN_MAX_NAME_WORDS words, none a verb or a time preposition), then its
 * numbers / dates — or -1 when no number or date follows the name. A second
 * instrument (`joined`, fix round 2) must open with «و» + an instrument's head
 * word (JOINED_INSTRUMENT_HEAD_RE) and have a NUMBER: a date alone («ونُشر …
 * بتاريخ …») or a verb («وعُدّل بالمرسوم …») is the sentence going on.
 */
function instrumentEnd(text: string, pos: number, joined: boolean): number {
  let at = pos;
  for (let words = 0; ; words++) {
    const refs = chainRefsEnd(text, at);
    if (refs.end > at && (words > 0 || !joined)) return joined && !refs.number ? -1 : refs.end;
    if (words >= CHAIN_MAX_NAME_WORDS) return -1;
    CHAIN_WORD_RE.lastIndex = at;
    const w = CHAIN_WORD_RE.exec(text);
    if (!w) return -1;
    const bare = w[1].replace(TASHKEEL_AND_TATWEEL, "");
    if (joined && words === 0 && !JOINED_INSTRUMENT_HEAD_RE.test(bare)) return -1;
    if (CHAIN_STOP_WORD_RE.test(bare)) return -1;
    at = CHAIN_WORD_RE.lastIndex;
  }
}

/**
 * Drop every «بموجب …» instrument chain that names a number or a date: the
 * instrument's name, its «رقم …», its «وتاريخ …», any instrument joined by «و»
 * («… وقرار مجلس الوزراء رقم …»), and the instrument's own description after
 * it (INSTRUMENT_PARTICIPLE_RE, to DESCRIPTION_END_RE). The chain stops at the
 * first word that is not the instrument's: the rest of the sentence («ويعمل
 * به بعد تسعين يوماً من تاريخ نشره») stays. The library's 2.7ب-1: the number
 * alone left «بموجب القرار الوزاري وتاريخ المتضمن …» — a truncated sentence; the
 * decision (l26) is to drop the chain, never to keep the number (٣١٩).
 * «بموجب» with no number or date is prose and stays.
 * Fix round 1 (review): the first version cut to the clause's LAST number /
 * date / «تاريخ» and took «… ويعمل به بعد تسعين يوماً من تاريخ» with it.
 */
function dropByVirtueClauses(line: string): string {
  let out = line;
  let from = 0;
  for (;;) {
    BY_VIRTUE_RE.lastIndex = from;
    const m = BY_VIRTUE_RE.exec(out);
    if (!m) break;
    const start = m.index;
    let cut = instrumentEnd(out, start + m[0].length, false);
    if (cut < 0) {
      from = start + m[0].length;
      continue;
    }
    for (let next = instrumentEnd(out, cut, true); next > cut; next = instrumentEnd(out, cut, true)) cut = next;
    INSTRUMENT_PARTICIPLE_RE.lastIndex = cut;
    if (INSTRUMENT_PARTICIPLE_RE.exec(out)) {
      const after = INSTRUMENT_PARTICIPLE_RE.lastIndex;
      const stop = out.slice(after).search(DESCRIPTION_END_RE);
      cut = stop === -1 ? out.length : after + stop;
    }
    let head = start;
    while (head > 0 && /\s/u.test(out[head - 1])) head--;
    // «نظام العمل الصادر بموجب …»: the «الصادر» goes with the chain it introduced.
    const issued = ISSUED_BEFORE_CHAIN_RE.exec(out.slice(0, head));
    if (issued) {
      head = issued.index;
      while (head > 0 && /\s/u.test(out[head - 1])) head--;
    }
    const tail = out.slice(cut);
    out = out.slice(0, head) + (head > 0 && /^[^\s،,.؛;:)\]»]/u.test(tail) ? " " : "") + tail;
    from = head;
  }
  if (out === line) return line;
  // A clause that opened the line leaves its comma behind: «- ، يعمل …» → «- يعمل …».
  return out.replace(/^(\s*(?:[-*•]|#+|\d+[.)])?)\s*[،,]\s*/u, (_m, lead: string) => (lead.trim() ? `${lead.trimEnd()} ` : lead));
}

/**
 * fix round 1: «… نظام العمل الصادر عام 1389هـ» — a named instrument's issue
 * date is a date (٣١٩: none reaches a guest); it goes with its «الصادر», which
 * would otherwise end the sentence describing nothing («… نظام العمل الصادر.»).
 */
const ISSUED_ON_DATE_PATTERNS: RegExp[] = DATE_PATTERNS.map(
  (re) => new RegExp(`\\s*(?<![\\p{L}])و?(?:ال)?صادر[ةه]?\\s+(?:في\\s+|(?:و|ب)?تاريخ\\s*)?(?:${re.source})`, "gu"),
);
/**
 * fix round 2: a date after a preposition leaves with it — «ودخل حيز النفاذ في
 * 1440/03/01هـ» → «ودخل حيز النفاذ», never «… في.» (nor «… من.», «اعتباراً من.»).
 */
const PREPOSITION_DATE_PATTERNS: RegExp[] = DATE_PATTERNS.map(
  (re) => new RegExp(`\\s*(?<![\\p{L}])(?:اعتبارا[ًا]?\\s+)?و?(?:في|من|منذ|حتى|بعد|قبل)\\s+(?:${re.source})`, "gu"),
);
/**
 * fix round 2: a bare «وتاريخ» / «بتاريخ» (its date unreadable or already gone)
 * right after an instrument's number leaves with the number — «قرار مجلس
 * الوزراء رقم (88) وتاريخ المتضمن …» → «قرار مجلس الوزراء المتضمن …».
 */
const NUMBER_BARE_CONNECTOR_PATTERNS: RegExp[] = INSTRUMENT_NUMBER.map(
  (re) => new RegExp(`(?:${re.source})\\s*(?<![\\p{L}])(?:و|ب)?تاريخ(?![\\p{L}])`, "gu"),
);

/**
 * The موجز with decree numbers and issue dates removed (٣١٩). Line structure
 * (markdown bullets, paragraphs) is kept. A line that still leaks after the
 * cleaning is DROPPED (fail closed) — a shorter summary, never a leaked
 * number. Other numbers («٣٠ يوماً», «المادة ١٢») are untouched.
 * l26 (library 2.7ب-1): a «بموجب … رقم … وتاريخ …» instrument chain goes
 * whole (dropByVirtueClauses) and the rest of the sentence stays; a date takes
 * its «وتاريخ» (or a named instrument's «الصادر») with it — never a sentence
 * cut at «… القرار الوزاري وتاريخ».
 */
export function stripOfficialRefsFromSummary(summary: string | null | undefined): string {
  const src = String(summary ?? "");
  if (!src.trim()) return "";
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (const raw of lines) {
    let line = dropByVirtueClauses(raw.replace(BIDI, ""));
    for (const re of ISSUED_ON_DATE_PATTERNS) line = line.replace(re, "");
    for (const re of CONNECTOR_DATE_PATTERNS) line = line.replace(re, "");
    for (const re of PREPOSITION_DATE_PATTERNS) line = line.replace(re, "");
    for (const re of DATE_PATTERNS) line = line.replace(re, "");
    for (const re of NUMBER_BARE_CONNECTOR_PATTERNS) line = line.replace(re, "");
    for (const re of INSTRUMENT_NUMBER) line = line.replace(re, "");
    for (const [re, to] of DANGLING) line = line.replace(re, to);
    line = line.replace(/\s+$/u, "");
    if (summaryLeaksOfficialRefs(line)) continue;
    // A bullet or heading whose whole content was the date / number.
    if (/^\s*(?:[-*•]|#+|\d+[.)])?\s*[:：]?\s*$/u.test(line) && raw.trim() !== "") continue;
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** The موجز for one viewer: whole for a subscriber, stripped (٣١٩) for anyone else. */
export function summaryForViewer(summary: string | null | undefined, isSubscriber: boolean): string {
  if (isSubscriber) return String(summary ?? "");
  return stripOfficialRefsFromSummary(summary);
}
