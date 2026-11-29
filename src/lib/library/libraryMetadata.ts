/**
 * libraryMetadata — what a library document may say about itself in <head>,
 * in JSON-LD and in the sitemaps (owner note ١٤, phase 1; answers ٣١٨ / ٣١٩).
 * ─────────────────────────────────────────────────────────────────────────────
 * Everything here is PUBLIC output: a search engine, a link preview and every
 * visitor read it. So it is built as a guest sees the document, never as the
 * person who requested the page:
 *   - the description is the public موجز through summaryForViewer(…, false)
 *     (٣١٩: decree numbers and issue dates stripped on the server), then with
 *     every link and bare domain removed (٣١٨: official links are
 *     subscribers' — never in <head>, JSON-LD or SSR), then cut to ~160
 *     characters. A text that still leaks after that falls back to a generic
 *     line: shorter, never leaked;
 *   - the document's NAME (owner ٢٥٥, batch seo2): a law's or a decree's
 *     title as stored — its number and date included — in <title>, the
 *     visible H1, hub lists and JSON-LD `name`, for every viewer
 *     (publicDocumentTitle, checked by publicTitleLeaks: links, domains and
 *     tags only). Nothing else opens: the description, موجز and excerpt keep
 *     the ٣١٩ check (publicTextLeaks) and lose numbers and dates as before;
 *   - the only date is the visitor's «آخر تحديث تشريعي»
 *     (latestLegislativeEvent(...).iso) — as JSON-LD `dateModified` (a
 *     sitemap's lastModified is the row's updated_at since batch seo1: the
 *     page's date, not a legal one). Never datePublished, legislationDate,
 *     legislationIdentifier or legislationPassedBy: those are exactly the
 *     locked decree and date fields;
 *   - no sameAs, no official URL, no FAQPage (owner note ١٤ §٣: FAQPage is
 *     banned from the library), no city lists (GEO is legislationJurisdiction
 *     "SA" only);
 *   - the schema.org @type comes from the document's kind, never from data.
 *
 * Pure: `node --test` loads it directly (relative .ts imports only).
 */

import { latestLegislativeEvent, summaryForViewer, summaryLeaksOfficialRefs, stripOfficialRefsFromSummary } from "./legislativeEvent.ts";
import { apiSlug } from "../../utils/apiSlug.ts";

export const SITE_URL = "https://nezamy.sa";
/** The brand appended ONCE to a library document's <title>. */
export const LIBRARY_TITLE_BRAND = "نظامي";
/** The cut for a meta description, in characters. */
export const DESCRIPTION_MAX = 160;

/**
 * The longest public name of a law or an order (seo2 review, owner ٢٥٥): the
 * stored title shows as stored, number and date included, up to this length;
 * a longer one is cut on a word with «…» (publicDocumentTitle).
 */
export const PUBLIC_TITLE_MAX = 200;

export type LibraryDocKind = "law" | "order" | "collection" | "book";

/** The reader route of each kind (the path segment before the id). */
const KIND_BASE: Record<LibraryDocKind, string> = {
  law: "/laws",
  order: "/laws/orders",
  collection: "/precedents",
  book: "/book",
};

/** A document's path, its id encoded exactly once (apiSlug: decode, then encode). */
export function libraryDocPath(kind: LibraryDocKind, id: string): string {
  return `${KIND_BASE[kind]}/${apiSlug(id)}`;
}

export function libraryDocUrl(kind: LibraryDocKind, id: string): string {
  return `${SITE_URL}${libraryDocPath(kind, id)}`;
}

/** A route param as the database stores it: decoded once, safely. */
export function decodeRouteSlug(raw: string | string[] | undefined | null): string {
  if (raw === undefined || raw === null) return "";
  const s = Array.isArray(raw) ? raw.join("/") : raw;
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/* ── Text cleaning ───────────────────────────────────────────────────────── */

const BIDI = /[‎‏؜‪-‮⁦-⁩]/g;

/** A link or a bare domain: what may never reach <head>, JSON-LD or the shell. */
const LINK_OR_DOMAIN = /https?:\/\/|www\.|(?<![\p{L}\p{N}@])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:sa|com|net|org|gov|edu|int|info|io)(?![a-z0-9])/iu;

