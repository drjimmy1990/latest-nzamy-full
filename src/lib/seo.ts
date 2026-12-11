import type { Metadata } from "next";
import {
  libraryDocPath,
  libraryPageTitle,
  publicDescription,
  publicDocumentTitle,
  type LibraryDocKind,
} from "./library/libraryMetadata.ts";

export const BASE_URL = "https://nezamy.sa";
/** The brand in a page title and og:site_name: the Arabic name (owner Q128: «نظامي» in Arabic, «Nezamy» in English). */
export const SITE_NAME = "نظامي";
export const DEFAULT_OG = `${BASE_URL}/og-image.png`;
/** public/og-image.png is the owner's 1200×630 picture (L-01, owner package 12-10; seo.test.ts reads the file). */
export const DEFAULT_OG_SIZE = { width: 1200, height: 630 } as const;

interface SeoOptions {
  titleAr: string;
  /** Kept for the callers that still pass it; not printed (the pages are Arabic, lang="ar"). */
  titleEn?: string;
  descriptionAr: string;
  /** Kept for the callers that still pass it; not printed. */
  descriptionEn?: string;
  path: string;
  keywords?: string[];
  noIndex?: boolean;
}

/**
 * «<titleAr> | نظامي» — the one title format of the site (the library pages'
 * libraryPageTitle and the home page already read so). Built here, not by a
 * root `title.template`: a template would wrap every child title a second
 * time, the library's «… | نظامي» included. The brand is not added when the
 * Arabic title already names it as a word of its own («شركاء نظامي»,
 * «نظامي ERP …», «… في مكتبة نظامي», «… | نظامي»); a word that only
 * contains it («النظامي», «بنظامي») still gets it.
 */
const BRAND_WORD = /(?<![\p{L}\p{M}\p{N}])نظامي(?![\p{L}\p{M}\p{N}])/u;

export function pageTitle(titleAr: string): string {
  const t = titleAr.trim();
  return BRAND_WORD.test(t) ? t : `${t} | ${SITE_NAME}`;
}

/**
 * The <head> of a public page: Arabic title and description only. The English
 * halves the callers pass (titleEn / descriptionEn) used to be joined with «|»
 * — «عربي | English - نظامي | Nezamy» — and results cut the Arabic half short;
 * there is no English version of any page to describe.
 */
