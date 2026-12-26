/**
 * citationCheck.ts — L8 مراجعة وتدقيق مذكرة: every article a memo cites, checked
 * against the library by the app (plan §5 L8). The model only reports what the
 * memo cites, as written (law name + article number); it never decides whether
 * an article exists, is in force, or was amended. This module does, on the
 * job's callback, before the result is stored:
 *
 *   law name → library.laws (spelling-tolerant: alef/hamza, taa marbuta and
 *              alif maqsura match each other; a year suffix «لعام …هـ» is not
 *              part of the name) → the best candidates (exact name first, the
 *              law in force first)
 *   number   → library.articles of those laws → ok (in force) / amended /
 *              repealed / not_found (no such law, or no such article in it)
 *   no such law → a regulation the library shows inside its law's articles
 *              (library.article_regulations), by its name and its own number
 *
 * A library read that fails marks its citations `unchecked` rather than failing
 * a paid run.
 *
 * Pure: relative imports only (type-only for Supabase), so `node --test` runs it.
 */
import type { createServiceClient } from "../supabase/server.ts";
import { normalizeSearch, normalizeTitle } from "../../utils/normalizeArabic.ts";
import { articleRefs, bareArticleNumbers, BYLAW_WORD, isGenericLawName, lawNames } from "./questionRefs.ts";
import { regulationRefForViewer } from "../../app/api/library/laws/[slug]/_regulation-heading.ts";
import { ANOTHER_BYLAW, ANOTHER_LAW, backReference, backReferenceHead, lawKey, longLawName, markedWords, mayGoOn, nameBeforeQuote, nameInText, shortLawName, withoutOwnClauses } from "./citationNames.ts";
import { apiSlug } from "../../utils/apiSlug.ts";
import { startsLater } from "./lawInForce.ts";

/** The service-role client (the alias library-column-lock.test.ts recognises). */
type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;

export interface CitedRef {
  law: string;
  article: number;
  /** A bylaw's rule by its whole number, «1/8» (questionRefs.ts); `article` is then its first number. */
  item?: string;
  as_written: string;
  /** The name as the text goes on («نظام الحماية» → «نظام الحماية من الإيذاء»), looked up first; only documentRefs sets it. */
  long?: string;
  /** The name and the text after it: a title that stands in it whole is the law, where the parser cut the name. Only documentRefs sets it. */
  text?: string;
  /** `law` only points back («النظام», «اللائحة»): the laws the text names, the likeliest first; none when it names none. Only documentRefs sets it. */
  among?: LawName[];
}

type LawName = Pick<CitedRef, "law" | "long" | "text">;

/** «pending»: the article is there, and its law is not yet in force (lawInForce.ts). */
export type CitationStatus = "ok" | "amended" | "repealed" | "pending" | "not_found" | "unchecked";

export interface CitationResult {
  cited: string;
  law: string;
  article: number;
  /** «1/8», where the citation names a bylaw's rule: what to show in place of `article`. */
  item?: string;
  status: CitationStatus;
  /** Why it is not_found: the law, or the article in it. */
  /** «law_name»: the text gives the number and never says which law (C2). */
  missing?: "law" | "article" | "law_name";
  /**
   * The reference is not the document's own: read in the client's text by the app («document»), copied
   * by the tool from a PDF or image the app cannot read («attachment»), found only in the tool's notes
   * on its own draft («notes»), or in the first answer alone, sent back for it («removed», stagedCorrection.ts).
   */
  origin?: "document" | "attachment" | "notes" | "removed";
  law_title?: string;
  library_id?: string;
  url?: string;
}

interface LawRow { slug: string; title: string; status: string | null; effective_date_hijri?: string | null }
/** `number` is varchar in the library (PostgREST returns "75"); compare it with sameNumber. */
interface ArticleRow { id: string; number: string | number | null; status: string | null; law_slug: string }

/** The article row's number (text in the library) is the cited one. */
const sameNumber = (row: ArticleRow, n: number) => row.number !== null && Number(row.number) === n;

/** The number a reference is known by: its rule's, else its article's. */
export const numberOf = (c: { article: number; item?: string }): number | string => c.item ?? c.article;

/**
 * The bylaw's items a reference means. Some bylaws number their rules under the law's articles, «1/8» the first of
 * article 8; lawyers write that «8/1» too, and «المادة 8» for all of them. In a bylaw with plain numbers «226/2» is
 * a paragraph of 226.
 */
export function itemsCited<T extends { number: string | number | null }>(items: readonly T[], c: { article: number; item?: string }): T[] {
  const by = (n: string) => items.filter((r) => String(r.number) === n);
  const plainNumber = () => items.filter((r) => r.number !== null && Number(r.number) === c.article);
  if (!c.item) return plainNumber().length > 0 ? plainNumber() : items.filter((r) => String(r.number).endsWith(`/${c.article}`));
  if (!items.some((r) => String(r.number).includes("/"))) return plainNumber();
  const own = by(c.item);
  return own.length > 0 ? own : by(c.item.split("/").reverse().join("/"));
}