/** `text` without links: a markdown link reads as its text, a bare URL or domain goes. */
export function removeLinks(text: string): string {
  return String(text ?? "")
    .replace(BIDI, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<\s*(?:https?:\/\/|www\.)[^>]*>/gi, "")
    .replace(/(?:https?:\/\/|www\.)[^\s)\]»"'،]*/gi, "")
    .replace(/(?<![\p{L}\p{N}@])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:sa|com|net|org|gov|edu|int|info|io)(?![a-z0-9])(?:\/[^\s)\]»"'،]*)?/giu, "")
    .replace(/\(\s*\)/g, "");
}

/** Markdown / HTML to one plain line. */
export function plainText(text: string): string {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/^[ \t]*#{1,6}[ \t]*/gm, "")
    .replace(/^[ \t]*>[ \t]?/gm, "")
    .replace(/^[ \t]*[-*•+][ \t]+/gm, "")
    .replace(/^[ \t]*:?-{3,}:?[ \t]*$/gm, "")
    .replace(/\*+|__|`+/g, "")
    .replace(/\|/g, " ")
    .replace(/[ \t]*\n+[ \t]*/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Cut at a word boundary to at most `max` characters, with «…» when cut. */
export function cutAtWord(text: string, max: number = DESCRIPTION_MAX): string {
  const s = text.trim();
  if (s.length <= max) return s;
  let cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  if (space > max * 0.6) cut = cut.slice(0, space);
  return `${cut.replace(/[\s،؛:,;.\-–—(«]+$/u, "")}…`;
}

/** A trailing brand («- نظامي | Nezamy», «| نظامي», «— Nezamy»), however often it repeats. */
const BRAND_SUFFIX = /(?:\s*[|\-–—:]\s*(?:منصة\s+)?(?:نظامي|Nezamy)(?=\s*(?:[|\-–—:]|$)))+\s*$/iu;

export function stripBrandSuffix(title: string): string {
  return String(title ?? "").replace(BRAND_SUFFIX, "").trim();
}

/** True when public text still carries a decree number, a date or a link. */
export function publicTextLeaks(text: string): boolean {
  return summaryLeaksOfficialRefs(text) || LINK_OR_DOMAIN.test(text.replace(BIDI, ""));
}

/**
 * Owner ٢٥٥ (batch seo2): the check for a document's NAME only — a link, a
 * bare domain or a tag. A name may carry its instrument's number and date
 * («قرار مجلس الوزراء رقم (433) وتاريخ 24/05/1398ه — …»); every other public
 * text still goes through publicTextLeaks, unchanged.
 */
export function publicTitleLeaks(text: string): boolean {
  const s = String(text ?? "").replace(BIDI, "");
  return LINK_OR_DOMAIN.test(s) || /<\/?[a-z][^>]*>/i.test(s);
}

/** The موجز as a guest may read it (٣١٩ + ٣١٨), one plain line, uncut. */
export function guestPlainText(raw: string | null | undefined): string {
  // Links first: a URL's digits must not be read as a date by the stripper.
  const stripped = summaryForViewer(removeLinks(String(raw ?? "")), false);
  // A heading is the block's label («## 📝 موجز النظام»), not its text.
  const body = stripped.replace(/^[ \t]*#{1,6}[^\n]*$/gm, "").replace(/<summary>[\s\S]*?<\/summary>/gi, "");
  return plainText(removeLinks(body))
    .replace(/[\p{Extended_Pictographic}️]/gu, "")
    // «… لعام ١٤٤٣هـ — …» once the year is gone: no «لعام» left waiting for it.
    .replace(/\s+(?:لعام|عام|سنة)(?=\s*(?:[—–\-،,.؛:]|$))/gu, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** A boundary after a word: a space, punctuation or the end. */
const AFTER = String.raw`(?=[\s،؛:,;.\-–—)»]|$)`;
const GLUED_DATE_WORD = new RegExp(String.raw`(?<=\p{L})[وب]تاريخ` + AFTER, "gu");
const DATE_WORD_ANYWHERE = new RegExp(String.raw`(?:^|\s)(?:و|ب)?(?:تاريخ|بتاريخ)` + AFTER, "gu");
const DATE_WORD_BEFORE_STOP = new RegExp(String.raw`\s(?:و|ب)?(?:تاريخ|بتاريخ)(?=\s*(?:[،؛:,;.\-–—)»]|$))`, "gu");
const ORPHAN_NUMBER_WORD = new RegExp(String.raw`(?:^|\s)(?:و|ب)?رقم(?!\s*[0-9٠-٩۰-۹(])` + AFTER, "gu");
/** A lone «و» before a stop, a dash, the end or a preposition — never «٧ و ٨» or «حقوق و واجبات». */
const LONE_AND = new RegExp(String.raw`(?:^|\s)و(?=\s*(?:[،؛:,;.\-–—)»]|$)|\s+(?:من|في|على|إلى|الى|عن)(?=[\s،؛:,;.\-–—)»]|$))`, "gu");

/**
 * Batch seo1: the words a removed number or date leaves behind, in text the
 * ٣١٩ / Q101 stripper already cleaned — «قرار مجلس الوزراء وتاريخ — …»,
 * «أمر ملكيوتاريخ …», «القاعدة رقم ورقم من …», «القاعدتين و من …»,
 * «… وتعديلاتها و». It only REMOVES words: nothing it returns is a number or
 * a date the input did not already hold. In `titleMode` (a title the
 * stripper changed) a bare «وتاريخ» goes wherever it stands; elsewhere only
 * before a stop or a dash, so «منذ تاريخ صدوره» in a موجز is untouched.
 */
export function tidyStrippedText(text: string, titleMode: boolean): string {
  let s = String(text ?? "").replace(GLUED_DATE_WORD, "");
  s = titleMode ? s.replace(DATE_WORD_ANYWHERE, " ") : s.replace(DATE_WORD_BEFORE_STOP, "");
  s = s.replace(ORPHAN_NUMBER_WORD, " ").replace(LONE_AND, " ");
  return s
    .replace(/\s+([،؛:,;.)»])/g, "$1")
    .replace(/([—–])(?:\s*[—–])+/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s،؛:,;.\-–—]+/u, "")
    .replace(/[\s،؛:,;\-–—]+$/u, "")
    .trim();
}

const GENERIC_DESCRIPTION: Record<LibraryDocKind, string> = {
  law: "نص النظام في مكتبة نظامي: الأبواب والمواد وآخر تحديث تشريعي.",
  order: "نص الأمر أو القرار أو التعميم في مكتبة نظامي.",
  collection: "مجموعة أحكام ومبادئ قضائية سعودية في مكتبة نظامي.",
  book: "كتاب فقهي في مكتبة نظامي.",
};

/**
 * A meta description for a document: the first candidate that is non-empty
 * once cleaned (guestPlainText), cut to DESCRIPTION_MAX — or the kind's
 * generic line. A cleaned text that still leaks is skipped, never shipped.
 */
export function publicDescription(kind: LibraryDocKind, ...candidates: Array<string | null | undefined>): string {
  for (const raw of candidates) {
    const text = cutAtWord(tidyStrippedText(guestPlainText(raw), false));
    if (text.length >= 12 && !publicTextLeaks(text)) return text;
  }
  return GENERIC_DESCRIPTION[kind];
}

/** library.laws.status → the label a visitor reads on the law's page (src/app/laws/law-status.ts). */
export const LAW_STATUS_LABEL: Record<string, string> = {
  active: "ساري",
  partially_active: "ساري جزئياً",
  deferred_effective: "مؤجّل النفاذ",
  suspended: "موقوف السريان",
  repealed: "ملغى",
};

/** library.laws.status → schema.org legislationLegalForce, only where the status says it plainly. */
export const LAW_LEGAL_FORCE: Record<string, string> = {
  active: "https://schema.org/InForce",
  partially_active: "https://schema.org/PartiallyInForce",
  repealed: "https://schema.org/NotInForce",
};

/** «مادة واحدة», «مادتان», «٣ مواد», «٢٤٥ مادة». */
export function articleCountPhrase(count: number): string {
  if (!Number.isInteger(count) || count <= 0) return "";
  if (count === 1) return "مادة واحدة";
  if (count === 2) return "مادتان";
  const tens = count % 100;
  return tens >= 3 && tens <= 10 ? `${count} مواد` : `${count} مادة`;
}

export interface PublicFields {
  /** descriptionDocumentName(...) — the name without the number and date. */
  name: string;
  /** A law's library.laws.status. */
  status?: string | null;
  /** A law's article count (the reader's own count). */
  articleCount?: number | null;
  /** A decree's type label (ORDER_TYPE_LABEL). */
  typeLabel?: string | null;
  /** A decree's issuing body, as its reader shows it to everyone. */
  issuer?: string | null;
}

/**
 * Batch seo1: a document's own description from the public fields its page
 * already shows every visitor — the name, a law's status and article count,
 * a decree's issuing body — for when no reviewed موجز may be shown. Never a
 * number or date of the instrument (publicDescription still checks).
 */
export function publicFieldsDescription(kind: LibraryDocKind, f: PublicFields): string {
  const name = String(f.name ?? "").trim();
  if (!name) return "";
  if (kind === "law") {
    const tail: string[] = [];
    const count = articleCountPhrase(Number(f.articleCount ?? 0));
    if (count) tail.push(count);
    const status = LAW_STATUS_LABEL[String(f.status ?? "")];
    if (status) tail.push(`الحالة: ${status}`);
    tail.push("مع آخر تحديث تشريعي");
    return `نص ${name} في مكتبة نظامي: ${tail.join("، ")}.`;
  }
  if (kind === "order") {
    const issuer = plainText(removeLinks(String(f.issuer ?? "")));
    const lead = f.typeLabel && !name.startsWith(f.typeLabel) ? `${name} (${f.typeLabel})` : name;
    return issuer && !publicTextLeaks(issuer) ? `${lead}، صادر عن ${issuer}. نصّه في مكتبة نظامي.` : `${lead}: نصّه في مكتبة نظامي.`;
  }
  return "";
}

/** decrees_circulars.type → the instrument as a visitor reads it. */
export const ORDER_TYPE_LABEL: Record<string, string> = {
  royal: "مرسوم ملكي",
  cabinet: "قرار مجلس الوزراء",
  circular: "تعميم",
};

const KIND_FALLBACK_TITLE: Record<LibraryDocKind, string> = {
  law: "نظام",
  order: "أمر أو قرار",
  collection: "مجموعة أحكام قضائية",
  book: "كتاب فقهي",
};

export interface PublicTitleInput {
  title: string | null | undefined;
  /** A law's library.laws.type / a decree's decrees_circulars.type. */
  type?: string | null;
  /** An order's موجز (the viewer's copy), for the subject when the title is only the instrument, its number and date. */
  summary?: string | null;
}

/** The title without a link, a tag, markdown or a trailing brand. */
function cleanTitleBase(title: string | null | undefined): string {
  // The brand goes before plainText, which turns a table's «|» into a space.
  return stripBrandSuffix(plainText(removeLinks(stripBrandSuffix(String(title ?? "")))));
}

/**
 * A law title's leading FILE INDEX (LIVE-29-03, batch l20): one to three
 * digits («5», «05», «011») and spaces, only when an Arabic letter follows —
 * «05 نظام مزاولة المهن الهندسية» → «نظام مزاولة المهن الهندسية». Never an
 * instrument number or a date («1446/02/08 …», «م/56»), never a year
 * («2030 رؤية»: four digits), never a Latin title. The same pattern as the
 * view library.laws_hub_order (20261215_72) that orders the hub. Idempotent.
 */
const LAW_FILE_INDEX = /^\s*0?[0-9]{1,2}\s+(?=[\u0621-\u064A\u0671-\u06D3])/u;

export function stripLawFileIndex(title: string): string {
  return String(title ?? "").replace(LAW_FILE_INDEX, "");
}

/** The words of an instrument's heading: its kind, its issuer's office, «رقم» and «وتاريخ». */
const INSTRUMENT_WORDS = new Set([
  "مرسوم", "المرسوم", "أمر", "الأمر", "امر", "الامر", "قرار", "القرار", "تعميم", "التعميم", "برقية", "البرقية",
  "ملكي", "الملكي", "سام", "سامٍ", "سامي", "السامي", "مجلس", "الوزراء", "وزاري", "الوزاري", "وزير", "الوزير",
  "رقم", "برقم", "بالرقم", "ورقم", "تاريخ", "وتاريخ", "بتاريخ", "التاريخ", "الصادر", "الصادرة", "و", "هـ", "ه", "م",
]);

/**
 * True when a title names only its instrument, number and date
 * («المرسوم الملكي رقم م/44 وتاريخ 1446/02/08هـ») — no subject of its own.
 */
export function isBareInstrumentTitle(title: string): boolean {
  const words = String(title ?? "").split(/[\s،؛:,;.\-–—()«»[\]"']+/u).filter(Boolean);
  return words.every((w) => /[0-9٠-٩۰-۹]/.test(w) || INSTRUMENT_WORDS.has(w));
}

/** The generic name when nothing safe is left: the instrument's label, a law's own kind, the section's word. */
function fallbackTitle(kind: LibraryDocKind, type: string | null | undefined, typeLabel: string, leaks: (s: string) => boolean): string {
  return typeLabel || (kind === "law" && type && !leaks(String(type)) ? String(type) : KIND_FALLBACK_TITLE[kind]);
}

/**
 * The document's name as it may appear in <title>, the visible H1, hub lists
 * and JSON-LD `name` — for every viewer (owner ٢٥٥, batch seo2): the title as
 * stored, its instrument number and date included, without a link, a tag,
 * markdown or a trailing brand. A decree whose title is only its instrument,
 * number and date takes its subject from the viewer's موجز:
 * «المرسوم الملكي رقم م/44 وتاريخ 1446/02/08هـ — إنشاء الهيئة العليا لأندية
 * الفروسية» (the subject still goes through the ٣١٩ check). A collection's
 * or a book's title is its title. A law's or an order's name longer than
 * PUBLIC_TITLE_MAX is cut on a word with «…» (for every viewer: the same name
 * serves the H1). Idempotent: src/lib/seo.ts runs it again.
 */
export function publicDocumentTitle(kind: LibraryDocKind, input: PublicTitleInput): string {
  const base = cleanTitleBase(input.title);
  if (kind === "collection" || kind === "book") {
    return base || KIND_FALLBACK_TITLE[kind];
  }
  const typeLabel = kind === "order" ? ORDER_TYPE_LABEL[String(input.type ?? "")] ?? "" : "";
  // A removed link can leave a dash or a comma at the end.
  let title = base.replace(/[\s،؛:,;\-–—]+$/u, "").trim();
  // LIVE-29-03 (batch l20): a law's file index («05 ») is not part of its name.
  if (kind === "law") title = stripLawFileIndex(title);
  if (kind === "order" && isBareInstrumentTitle(title)) {
    const subject = cutAtWord(tidyStrippedText(guestPlainText(input.summary), false), 70);
    const head = title || typeLabel || KIND_FALLBACK_TITLE.order;
    title = subject && !publicTextLeaks(subject) && subject !== head ? `${head} — ${subject}` : head;
  }
  // A name, not a paragraph: at most PUBLIC_TITLE_MAX characters, cut on a word.
  title = cutAtWord(title, PUBLIC_TITLE_MAX);
  if (!title || publicTitleLeaks(title)) return fallbackTitle(kind, input.type, typeLabel, publicTitleLeaks);
  return title;
}

/**
 * The name WITHOUT the instrument's number and date (٣١٩), for text that is
 * not the title — the meta description's own line (publicFieldsDescription),
 * which publicDescription checks with publicTextLeaks. A decree's title that
 * is only its number and date («المرسوم الملكي رقم م/44 وتاريخ …») becomes
 * the instrument and its subject from the موجز: «المرسوم الملكي — إنشاء …».
 * This is batch seo1's title builder, kept as it was for the description.
 */
export function descriptionDocumentName(kind: LibraryDocKind, input: PublicTitleInput): string {
  const base = cleanTitleBase(input.title);
  if (kind === "collection" || kind === "book") {
    return base || KIND_FALLBACK_TITLE[kind];
  }
  const stripped = stripBrandSuffix(plainText(stripOfficialRefsFromSummary(kind === "law" ? stripLawFileIndex(base) : base)));
  // Batch seo1: what a removed number or date leaves behind goes too — only in
  // a title the stripper changed («قرار مجلس الوزراء وتاريخ —», «القاعدة رقم ورقم»).
  let title = (stripped !== base ? tidyStrippedText(stripped, true) : stripped)
    .replace(/(?:\s+(?:رقم|بالرقم|وتاريخ|بتاريخ|تاريخ|الصادر|الصادرة))+\s*$/u, "")
    .replace(/[\s،؛:,;\-–—]+$/u, "")
    .trim();
  const typeLabel = kind === "order" ? ORDER_TYPE_LABEL[String(input.type ?? "")] ?? "" : "";
  if (kind === "order" && (title !== base || !title)) {
    const subject = cutAtWord(tidyStrippedText(guestPlainText(input.summary), false), 70);
    const head = title || typeLabel || KIND_FALLBACK_TITLE.order;
    if (subject && !publicTextLeaks(subject) && subject !== head) title = `${head} — ${subject}`;
    else title = head;
  }
  if (!title || publicTextLeaks(title)) return fallbackTitle(kind, input.type, typeLabel, publicTextLeaks);
  return title;
}

/** «<name> | نظامي» — the brand appended once, whatever the source title carried. */
export function libraryPageTitle(name: string): string {
  const clean = stripBrandSuffix(name) || "مكتبة نظامي";
  return `${clean} | ${LIBRARY_TITLE_BRAND}`;
}

/* ── JSON-LD ─────────────────────────────────────────────────────────────── */

export interface LibraryDocSeo {
  kind: LibraryDocKind;
  /** The database id / slug, decoded. */
  id: string;
  /** publicDocumentTitle(...) — already clean. */
  name: string;
  /** publicDescription(...) — already clean. */
  description: string;
  /** The visitor's «آخر تحديث تشريعي» as YYYY-MM-DD, or null (laws only). */
  dateModified: string | null;
  /** A law's own kind («نظام», «لائحة تنفيذية») or an order's instrument label. */
  legislationType?: string | null;
  /** A book's author. */
  author?: string | null;
  /** A collection's ruling count. */
  collectionSize?: number | null;
  /** A law's library.laws.status (shown on its page to everyone) → legislationLegalForce. */
  status?: string | null;
}

/**
 * The crumbs between «الرئيسية» and the document (batch seo1: through its
 * kind's hub — /laws/orders, /laws/books — see libraryHubs.ts).
 */
export const SECTION_CRUMBS: Record<LibraryDocKind, Array<{ name: string; path: string }>> = {
  law: [{ name: "مكتبة الأنظمة", path: "/laws" }],
  order: [
    { name: "مكتبة الأنظمة", path: "/laws" },
    { name: "الأوامر والقرارات والتعاميم", path: "/laws/orders" },
  ],
  collection: [{ name: "السوابق القضائية", path: "/precedents" }],
  book: [
    { name: "مكتبة الأنظمة", path: "/laws" },
    { name: "الكتب الفقهية", path: "/laws/books" },
  ],
};

/**
 * The way back to the library from a document, as links: «الرئيسية», then its
 * kind's crumbs (SECTION_CRUMBS) — what the page prints and its BreadcrumbList.
 */
export function libraryDocCrumbs(kind: LibraryDocKind): Array<{ name: string; href: string }> {
  return [{ name: "الرئيسية", href: "/" }, ...SECTION_CRUMBS[kind].map((c) => ({ name: c.name, href: c.path }))];
}

/** A reader layout's heading for its first HTML (LibraryGuard `ssrHeading`): the public name and the crumbs. */
export function libraryDocHeading(doc: Pick<LibraryDocSeo, "kind" | "name">): { title: string; crumbs: Array<{ name: string; href: string }> } {
  return { title: doc.name, crumbs: libraryDocCrumbs(doc.kind) };
}

/** The ISO day of a law's latest legislative event (٣١٧ / ٣١٨), or null. */
export function lawDateModified(row: { latest_update?: unknown; issue_date_hijri?: unknown }): string | null {
  const iso = latestLegislativeEvent(row)?.iso ?? null;
  return iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : null;
}

/**
 * The page's JSON-LD: the document (Legislation / Collection / Book) and its
 * BreadcrumbList, in one @graph. Only the fields listed here can appear.
 */
export function buildLibraryJsonLd(doc: LibraryDocSeo): Record<string, unknown> {
  const url = libraryDocUrl(doc.kind, doc.id);
  // Owner ٢٥٥: the name may carry the instrument's number and date (publicTitleLeaks);
  // the description keeps the ٣١٩ check (publicTextLeaks).
  const name = publicTitleLeaks(doc.name) && (doc.kind === "law" || doc.kind === "order") ? KIND_FALLBACK_TITLE[doc.kind] : doc.name;
  const description = doc.description && !publicTextLeaks(doc.description) ? doc.description : "";
  const main: Record<string, unknown> = { "@id": `${url}#document`, name, url, inLanguage: "ar" };
  if (description) main.description = description;

  if (doc.kind === "law" || doc.kind === "order") {
    main["@type"] = "Legislation";
    main.legislationJurisdiction = "SA";
    const type = String(doc.legislationType ?? "").trim();
    if (type && !publicTextLeaks(type)) main.legislationType = type;
    // ٣١٨: the one date a visitor sees. Never datePublished / legislationDate.
    if (doc.kind === "law" && doc.dateModified && /^\d{4}-\d{2}-\d{2}$/.test(doc.dateModified)) {
      main.dateModified = doc.dateModified;
    }
    // Batch seo1: the status every visitor reads on the page (٣٢٠).
    const force = doc.kind === "law" ? LAW_LEGAL_FORCE[String(doc.status ?? "")] : undefined;
    if (force) main.legislationLegalForce = force;
    main.isPartOf = { "@type": "CollectionPage", "@id": `${SITE_URL}${doc.kind === "order" ? "/laws/orders" : "/laws"}` };
  } else if (doc.kind === "collection") {
    main["@type"] = "Collection";
    if (typeof doc.collectionSize === "number" && doc.collectionSize > 0) main.collectionSize = doc.collectionSize;
    main.isPartOf = { "@type": "CollectionPage", "@id": `${SITE_URL}/precedents` };
  } else {
    main["@type"] = "Book";
    main.bookFormat = "https://schema.org/EBook";
    const author = plainText(removeLinks(String(doc.author ?? "")));
    if (author && !LINK_OR_DOMAIN.test(author)) main.author = { "@type": "Person", name: author };
    main.isPartOf = { "@type": "CollectionPage", "@id": `${SITE_URL}/laws/books` };
  }

  const crumbs = [
    { name: "الرئيسية", item: `${SITE_URL}/` },
    ...SECTION_CRUMBS[doc.kind].map((c) => ({ name: c.name, item: `${SITE_URL}${c.path}` })),
    { name, item: url },
  ];
  const breadcrumb = {
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.item })),
  };
  return { "@context": "https://schema.org", "@graph": [main, breadcrumb] };
}