export function buildMetadata({
  titleAr,
  descriptionAr,
  path,
  keywords = [],
  noIndex = false,
}: SeoOptions): Metadata {
  const title = pageTitle(titleAr);
  const description = descriptionAr.trim();
  const url = `${BASE_URL}${path}`;

  return {
    title,
    description,
    keywords: [
      "محامي سعودي",
      "استشارة قانونية",
      "نظامي",
      "منصة قانونية",
      ...keywords,
    ],
    alternates: { canonical: url },
    robots: noIndex
      ? { index: false, follow: false }
      : { index: true, follow: true },
    openGraph: {
      title,
      description,
      url,
      siteName: SITE_NAME,
      locale: "ar_SA",
      type: "website",
      images: [{ url: DEFAULT_OG, ...DEFAULT_OG_SIZE, alt: titleAr }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [DEFAULT_OG],
    },
  };
}

/**
 * og:* and twitter:* for a page that keeps its own hand-written title and
 * description (L-02, owner package 12-10) — the home page. Next merges
 * metadata shallowly: a page's own openGraph replaces the root layout's
 * whole, so url, type, site name, locale and the picture are all set here,
 * and twitter repeats the same title, description and picture.
 * `path` is "" for the home page (https://nezamy.sa).
 */
export function shareMetadata({
  title,
  description,
  path,
  type = "website",
  imageAlt,
}: {
  title: string;
  description: string;
  path: string;
  type?: "website" | "article";
  imageAlt?: string;
}): Pick<Metadata, "openGraph" | "twitter"> {
  return {
    openGraph: {
      title,
      description,
      url: `${BASE_URL}${path}`,
      siteName: SITE_NAME,
      locale: "ar_SA",
      type,
      images: [{ url: DEFAULT_OG, ...DEFAULT_OG_SIZE, alt: imageAlt ?? title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [DEFAULT_OG],
    },
  };
}

/* ── Library documents (owner note ١٤, phase 1) ──────────────────────────── */

export interface LibraryMetadataInput {
  kind: LibraryDocKind;
  /** The document's id / slug, decoded (the path encodes it once). */
  id: string;
  /** Its name — cleaned again here (publicDocumentTitle is idempotent). */
  name: string;
  /** Its public موجز or description — cleaned and cut again here. */
  description: string | null | undefined;
  noIndex?: boolean;
}

/**
 * A library document's <head>: its own title and description, built as a
 * GUEST sees the document (owner answers ٣١٨ / ٣١٩), whoever asked.
 *   - title «<name> | نظامي»: the brand once — no «- نظامي | Nezamy» from
 *     buildMetadata, no brand the source title already carried (the owner's
 *     «| نظامي - نظامي»); a law's or decree's name keeps its number and
 *     date (owner ٢٥٥, publicDocumentTitle);
 *   - description: the public موجز stripped of decree numbers and issue dates
 *     (summaryForViewer(…, false)), of every link and bare domain, cut to
 *     ~160 characters — or a generic line when nothing safe is left;
 *   - og-image.png kept (a child openGraph/twitter replaces the root's whole,
 *     so the image is set here explicitly);
 *   - no URL other than the page's own canonical on nezamy.sa.
 */
export function buildLibraryMetadata({ kind, id, name, description, noIndex = false }: LibraryMetadataInput): Metadata {
  const docName = publicDocumentTitle(kind, { title: name });
  const title = libraryPageTitle(docName);
  const desc = publicDescription(kind, description);
  const url = `${BASE_URL}${libraryDocPath(kind, id)}`;
  return {
    title,
    description: desc,
    alternates: { canonical: url },
    robots: noIndex ? { index: false, follow: false } : { index: true, follow: true },
    openGraph: {
      title,
      description: desc,
      url,
      siteName: "نظامي",
      locale: "ar_SA",
      type: "article",
      images: [{ url: DEFAULT_OG, ...DEFAULT_OG_SIZE, alt: docName }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description: desc,
      images: [DEFAULT_OG],
    },
  };
}

const LIBRARY_SECTION_TITLE: Record<LibraryDocKind, string> = {
  law: "مكتبة الأنظمة والتشريعات السعودية",
  order: "الأوامر والقرارات والتعاميم",
  collection: "السوابق القضائية",
  book: "الكتب الفقهية",
};

/**
 * The <head> of a library page whose document could not be shown: closed
 * library or no such document (noIndex), or a failed read (indexable — a
 * passing outage must not de-index a real page). No database value in it.
 *
 * The canonical is set either way, so the section layout's own (/laws,
 * /precedents) is never inherited: the document's URL when `id` is given (a
 * failed read of a real page), none otherwise.
 */
export function buildLibraryFallbackMetadata(kind: LibraryDocKind, { noIndex, id }: { noIndex: boolean; id?: string }): Metadata {
  const title = libraryPageTitle(LIBRARY_SECTION_TITLE[kind]);
  const description = publicDescription(kind);
  return {
    title,
    description,
    alternates: { canonical: id ? `${BASE_URL}${libraryDocPath(kind, id)}` : null },
    robots: noIndex ? { index: false, follow: false } : { index: true, follow: true },
    openGraph: {
      title,
      description,
      siteName: "نظامي",
      locale: "ar_SA",
      type: "website",
      images: [{ url: DEFAULT_OG, ...DEFAULT_OG_SIZE, alt: title }],
    },
    twitter: { card: "summary_large_image", title, description, images: [DEFAULT_OG] },
  };
}