export const MAX_CITATIONS = 30;
export const MAX_LAWS = 15;
const CANDIDATES_PER_LAW = 3;
/**
 * Titles read per cited law before ranking. ILIKE has no order here, and a
 * common name («نظام العمل») is inside dozens of decision titles: 25 could
 * leave the law itself out (owner l27 P0).
 */
const LAW_TITLES_READ = 1000;

/** A law title reduced to what names it: normalised letters, no diacritics, no year suffix. */
export function coreTitle(s: string): string {
  return normalizeSearch(String(s ?? ""))
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/\(.*?\)/g, " ")
    // «لعام 1426هـ», «الصادر بالمرسوم…»: whole words only («العامة» is part of a name).
    .replace(/(^|\s)(لعام|عام|الصادر)(\s.*)?$/u, " ")
    .replace(/\d+\s*ه?ـ?/g, " ")
    .replace(/[^\p{L}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The ILIKE pattern for a law name: each letter that has spelling variants in
 * the library (ا أ إ آ, ه ة, ي ى) becomes `_`, so «نظام الاثبات» finds «نظام
 * الإثبات». LIKE's own wildcards in the name are escaped first.
 */
export function lawNamePattern(name: string): string {
  const core = coreTitle(name);
  return `%${core.replace(/[\\%_]/g, (c) => `\\${c}`).replace(/[اأإآهةيى]/g, "_").replace(/\s+/g, "%")}%`;
}

/** Candidates best first: the exact name, then a title starting with it, then the rest; the law in force first; the shorter title first. */
export function rankLaws(name: string, laws: LawRow[]): LawRow[] {
  const want = coreTitle(name);
  const score = (l: LawRow) => {
    const t = coreTitle(l.title);
    return (t === want ? 0 : t.startsWith(want) ? 1 : 2) * 10 + (l.status === "active" || !l.status ? 0 : 1);
  };
  return [...laws].sort((a, b) => score(a) - score(b) || a.title.length - b.title.length);
}

/** «قرار مجلس الخدمة المدنية رقم (3) … — لائحة المستخدمين»: some 370 titles are the decree's, then the name everyone cites. */
const DECREE_THEN_NAME = /^(?:ال)?(?:قرار|قرارات|[أا]مر|مرسوم|تعميم)\s.*?\s[—–-]\s+(?=\p{L})/u;
const ownTitle = (title: string): string => title.trim().replace(DECREE_THEN_NAME, "");

/** Two names of one law have one key (citationNames.ts lawKey). */
export const sameLawKey = (name: string): string => lawKey(coreTitle(ownTitle(name)));

/** The pattern that finds a bylaw's title in the plural too: «اللوائح التنفيذية لنظام الخدمة المدنية» for «اللائحة التنفيذية …». */
const anyNumberPattern = (name: string): string => lawNamePattern(name).replace(/^%_?لل?و?_ئح_?(?=%_لتنف_ذ__%)/u, "%ئح%");

/**
 * The titles that stand whole in a reference's text and go on past the name the parser read («نظام إدارة» in
 * «نظام إدارة المواد الكيميائية على أن …»), the longest only.
 */
function writtenWhole<T>(rows: readonly T[], titleOf: (row: T) => string, refs: readonly CitedRef[]): T[] {
  const texts = refs.flatMap((r) => (r.text ? [coreTitle(r.text)] : []));
  const past = Math.max(...refs.map((r) => coreTitle(r.law).length));
  const held = rows.map((row) => ({ row, name: coreTitle(titleOf(row)) }))
    .filter(({ name }) => name.length > past && texts.some((t) => t === name || (t.startsWith(`${name} `) && !mayGoOn(t.slice(name.length + 1).split(" ")[0]))));
  const longest = Math.max(0, ...held.map((h) => h.name.length));
  return held.filter((h) => h.name.length === longest).map((h) => h.row);
}

/** A law's name with its bylaw's after it: «نظام الإثبات — الأدلة الإجرائية», as the sources' own titles read. */
const LAW_THEN_BYLAW = /^(نظام\s.+?)\s(ال(?:لائحة|لوائح|أدلة|قواعد|ضوابط)\s.+)$/u;

/**
 * The evidence law's bylaw is «الأدلة الإجرائية», the only one in the library with another kind of name (22 Dec 2026). A run
 * reads it under «اللائحة التنفيذية المرتبطة» and may call it so, or by both names: «… لنظام الإثبات (الأدلة الإجرائية)», «… للأدلة الإجرائية لنظام الإثبات».
 */
const EVIDENCE_BYLAW = /^(?:ال)?لائحة (?:التنفيذية )?(?:لنظام ال[إا]ثبات(?: ال[أا]دلة ال[إا]جرائية(?: .*)?)?|(?:لل|ال)[أا]دلة ال[إا]جرائية(?: لنظام ال[إا]ثبات(?: .*)?)?)$/u;

/**
 * The long name, then the short one, unless the parser's seven words cut it in the middle («… رد الاعتبار | الجنائي»).
 * A bylaw named after its law is asked for last by the name the library keeps: «الأدلة الإجرائية لنظام الإثبات».
 */
function namesToTry({ law, long }: CitedRef): string[] {
  const names = !long ? [law] : long.startsWith(`${law} `) && mayGoOn(long.slice(law.length + 1).split(" ")[0]) ? [long] : [long, law];
  if (EVIDENCE_BYLAW.test(names[0].replace(/[^\p{L}\p{N}]+/gu, " ").trim())) return [...names, "الأدلة الإجرائية لنظام الإثبات"];
  const [, ofLaw, bylaw] = LAW_THEN_BYLAW.exec(names[0]) ?? [];
  return bylaw ? [...names, `${bylaw} ل${ofLaw}`] : names;
}

/** A library article sent to the run: its id and its title, «نظام المعاملات المدنية — المادة 387». */
export interface GivenSource { id: string; title?: string }

/**
 * The law of an article the run was given, when the name read goes on into the sentence after it («نظام
 * المعاملات المدنية | لزوم الوفاء بالقرض», «… | الحد الفاصل»). Asked for only when the library has no law by the
 * whole name, for a «نظام» or a «لائحة» with a title of its own, and never when what
 * follows may belong to another law's name: a word of ANOTHER_LAW, or one that another title of the library has
 * after the same word («التجارية الإلكترونية»). A doubt is never an «ok». No `laws` for a bylaw kept inside its law.
 * Null when there is none; undefined when the library could not be read.
 */
async function givenLaw(admin: ServiceClient, name: string, given: readonly GivenSource[]): Promise<{ title: string; laws: LawRow[] } | null | undefined> {
  // «اللائحة … - الإطار التنظيمي …»: a document under the bylaw, not a sentence after its name.
  if (/\s[-–—]\s/u.test(ownTitle(name))) return null;
  const whole = sameLawKey(name);
  const [law] = given
    .flatMap((s) => { const title = /^(.+?) — المادة \d/u.exec(s.title ?? "")?.[1]; return title ? [{ title: ownTitle(title), key: sameLawKey(title) }] : []; })
    .filter((l) => /^(?:ال)?(?:نظام|لائحه) \S/u.test(l.key) && !isGenericLawName(l.key) && whole.startsWith(`${l.key} `))
    .sort((a, b) => b.key.length - a.key.length);
  if (!law) return null;
  const next = whole.slice(law.key.length + 1).split(" ")[0];
  if (ANOTHER_LAW.test(next) || (!/^(?:ال)?نظام /u.test(law.key) && ANOTHER_BYLAW.test(next))) return null;
  // The two words together: alone, «وتحديد» or «دون» is in many titles.
  const words = `${law.key.split(" ").pop()} ${next}`;
  const read = (text: string) => twice(() => admin.schema("library").from("laws").select("slug, title, status, effective_date_hijri").ilike("title", lawNamePattern(text)).limit(LAW_TITLES_READ));
  const inBylaws = () => admin.schema("library").from("article_regulations").select("ref").ilike("ref", lawNamePattern(words)).limit(REGULATION_ROWS_READ);
  const [using, named, bylaws] = await Promise.all([read(words), read(law.key), twice(inBylaws)]);
  if (using.error || named.error || bylaws.error) return undefined;
  if (((bylaws.data ?? []) as { ref: string }[]).some((r) => sameLawKey(r.ref) !== law.key && ` ${coreTitle(r.ref)} `.includes(` ${words} `))) return null;
  const titles = (using.data ?? []) as LawRow[];
  if (titles.length >= LAW_TITLES_READ || titles.some((l) => sameLawKey(l.title) !== law.key && ` ${coreTitle(l.title)} `.includes(` ${words} `))) return null;
  const laws = ((named.data ?? []) as LawRow[]).filter((l) => sameLawKey(l.title) === law.key);
  return { title: law.title, laws };
}

const inForceFirst = (l: LawRow): number => (String(l.status ?? "").trim() === "repealed" ? 2 : startsLater(l) !== null ? 1 : 0);

const STATUS_RANK: Record<string, number> = { active: 0, amended: 1, repealed: 2 };

/** One law's article number → its status: in force if any version is, then amended, then repealed. */
function articleStatus(rows: ArticleRow[]): { status: CitationStatus; row: ArticleRow } {
  const best = [...rows].sort((a, b) => (STATUS_RANK[a.status ?? "active"] ?? 3) - (STATUS_RANK[b.status ?? "active"] ?? 3))[0];
  const s = best.status ?? "active";
  return { status: s === "repealed" ? "repealed" : s === "amended" ? "amended" : "ok", row: best };
}

/** A regulation the library keeps inside its law's articles (library.article_regulations): its stored name and that law. */
export interface MergedRegulation { ref: string; law_slug: string }

/** Rows read to tell one regulation's name from another's; the longest has 480. */
const REGULATION_ROWS_READ = 1000;

/**
 * The merged regulation a name means: the whole name; else the longest one the text goes on after («… في الخدمة
 * المدنية أجازت»), else the only one that begins with it («… للموارد البشرية»). To confirm a citation (`exact`)
 * the second never counts, and the third only where the name stops before «في / على / من / عن», two words or
 * more name it and the text does not go on another way (`refs`). Null when none, or when two begin with it; undefined when the library could not be read.
 */
export async function regulationByName(
  admin: ServiceClient, name: string, opts: { exact?: boolean; signal?: AbortSignal; refs?: readonly CitedRef[] } = {},
): Promise<MergedRegulation | null | undefined> {
  const ws = name.split(/\s+/).filter(Boolean);
  const want = sameLawKey(name);
  if (!want || /^نظام(?:\s|$)/u.test(want) || isGenericLawName(name)) return null;
  let cut = Math.min(3, ws.length);
  while (cut < ws.length && isGenericLawName(ws.slice(0, cut).join(" "))) cut++;
  const read = await twice(() => {
    const q = admin.schema("library").from("article_regulations").select("ref, law_slug")
      .ilike("ref", anyNumberPattern(ws.slice(0, cut).join(" "))).eq("is_secondary_display", false).limit(REGULATION_ROWS_READ);
    return opts.signal ? q.abortSignal(opts.signal) : q;
  });
  if (read.error) {
    if (!opts.signal?.aborted) console.warn("[ai/citations] regulation by name", read.error.code, read.error.message);
    return undefined;
  }
  const all = [...new Map(((read.data ?? []) as MergedRegulation[]).map((r) => [`${r.law_slug}|${r.ref}`, { ref: r.ref, law_slug: r.law_slug }])).values()]
    .map((r) => ({ r, key: sameLawKey(r.ref) }));
  // Two editions of one name («… لعام 1428هـ»): the one whose year is asked for, else the one without a year.
  const pick = (list: typeof all) => {
    const year = /1[34]\d\d|20\d\d/.exec(name)?.[0];
    return (list.find((x) => year && x.r.ref.includes(year)) ?? list.find((x) => !/\d{4}/.test(x.r.ref)) ?? list[0])?.r ?? null;
  };
  const whole = all.filter((x) => x.key === want);
  if (whole.length > 0) return pick(whole);
  const written = writtenWhole(all, (x) => x.r.ref, opts.refs ?? []);
  if (written.length > 0) return pick(written);
  const before = opts.exact ? [] : all.filter((x) => want.startsWith(`${x.key} `)).sort((a, b) => b.key.length - a.key.length);
  if (before.length > 0) return pick(before.filter((x) => x.key === before[0].key));
  const begin = all.filter((x) => x.key.startsWith(`${want} `));
  if (new Set(begin.map((x) => x.key)).size !== 1) return null;
  const cutByParser = /^ (?:في|علي|من|عن) /u.test(begin[0].key.slice(want.length)) && ws.filter((w) => !isGenericLawName(w)).length > 1;
  return !opts.exact || (cutByParser && !opts.refs?.some((r) => r.long)) ? pick(begin) : null;
}

/** The regulation's name as anyone may read it (its instrument's number and date are a subscriber's). */
export const regulationName = (ref: string): string => regulationRefForViewer(ref, true) || "لائحة تنفيذية";

/** The citations of a name the library has no law under, checked against a merged regulation's own items; null when it is none. */
async function checkRegulation(
  admin: ServiceClient, refs: readonly CitedRef[], base: (c: CitedRef) => CitationResult,
): Promise<CitationResult[] | null> {
  let reg: MergedRegulation | null = null;
  for (const name of namesToTry(refs[0])) {
    const found = await regulationByName(admin, name, { exact: true, refs });
    if (found === undefined) return refs.map(base);
    if (found) {
      reg = found;
      break;
    }
  }
  if (!reg) return null;
  const { ref, law_slug } = reg;
  const law_title = regulationName(ref);
  const read = await twice(() => admin.schema("library").from("article_regulations").select("id, article_id, reg_num, status")
    .eq("law_slug", law_slug).eq("ref", ref).eq("is_secondary_display", false).limit(REGULATION_ROWS_READ));
  if (read.error) {
    console.warn("[ai/citations] regulation items", read.error.code, read.error.message);
    return refs.map((c) => ({ ...base(c), law_title }));
  }
  const items = ((read.data ?? []) as { id: string; article_id: string; reg_num: string | null; status: string | null }[])
    .map((r) => ({ id: r.id, number: r.reg_num, status: r.status, law_slug, article_id: r.article_id }));
  return refs.map((c) => {
    const own = itemsCited(items, c);
    if (own.length === 0) return { ...base(c), status: "not_found" as const, missing: "article" as const, law_title };
    const { status, row } = articleStatus(own);
    // Its link opens the law's article it hangs from; its own id keeps two items of one article apart.
    const at = own.find((r) => r.id === row.id)!.article_id;
    return { ...base(c), status, law_title, library_id: row.id, url: `/laws/${apiSlug(law_slug)}#${encodeURIComponent(at)}` };
  });
}

/** The articles of a bylaw kept inside its law, cited in a sentence that goes on after its name: those the run was given, null for the others. */
async function givenItems(
  admin: ServiceClient, refs: readonly CitedRef[], title: string, given: readonly GivenSource[], base: (c: CitedRef) => CitationResult,
): Promise<Array<CitationResult | null>> {
  const items = await checkRegulation(admin, refs.map((c) => ({ ...c, law: title, long: undefined, text: undefined })), base);
  return refs.map((c, i) => {
    const own = items?.[i];
    const sent = own?.status === "unchecked" || given.some((s) => ` ${s.title ?? ""} `.includes(` ${title} — المادة ${numberOf(c)} `));
    return own && own.status !== "not_found" && sent ? { ...own, cited: c.as_written.replace(c.law, title) } : null;
  });
}

/** Folded words between spaces, to find a passage in a text (coreTitle would end it at «عام»). */
const wordsOf = (text: string): string => ` ${normalizeTitle(text)} `;
/** A passage shorter than this may stand in many articles. */
const QUOTE_WORDS_MIN = 6;
const QUOTED_ITEMS_READ = 500;

/**
 * A document the library keeps inside a collection has no title of its own and its articles bear another number there
 * («الإطار التنظيمي لإثبات الإجازة المرضية، المادة 8», the twentieth piece of «أطر العمل التنظيمية …»). The citation is
 * confirmed only when all three agree: the passage it quotes stands word for word in a piece under an article this run
 * was given, the last article number written before it there is the cited one, and the cited name, or its part after a
 * dash, stands in that collection. Null for each that is not so; undefined when the library could not be read.
 */
async function quotedItems(admin: ServiceClient, refs: readonly CitedRef[], given: readonly GivenSource[], base: (c: CitedRef) => CitationResult): Promise<Array<CitationResult | null> | undefined> {
  // cleanCited keeps 200 letters: the last word may be cut.
  const quotes = refs.map((c) => wordsOf(c.as_written.length < 200 ? c.as_written : c.as_written.replace(/\s\S*$/u, ""))).map((q, i) => (refs[i].item || q.trim().split(" ").length < QUOTE_WORDS_MIN ? null : q));
  const ids = [...new Set(given.map((s) => s.id).filter((id) => id.includes("__art-")))];
  if (ids.length === 0 || quotes.every((q) => q === null)) return refs.map(() => null);
  const read = await twice(() => admin.schema("library").from("article_regulations").select("id, article_id, law_slug, ref, status, text")
    .in("article_id", ids).eq("is_secondary_display", false).limit(QUOTED_ITEMS_READ));
  if (read.error) return undefined;
  const items = (read.data ?? []) as { id: string; article_id: string; law_slug: string; ref: string; status: string | null; text: string | null }[];
  return refs.map((c, i) => {
    const quote = quotes[i];
    if (quote === null) return null;
    const names = c.law.split(/\s[-–—:]\s/u).map(wordsOf).filter((n) => n.trim().split(" ").length >= 3);
    const hit = items.find((r) => {
      const at = wordsOf(r.text ?? "").indexOf(quote);
      return at >= 0 && articleBefore(r.text ?? "", quote) === c.article && names.some((n) => items.some((x) => x.ref === r.ref && wordsOf(`${x.ref} ${x.text ?? ""}`).includes(n)));
    });
    if (!hit) return null;
    const { status } = articleStatus([{ id: hit.id, number: c.article, status: hit.status, law_slug: hit.law_slug }]);
    return { ...base(c), status, law_title: regulationName(hit.ref), library_id: hit.id, url: `/laws/${apiSlug(hit.law_slug)}#${encodeURIComponent(hit.article_id)}` };
  });
}

/** The number of the article a passage is under in a text that prints several: the last «المادة …:» before it. */
function articleBefore(text: string, quote: string): number | null {
  let number: number | null = null;
  for (const line of text.split("\n")) {
    const head = /^[\s#*>]*(المادة\s[^:：]{1,60})[:：]/u.exec(line);
    if (head) number = bareArticleNumbers(head[1], 1)[0] ?? null;
    if (wordsOf(line).includes(quote)) return number;
  }
  return null;
}

/** The model's list of what the memo cites, cleaned: a law name, a whole article number, each pair once. */
export function cleanCited(raw: unknown): CitedRef[] {
  if (!Array.isArray(raw)) return [];
  const out: CitedRef[] = [];
  for (const c of raw) {
    if (typeof c !== "object" || c === null) continue;
    const r = c as Record<string, unknown>;
    // «نظام … — المادة 33»: the number has its own field.
    const law = typeof r.law === "string" ? r.law.replace(/[\s،,:(–—-]+(?:ال)?ماد[ةه]\s*(?:رقم\s*)?\(?\s*[\d٠-٩]+[\s)]*$/u, "").trim().slice(0, 200) : "";
    const written = String(r.article ?? "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
    const pair = /^\s*\(?\s*(\d{1,4})\s*\/\s*(\d{1,4})\s*\)?\s*$/.exec(written);
    const n = typeof r.article === "number" ? r.article : Number(pair ? pair[1] : written);
    if (!law || !Number.isInteger(n) || n < 1 || n > 9999) continue;
    const item = pair && BYLAW_WORD.test(coreTitle(law)) ? `${Number(pair[1])}/${Number(pair[2])}` : undefined;
    if (out.some((x) => coreTitle(x.law) === coreTitle(law) && x.article === n && x.item === item)) continue;
    const asWritten = typeof r.as_written === "string" && r.as_written.trim() ? r.as_written.trim().slice(0, 200) : `المادة ${item ?? n} من ${law}`;
    out.push({ law, article: n, ...(item ? { item } : {}), as_written: asWritten });
    if (out.length >= MAX_CITATIONS) break;
  }
  return out;
}

/** A library read, tried once more when the database answers with an error. */
async function twice<T extends { error: unknown }>(read: () => PromiseLike<T>): Promise<T> {
  const first = await read();
  return first.error ? read() : first;
}

/** `given`: the library texts the run was sent, where a run's own document is checked (givenLaw). */
export async function checkCitations(admin: ServiceClient, cited: CitedRef[], given: readonly GivenSource[] = []): Promise<CitationResult[]> {
  // The laws a bare «النظام» may mean are asked for last: they never take a named law's place under MAX_LAWS.
  const direct = cited.filter((c) => !c.among);
  const meant = cited.flatMap((c) => (c.among ?? []).map((l) => ({ ...l, article: c.article, ...(c.item ? { item: c.item } : {}), as_written: c.as_written })));
  const results = await checkNamed(admin, [...direct, ...meant], given);
  const named = results.slice(0, direct.length);
  const tries = results.slice(direct.length);
  return cited.map((c) => {
    if (!c.among) return named.shift()!;
    const tried = tries.splice(0, c.among.length);
    return tried.find((r) => r.library_id) ?? tried.find((r) => r.status === "unchecked") ?? tried[0] ??
      { cited: c.as_written, law: "", article: c.article, status: "unchecked", missing: "law_name" };
  });
}

/** Each citation by the law it names itself. */
async function checkNamed(admin: ServiceClient, cited: CitedRef[], given: readonly GivenSource[]): Promise<CitationResult[]> {
  const byLaw = new Map<string, CitedRef[]>();
  for (const c of cited) {
    const key = sameLawKey(c.long ?? c.law);
    if (!byLaw.has(key) && byLaw.size >= MAX_LAWS) continue;
    byLaw.set(key, [...(byLaw.get(key) ?? []), c]);
  }

  const results = new Map<CitedRef, CitationResult>();
  await Promise.all(
    [...byLaw.values()].map(async (refs) => {
      const base = (c: CitedRef): CitationResult => ({ cited: c.as_written, law: c.law, article: c.article, ...(c.item ? { item: c.item } : {}), status: "unchecked" });
      let candidates: LawRow[] = [];
      // Titles that are a decree's, then this name: only when neither a law nor a regulation has the name itself.
      let decreed: LawRow[] = [];
      let shorter: string | null = null;
      for (const tried of namesToTry(refs[0])) {
        const wanted = sameLawKey(tried);
        const laws = await twice(() => admin.schema("library").from("laws").select("slug, title, status, effective_date_hijri").ilike("title", anyNumberPattern(wanted)).limit(LAW_TITLES_READ));
        if (laws.error) {
          console.warn("[ai/citations] laws", laws.error.code, laws.error.message);
          for (const c of refs) results.set(c, base(c));
          return;
        }
        // A decision mentioning a law, or another law with a longer name,
        // cannot supply an article missing from the cited law.
        const rows = rankLaws(tried, (laws.data ?? []) as LawRow[]);
        const best = (nameOf: (l: LawRow) => string): LawRow[] => {
          const same = rows.filter((l) => wanted && lawKey(coreTitle(nameOf(l))) === wanted);
          return (same.length > 0 ? same : writtenWhole(rows, nameOf, refs)).sort((a, b) => inForceFirst(a) - inForceFirst(b)).slice(0, CANDIDATES_PER_LAW);
        };
        candidates = best((l) => l.title);
        if (candidates.length > 0) break;
        if (decreed.length === 0) decreed = best((l) => ownTitle(l.title));
      }
      if (candidates.length === 0) {
        const own = await checkRegulation(admin, refs, base);
        if (own) {
          refs.forEach((c, i) => results.set(c, own[i]));
          return;
        }
        candidates = decreed;
      }
      if (candidates.length === 0) {
        // As the sentence has it first: the parser stops «نظام إدارة | المواد الكيميائية», «… للموارد البشرية | في الخدمة المدنية».
        let before: Awaited<ReturnType<typeof givenLaw>> = null;
        for (const name of new Set([refs[0].text, refs[0].long, refs[0].law])) {
          if (name && before === null) before = await givenLaw(admin, name, given);
        }
        if (!before || before.laws.length === 0) {
          const inside = before ? await givenItems(admin, refs, before.title, given, base) : null;
          const quoted = before === undefined ? undefined : await quotedItems(admin, refs, given, base);
          refs.forEach((c, i) => results.set(c, inside?.[i] ?? (quoted === undefined ? base(c) : quoted[i] ?? { ...base(c), status: "not_found", missing: "law" })));
          return;
        }
        candidates = before.laws.sort((a, b) => inForceFirst(a) - inForceFirst(b)).slice(0, CANDIDATES_PER_LAW);
        shorter = before.title;
      }
      const arts = await twice(() => admin
        .schema("library")
        .from("articles")
        .select("id, number, status, law_slug")
        .in("law_slug", candidates.map((l) => l.slug))
        .in("number", [...new Set(refs.map((c) => String(c.article)))]));
      if (arts.error) {
        console.warn("[ai/citations] articles", arts.error.code, arts.error.message);
        for (const c of refs) results.set(c, { ...base(c), law_title: candidates[0].title });
        return;
      }
      const rows = ((arts.data ?? []) as ArticleRow[]).filter((r) => shorter === null || given.some((s) => s.id === r.id));
      // A regulation may have a title of its own and its articles inside its law («اللائحة التنفيذية لنظام العلامات التجارية»).
      const elsewhere = refs.filter((c) => c.item || !rows.some((r) => sameNumber(r, c.article)));
      const merged = elsewhere.length === 0 ? null
        : shorter === null ? await checkRegulation(admin, elsewhere, base) : await givenItems(admin, elsewhere, shorter, given, base);
      for (const c of refs) {
        const inLaw = merged?.[elsewhere.indexOf(c)];
        if (inLaw && inLaw.status !== "not_found") {
          results.set(c, inLaw);
          continue;
        }
        // The best-ranked law that has this article; else the article is missing from the best law.
        const law = candidates.find((l) => rows.some((r) => r.law_slug === l.slug && sameNumber(r, c.article)));
        if (!law) {
          results.set(c, { ...base(c), status: "not_found", ...(shorter === null ? { missing: "article", law_title: candidates[0].title } : { missing: "law" }) });
          continue;
        }
        const { status, row } = articleStatus(rows.filter((r) => r.law_slug === law.slug && sameNumber(r, c.article)));
        results.set(c, {
          ...base(c),
          ...(shorter === null ? {} : { cited: c.as_written.replace(c.law, shorter), law: shorter }),
          // The law's own standing first: the rows of a repealed law, or of one not yet in force, may read «active».
          status: String(law.status ?? "").trim() === "repealed" ? "repealed" : status !== "repealed" && startsLater(law) !== null ? "pending" : status,
          law_title: law.title,
          library_id: row.id,
          url: `/laws/${apiSlug(law.slug)}#${encodeURIComponent(row.id)}`,
        });
      }
    }),
  );
  // In the memo's order; a citation past the law cap stays unchecked.
  return cited.map((c) => results.get(c) ?? { cited: c.as_written, law: c.law, article: c.article, status: "unchecked" as const });
}

const headOf = (law: string): "law" | "regulation" => (/^(?:ال)?(?:لائح|لوائح)/u.test(law) ? "regulation" : "law");
const LAWS_PER_FRAGMENT = 20;
/** Without diacritics, tatweel and the «[S1]» markers a draft carries after a name. */
const plain = (text: string) => text.replace(/[\u064B-\u0652\u0670\u0640]/gu, "").replace(/\[S\d{1,3}\]/gu, " ");

/**
 * Use local sentences: a bare number in one paragraph must never
 * borrow the law in another. Bound the work on a large pasted brief.
 * «النظام ذاته» is the last law named, in this sentence or before it; «النظام» alone is one of the laws
 * named anywhere in `texts` (or `context`, read for its names only).
 */
export function documentRefs(
  texts: readonly string[], opts: { contract?: boolean; max?: number; context?: readonly string[] } = {},
): CitedRef[] {
  const max = opts.max ?? MAX_CITATIONS;
  const refs: CitedRef[] = [];
  const seen = new Set<string>();
  const laws = new Map<string, LawName>();
  const last: { law?: LawName; regulation?: LawName } = {};
  const pointing: Array<{ ref: CitedRef; at: number }> = [];
  let words: ReturnType<typeof markedWords> = [];
  const nameOf = (name: string, fragment: string): LawName => {
    const text = nameInText(name, fragment);
    const quoted = nameBeforeQuote(name, words);
    if (quoted) return { law: shortLawName(quoted), ...(text ? { text } : {}) };
    const long = longLawName(name, fragment);
    return { law: shortLawName(name), ...(long ? { long } : {}), ...(text ? { text } : {}) };
  };
  /** Takes in the names of `fragment` in order; what each «النظام ذاته» in it points at. */
  const read = (fragment: string): Map<string, LawName | undefined> => {
    const same = new Map<string, LawName | undefined>();
    for (const name of lawNames(fragment, LAWS_PER_FRAGMENT)) {
      const back = backReference(name);
      if (back === "same") same.set(name, last[headOf(name)]);
      if (back) continue;
      const own = nameOf(name, fragment);
      laws.set(sameLawKey(own.long ?? own.law), own);
      last[headOf(own.law)] = own;
      // «نظام … ولائحته التنفيذية»: its regulation is named with it.
      if (/\sول(?:ائحته|وائحه)(?:\s|$)/u.test(own.law)) last.regulation = own;
    }
    return same;
  };
  for (const text of opts.context ?? []) {
    words = markedWords(text);
    for (const part of plain(text).split(/[.؛!؟\n]+/u)) read(part.slice(0, 1200));
  }
  /** `refs`, each bare «النظام» with the laws it may mean: those named before it, the nearest first, then those after. */
  const settled = () => {
    const all = [...laws.values()];
    for (const { ref, at } of pointing) {
      const near = [...all.slice(0, at).reverse(), ...all.slice(at)];
      const alike = (l: LawName) => headOf(l.law) === headOf(ref.law);
      ref.among = [...near.filter(alike), ...near.filter((l) => !alike(l))].slice(0, MAX_LAWS);
    }
    return refs;
  };
  for (const text of texts) {
    words = markedWords(text);
    for (const raw of plain(text).split(/[.؛!؟\n]+/u)) {
      const line = opts.contract || /ماد|مواد/u.test(raw) ? withoutOwnClauses(raw, opts.contract === true) : raw;
      if (!/ماد|مواد|م\s*[/(\d٠-٩۰-۹]/u.test(line)) continue;
      // Arabic comma before an explanation ends the title, not a list of numbers.
      const sentence = line.replace(/،\s*(?=[^\s\d٠-٩(])/gu, "، ")
        .replace(/، (?!و?(?:الماد|المواد|م\s*[/(\d٠-٩۰-۹]|[٠-٩\d(]))/gu, "؛");
      for (const part of sentence.split("؛")) {
        for (const match of part.matchAll(/.{1,1200}/gu)) {
          const fragment = match[0].replace(/\s+(?:يحق|يجوز|يلزم|فإن|وبالتالي|وذلك|المنصوص|بأن|والتي|والصادر|حيث|نطلب|نلتمس)\s.*$/u, m => /ماد|مواد/.test(m) ? m : "");
          const at = laws.size;
          const same = read(fragment);
          for (const ref of articleRefs(fragment, max + 1)) {
            const back = backReference(ref.law);
            const own: LawName = back ? same.get(ref.law) ?? { law: backReferenceHead(ref.law) } : nameOf(ref.law, fragment);
            const { law, long } = own;
            const key = sameLawKey(long ?? law) + ":" + numberOf(ref);
            if (seen.has(key)) continue;
            seen.add(key);
            const found: CitedRef = { ...own, article: ref.article, ...(ref.item ? { item: ref.item } : {}), as_written: "المادة " + numberOf(ref) + " من " + law };
            refs.push(found);
            if (back && !same.get(ref.law)) pointing.push({ ref: found, at });
            if (refs.length > max) return settled();
          }
        }
      }
    }
  }
  return settled();
}

/** A memo's articles that never say which law they are of, at most this many rows. */
const UNNAMED_MAX = 10;

/**
 * «والمادة 77 تعطي الحق …» with no law in the sentence (C2): nothing to look up, so it is listed as not
 * checked rather than dropped. A number the memo already cites with its law is that article again, and the
 * numbers of the contract or another document are not articles.
 */
export function unnamedArticles(texts: readonly string[], named: readonly CitationResult[]): CitationResult[] {
  const known = new Set(named.map((c) => c.article));
  const out: CitationResult[] = [];
  for (const line of texts.flatMap((t) => t.replace(/[\u064B-\u0652\u0670\u0640]/gu, "").split(/[.؛!؟\n]+/u))) {
    if (!/ماد|مواد/u.test(line)) continue;
    for (const article of bareArticleNumbers(withoutOwnClauses(line, false), UNNAMED_MAX)) {
      if (known.has(article)) continue;
      known.add(article);
      out.push({ cited: `المادة ${article}`, law: "", article, status: "unchecked", missing: "law_name" });
      if (out.length >= UNNAMED_MAX) return out;
    }
  }
  return out;
}

/** Prefer references recovered from the actual text. A model list is supplementary. */
export async function enrichBriefCheck(
  admin: ServiceClient, output: Record<string, unknown>, texts: readonly string[] = [],
): Promise<Record<string, unknown>> {
  const { cited, ...rest } = output;
  const found = documentRefs(texts);
  const listed = Array.isArray(cited) ? cited : [];
  const refs = [...found];
  const held = (c: CitedRef) =>
    refs.some((r) => numberOf(r) === numberOf(c) && [r.law, r.long ?? r.law].some((name) => sameLawKey(name) === sameLawKey(c.law)));
  for (const c of cleanCited(listed)) if (!held(c)) refs.push(c);
  refs.length = Math.min(refs.length, MAX_CITATIONS);
  // «نظام العمل في النص» and «نظام العمل» are one article of one law: one row.
  const seen = new Set<string>();
  const checks = (await checkCitations(admin, refs)).filter((c) => !c.library_id || (!seen.has(c.library_id) && seen.add(c.library_id)));
  checks.push(...unnamedArticles(texts, checks));
  const skipped = found.length > MAX_CITATIONS || listed.length > MAX_CITATIONS || cleanCited(listed).some((c) => !held(c));
  return { ...rest, citation_check: checks, ...(skipped ? { citation_limit_reached: true } : {}) };
}