/**
 * JSON for a <script type="application/ld+json">: `<`, `>` and `&` escaped so
 * no value can close the script («</script>»), and U+2028 / U+2029 too.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(new RegExp(String.fromCharCode(0x2028), "g"), "\\u2028")
    .replace(new RegExp(String.fromCharCode(0x2029), "g"), "\\u2029");
}

/* ── Sitemaps ────────────────────────────────────────────────────────────── */

/**
 * The library's segmented sitemaps — DOCUMENTS only (never the 13k articles,
 * never /precedents/judgment, a «قريباً» screen). Served by
 * src/app/library-sitemaps/sitemap.ts at /library-sitemaps/sitemap/<id>.xml
 * and listed in robots.txt (Next emits no sitemap index).
 */
export const LIBRARY_SITEMAP_IDS = ["laws", "orders", "collections", "books"] as const;
export type LibrarySitemapId = (typeof LIBRARY_SITEMAP_IDS)[number];

export const SITEMAP_KIND: Record<LibrarySitemapId, LibraryDocKind> = {
  laws: "law",
  orders: "order",
  collections: "collection",
  books: "book",
};

export function librarySitemapUrls(): string[] {
  return LIBRARY_SITEMAP_IDS.map((id) => `${SITE_URL}/library-sitemaps/sitemap/${id}.xml`);
}

