/**
 * libraryHubs — the library's server-rendered lists of documents (batch seo1).
 * ─────────────────────────────────────────────────────────────────────────────
 * Each kind has one hub: a list of document TITLES with links, page by page,
 * in the first HTML. Only what a guest already reads on a document's own page
 * is listed: its public name (publicDocumentTitle) and its link. Never a
 * موجز, an article, a ruling or a decree's number or date.
 *
 *   law         /laws               (page 1 under the catalogue)  /laws/page/<n>
 *   order       /laws/orders                                       /laws/orders/page/<n>
 *   collection  /precedents                                        /precedents/page/<n>
 *   book        /laws/books                                        /laws/books/page/<n>
 *
 * Page 1 lives at the hub's own path only (/x/page/1 redirects there). A page
 * past the last one is a 404. Page size is fixed (HUB_PAGE_SIZE).
 *
 * Pure: `node --test` loads it directly (relative .ts imports only).
 */

import { SITE_URL, type LibraryDocKind } from "./libraryMetadata.ts";
import { toArabicDigits } from "../services/arabicCount.ts";

/** Documents per hub page. Fixed: a visitor cannot ask for more. */
export const HUB_PAGE_SIZE = 100;

/** The highest page number a hub URL may carry (well above today's ~46). */
export const HUB_MAX_PAGE = 500;

export const HUB_KINDS: readonly LibraryDocKind[] = ["law", "order", "collection", "book"];

const HUB_ROOT: Record<LibraryDocKind, string> = {
  law: "/laws",
  order: "/laws/orders",
  collection: "/precedents",
  book: "/laws/books",
};

/** The hub's heading / name, as a visitor reads it. */
export const HUB_TITLE: Record<LibraryDocKind, string> = {
  law: "الأنظمة واللوائح",
  order: "الأوامر والقرارات والتعاميم",
  collection: "السوابق القضائية",
  book: "الكتب الفقهية",
};

/** One line under the heading. */
export const HUB_INTRO: Record<LibraryDocKind, string> = {
  // LIVE-29-03 (batch l20): the Arabic titles first, the English checklists and annexes after them.
  law: "قائمة الأنظمة واللوائح السعودية في مكتبة نظامي مرتبة أبجدياً، والقوائم والملاحق الإنجليزية في آخرها. افتح أي نظام لقراءته في القارئ.",
  order: "قائمة المراسيم والأوامر الملكية وقرارات مجلس الوزراء والتعاميم في مكتبة نظامي مرتبة أبجدياً.",
  collection: "مجموعات الأحكام والمبادئ القضائية السعودية في مكتبة نظامي مرتبة أبجدياً.",
  book: "كتب الفقه الإسلامي في مكتبة نظامي مرتبة أبجدياً.",
};

/**
 * The visible name of a hub page: «… — الصفحة ٢» from page 2 on (Arabic-Indic
 * digits in Arabic copy, as the blog prints its page numbers; the URL keeps
 * Latin digits). The heading, the <title>, the description and the JSON-LD
 * name all read it.
 */
export function hubPageName(kind: LibraryDocKind, page: number): string {
  return page > 1 ? `${HUB_TITLE[kind]} — الصفحة ${toArabicDigits(page)}` : HUB_TITLE[kind];
}

/** A page number as the hub prints it (pagination labels). */
export function hubPageLabel(page: number): string {
  return toArabicDigits(page);
}

export function hubRootPath(kind: LibraryDocKind): string {
  return HUB_ROOT[kind];
}

/**
 * The path of page `page` of a hub: page 1 is the hub itself — except the
 * laws hub, whose page 1 is /laws/page/1 since batch l21 (library delivery
 * 30-Nov §2.2ن, the owner's screenshot): /laws is the catalogue, and the long
 * list of titles left its foot for this index page (still in the sitemap).
 */
export function hubPagePath(kind: LibraryDocKind, page: number): string {
  if (kind === "law") return `${HUB_ROOT.law}/page/${Math.max(1, page)}`;
  return page <= 1 ? HUB_ROOT[kind] : `${HUB_ROOT[kind]}/page/${page}`;
}

export function hubPageUrl(kind: LibraryDocKind, page: number): string {
  return `${SITE_URL}${hubPagePath(kind, page)}`;
}

/**
 * A page number from a route segment: a plain positive integer written
 * without a sign, leading zero or anything else, up to HUB_MAX_PAGE — or null
 * (the route answers 404).
 */
export function parseHubPage(raw: string | null | undefined): number | null {
  const s = String(raw ?? "");
  if (!/^[1-9][0-9]{0,3}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= HUB_MAX_PAGE ? n : null;
}

/** How many pages `total` documents fill (at least 1: an empty hub is one empty page). */
export function hubPageCount(total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 1;
  return Math.min(HUB_MAX_PAGE, Math.ceil(total / HUB_PAGE_SIZE));
}

/** The [from, to] row range of a page (PostgREST .range, inclusive). */
export function hubRange(page: number): [number, number] {
  const from = (page - 1) * HUB_PAGE_SIZE;
  return [from, from + HUB_PAGE_SIZE - 1];
}

/**
 * The page links to print: always the first and last page, the current
 * page and two on each side; null marks a gap («…»).
 */
export function hubPageLinks(page: number, pageCount: number): Array<number | null> {
  const want = new Set<number>([1, pageCount]);
  for (let p = page - 2; p <= page + 2; p++) if (p >= 1 && p <= pageCount) want.add(p);
  const sorted = [...want].sort((a, b) => a - b);
  const out: Array<number | null> = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) out.push(null);
    out.push(sorted[i]);
  }
  return out;
}

/** One listed document. */
export interface HubItem {
  /** The reader path (libraryDocPath). */
  href: string;
  /** The public name (publicDocumentTitle). */
  name: string;
}

export interface HubPage {
  kind: LibraryDocKind;
  page: number;
  pageCount: number;
  total: number;
  items: HubItem[];
}

/**
 * The hub's JSON-LD: a CollectionPage whose ItemList holds the page's links,
 * and its BreadcrumbList. Names and links only.
 */
export function buildHubJsonLd(hub: HubPage): Record<string, unknown> {
  const url = hubPageUrl(hub.kind, hub.page);
  const name = hubPageName(hub.kind, hub.page);
  const crumbs: Array<{ name: string; item: string }> = [{ name: "الرئيسية", item: `${SITE_URL}/` }];
  if (hub.kind === "collection") {
    crumbs.push({ name: HUB_TITLE.collection, item: `${SITE_URL}${HUB_ROOT.collection}` });
  } else {
    crumbs.push({ name: "مكتبة الأنظمة", item: `${SITE_URL}/laws` });
    if (hub.kind !== "law") crumbs.push({ name: HUB_TITLE[hub.kind], item: `${SITE_URL}${HUB_ROOT[hub.kind]}` });
  }
  if (hub.page > 1 || hub.kind === "law") crumbs.push({ name, item: url });
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": url,
        url,
        name,
        inLanguage: "ar",
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: hub.items.length,
          itemListElement: hub.items.map((it, i) => ({
            "@type": "ListItem",
            position: (hub.page - 1) * HUB_PAGE_SIZE + i + 1,
            name: it.name,
            url: `${SITE_URL}${it.href}`,
          })),
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.item })),
      },
    ],
  };
}