/**
 * One sitemap row (batch seo1): the URL and, when known, the day the PAGE
 * last changed — the row's updated_at — never a law's legal date and never
 * "now". No changeFrequency / priority: search engines ignore both.
 */
export interface LibrarySitemapEntry {
  url: string;
  lastModified?: string;
}

/**
 * The ISO day (YYYY-MM-DD) of a row's updated_at (a timestamptz string such
 * as «2026-10-15T09:12:44.12+00:00»), or null when it does not read.
 */
export function rowUpdatedDay(updatedAt: unknown): string | null {
  if (typeof updatedAt !== "string") return null;
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ]|$)/.exec(updatedAt.trim());
  if (!m) return null;
  const t = Date.parse(`${m[1]}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === m[1] ? m[1] : null;
}

/** One sitemap row: the URL encoded once, lastModified only from a real ISO day. */
export function librarySitemapEntry(kind: LibraryDocKind, id: string, lastModified?: string | null): LibrarySitemapEntry | null {
  const clean = String(id ?? "").trim();
  if (!clean) return null;
  const entry: LibrarySitemapEntry = { url: libraryDocUrl(kind, clean) };
  if (lastModified && /^\d{4}-\d{2}-\d{2}$/.test(lastModified)) entry.lastModified = lastModified;
  return entry;
}
