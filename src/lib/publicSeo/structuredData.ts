/**
 * structuredData.ts — the site's own JSON-LD (owner message 18 Nov, items
 * 4.4–4.6; SEO audit ع1, ع5, م3): FAQPage for /faq, the Organization of the
 * home page, and the founder campaign's Product + Offer for /founder.
 *
 * Every builder returns a plain object; the pages print it with
 * serializeJsonLd (escapes `<`, so no text can close the <script>). The
 * library documents keep their own builder (src/lib/library/libraryMetadata.ts).
 *
 * Pure: relative imports only, so `node --test` loads it.
 */

import { quote } from "../payments/catalog.ts";
import { FOUNDER_PLAN_ID } from "../membership/founderPlan.ts";
import {
  COMMERCIAL_REGISTRATION_NUMBER,
  FOUNDING_YEAR,
  LEGAL_IDENTITY_AR,
  LEGAL_NAME_AR,
  VAT_NUMBER,
} from "../../constants/legalIdentity.ts";

export { serializeJsonLd } from "../library/libraryMetadata.ts";

export const SITE_URL = "https://nezamy.sa";

/* ── FAQPage ─────────────────────────────────────────────────────────────── */

export interface FaqPair {
  question: string;
  answer: string;
}

/**
 * FAQPage from the very pairs the page shows (Google: the marked-up answers
 * must be visible on the page). Empty pairs are dropped; no pairs → null.
 */
export function buildFaqPageJsonLd(pairs: readonly FaqPair[], pageUrl: string): Record<string, unknown> | null {
  const items = pairs
    .map((p) => ({ q: String(p.question ?? "").trim(), a: String(p.answer ?? "").trim() }))
    .filter((p) => p.q && p.a);
  if (items.length === 0) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    url: pageUrl,
    inLanguage: "ar",
    mainEntity: items.map((p) => ({
      "@type": "Question",
      name: p.q,
      acceptedAnswer: { "@type": "Answer", text: p.a },
    })),
  };
}

/* ── Organization ────────────────────────────────────────────────────────── */

/**
 * The licence fields (audit ع5, owner item 4.5; admin settings since batch l9,
 * platformRegistry.ts). EMPTY until the licence number is set — an empty field
 * is left out of the JSON-LD, never printed as "".
 *
 * The legal name, commercial registration and VAT number are fixed by owner
 * decision ٢٥٧ and printed always, from ONE source:
 * src/constants/legalIdentity.ts («شركة نيزامي للمحاماة والاستشارات
 * القانونية» — the registered spelling, not «نظامي للمحاماة»).
 */
export const ORGANIZATION_REGISTRY: Readonly<{
  licence: string;
  licenceIssuer: string;
}> = Object.freeze({
  licence: "",
  licenceIssuer: "",
});

/** Public contact details, as /contact prints them. */
const ORGANIZATION_CONTACT = Object.freeze({
  telephone: "+966560655552",
  email: "support@nezamy.sa",
  address: {
    "@type": "PostalAddress",
    streetAddress: "بطحاء قريش",
    addressLocality: "مكة المكرمة",
    postalCode: "24362",
    addressCountry: "SA",
  },
  // No sameAs here (owner ٢٥٨, batch seo3): the official accounts are an
  // admin setting (officialProfiles.ts), printed by the home page under this
  // @id only once the admin switches an account on.
});

export function buildOrganizationJsonLd(
  registry: typeof ORGANIZATION_REGISTRY = ORGANIZATION_REGISTRY,
): Record<string, unknown> {
  const clean = (v: string) => String(v ?? "").trim();
  const identifier: Array<Record<string, unknown>> = [
    {
      "@type": "PropertyValue",
      propertyID: "السجل التجاري",
      name: "Commercial Registration",
      value: COMMERCIAL_REGISTRATION_NUMBER,
    },
  ];
  if (clean(registry.licence)) {
    identifier.push({
      "@type": "PropertyValue",
      propertyID: clean(registry.licenceIssuer) ? `ترخيص ${clean(registry.licenceIssuer)}` : "الترخيص",
      name: "Licence",
      value: clean(registry.licence),
    });
  }
  return {
    "@context": "https://schema.org",
    // An Organization (the type kept since Q27; ٢٥٧ asks for the legal name,
    // not for a change of type).
    "@type": "Organization",
    "@id": `${SITE_URL}/#organization`,
    name: "نظامي",
    alternateName: "Nezamy",
    legalName: LEGAL_NAME_AR,
    // The VAT registration number (not the taxpayer number): vatID only.
    vatID: VAT_NUMBER,
    // Owner ٢٦٧: founded in 2026 (src/constants/legalIdentity.ts).
    foundingDate: String(FOUNDING_YEAR),
    url: SITE_URL,
    logo: `${SITE_URL}/logo.png`,
    description: LEGAL_IDENTITY_AR,
    areaServed: "SA",
    knowsLanguage: ["ar", "en"],
    telephone: ORGANIZATION_CONTACT.telephone,
    email: ORGANIZATION_CONTACT.email,
    address: ORGANIZATION_CONTACT.address,
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer support",
      telephone: ORGANIZATION_CONTACT.telephone,
      email: ORGANIZATION_CONTACT.email,
      availableLanguage: ["ar", "en"],
      areaServed: "SA",
    },
    identifier,
  };
}

/* ── /blog and its category pages: CollectionPage + BreadcrumbList ─────── */

export interface BlogListPage {
  /** The page's own heading (its <h1>). */
  name: string;
  description: string;
  /** Site path, e.g. "/blog" or "/blog/category/labor". */
  path: string;
  /** Set on a category page: its label (the crumb after «المدونة القانونية»). */
  categoryLabel?: string;
  /** The category page's own path, when `path` is one of its numbered pages. */
  categoryPath?: string;
}

/**
 * Owner package 25-Nov (annex 09 GSC-02): /blog printed no structured data at
 * all. A CollectionPage of the site's Blog, published by the home page's
 * Organization (its @id), with the breadcrumb الرئيسية › المدونة القانونية
 * (› the category). Only what the page itself shows: no article list (each
 * article carries its own Article JSON-LD), no counts.
 */
export function buildBlogListJsonLd(page: BlogListPage): Record<string, unknown> {
  const url = `${SITE_URL}${page.path}`;
  const crumbs: Array<{ name: string; item: string }> = [
    { name: "الرئيسية", item: `${SITE_URL}/` },
    { name: "المدونة القانونية", item: `${SITE_URL}/blog` },
  ];
  if (page.categoryLabel) {
    crumbs.push({ name: page.categoryLabel, item: page.categoryPath ? `${SITE_URL}${page.categoryPath}` : url });
  }
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": `${url}#page`,
        url,
        name: page.name,
        description: page.description,
        inLanguage: "ar",
        isPartOf: { "@type": "Blog", "@id": `${SITE_URL}/blog#blog`, name: "المدونة القانونية — نظامي", url: `${SITE_URL}/blog` },
        publisher: { "@id": `${SITE_URL}/#organization` },
        breadcrumb: { "@id": `${url}#breadcrumb` },
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${url}#breadcrumb`,
        itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.item })),
      },
    ],
  };
}

/* ── /blog/<slug>: BlogPosting (+ one FAQPage) + BreadcrumbList ──────── */

export interface BlogPostingInput {
  /** The article's canonical address (src/app/blog/_articleUrl.ts). */
  url: string;
  title: string;
  description?: string | null;
  cover?: string | null;
  published_at?: string | null;
  date_modified?: string | null;
  /**
   * The row's own author_name. Empty / missing: the platform wrote it, so the
   * author is the site's Organization (never a Person named after the team).
   */
  authorName?: string | null;
  /** The row's own author_credentials, printed as is (or nothing). */
  authorCredentials?: string | null;
  /**
   * The writer's profile on this site (src/constants/authors.ts, owner ٢٦٠):
   * his page, the Person node's @id, his English name and his own site.
   * Only for a writer who has a profile; never a stored address.
   */
  authorProfile?: { id: string; url: string; alternateName?: string; sameAs?: readonly string[] } | null;
  /** A reviewer's name (reviewerDisplayName — a person, never the team's label), or nothing. */
  reviewerName?: string | null;
  aeo_pairs?: readonly FaqPair[] | null;
  /** The category's label — never a `sec_*` code. */
  categoryLabel?: string | null;
  /** Its page, /blog/category/<slug>, when it has one. */
  categorySlug?: string | null;
}

/**
 * The JSON-LD blocks of one article (batch seo1; audit SCH-H1/H2/H3, S-12):
 *  - always a BlogPosting, whatever the row's `schema_type` says (the corpus
 *    stores FAQPage, HowTo, LegalArticle, LegalService, Legislation… there,
 *    and a FAQPage main entity is no article at all);
 *  - at most one FAQPage, from the row's own question/answer pairs;
 *  - the breadcrumb الرئيسية › المدونة القانونية › the category (only when
 *    it has a page, so every crumb but the last has an address) › the article.
 * The author is a name and the credentials text; a writer with a profile on
 * the site (owner ٢٦٠) also gets its @id, page and sameAs — no other
 * writer gets an address. A named reviewer goes on the WebPage as
 * `reviewedBy` (a WebPage property in schema.org, not an article one).
 */
export function buildBlogPostingJsonLd(a: BlogPostingInput): Record<string, unknown>[] {
  const url = a.url;
  const categoryLabel = (a.categoryLabel ?? "").trim();
  const categorySlug = (a.categorySlug ?? "").trim();
  const credentials = (a.authorCredentials ?? "").trim();
  const authorName = (a.authorName ?? "").trim();
  const profile = authorName ? a.authorProfile ?? null : null;
  const reviewerName = (a.reviewerName ?? "").trim();
  const posting: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    "@id": `${url}#article`,
    url,
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": url,
      ...(reviewerName ? { reviewedBy: { "@type": "Person", name: reviewerName } } : {}),
    },
    headline: a.title,
    ...(a.description ? { description: a.description } : {}),
    ...(a.cover ? { image: [a.cover] } : {}),
    ...(a.published_at ? { datePublished: a.published_at } : {}),
    ...(a.date_modified || a.published_at ? { dateModified: a.date_modified || a.published_at } : {}),
    inLanguage: "ar",
    ...(categoryLabel ? { articleSection: categoryLabel } : {}),
    isPartOf: { "@type": "Blog", "@id": `${SITE_URL}/blog#blog`, name: "المدونة القانونية — نظامي", url: `${SITE_URL}/blog` },
    author: authorName
      ? {
          "@type": "Person",
          ...(profile ? { "@id": profile.id } : {}),
          name: authorName,
          ...(profile?.alternateName ? { alternateName: profile.alternateName } : {}),
          ...(credentials ? { description: credentials } : {}),
          ...(profile ? { url: profile.url } : {}),
          ...(profile?.sameAs?.length ? { sameAs: [...profile.sameAs] } : {}),
        }
      : { "@type": "Organization", "@id": `${SITE_URL}/#organization`, name: "نظامي", url: SITE_URL },
    publisher: {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: "نظامي",
      url: SITE_URL,
      logo: { "@type": "ImageObject", url: `${SITE_URL}/logo.png` },
    },
  };

  const blocks: Record<string, unknown>[] = [posting];

  const pairs = Array.isArray(a.aeo_pairs) ? a.aeo_pairs.filter((p) => p && typeof p === "object") : [];
  const faq = buildFaqPageJsonLd(pairs, url);
  if (faq) blocks.push(faq);

  const crumbs: Array<{ name: string; item: string }> = [
    { name: "الرئيسية", item: `${SITE_URL}/` },
    { name: "المدونة القانونية", item: `${SITE_URL}/blog` },
  ];
  if (categoryLabel && categorySlug) {
    crumbs.push({ name: categoryLabel, item: `${SITE_URL}/blog/category/${categorySlug}` });
  }
  crumbs.push({ name: a.title, item: url });
  blocks.push({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.item })),
  });

  return blocks;
}

/* ── /founder: Product + Offer ───────────────────────────────────────────── */

/** Halalas → "2996.00" (Latin digits, two decimals: audit ن5). */
export function sarFromHalalas(h: number): string {
  return (Math.round(h) / 100).toFixed(2);
}

/** "2026-12-18T00:00:00+03:00" (exclusive end) → "2026-12-17", the last day of the offer. */
export function lastDayBefore(exclusiveEndIso: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(exclusiveEndIso ?? ""));
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * The founder membership as schema.org Product with one Offer — Google reads
 * an Offer only inside a supported parent. The price is quote()'s, the same
 * price book checkout charges (2,996 SAR before VAT); null when the founder
 * item is not sold. No `availability`: the sale can be paused («البيع متوقف
 * مؤقتاً») or sold out while this HTML is cached, and InStock would then be a
 * false statement.
 */
export function buildFounderOfferJsonLd(input: {
  description: string;
  /**
   * The founder window's end read from the DB, or null. l21 fixer (review
   * L6): never a literal in code — /founder renders nothing time-dependent on
   * the server, so it passes null and the offer carries no priceValidUntil.
   */
  endsAtExclusive: string | null;
}): Record<string, unknown> | null {
  const q = quote(FOUNDER_PLAN_ID, "once");
  if (!q.ok) return null;
  const url = `${SITE_URL}/founder`;
  const price = sarFromHalalas(q.netHalalas);
  const validUntil = input.endsAtExclusive ? lastDayBefore(input.endsAtExclusive) : null;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: "باقة المحامي المؤسس",
    description: input.description,
    url,
    brand: { "@type": "Brand", name: "نظامي" },
    offers: {
      "@type": "Offer",
      url,
      price,
      priceCurrency: "SAR",
      ...(validUntil ? { priceValidUntil: validUntil } : {}),
      priceSpecification: {
        "@type": "UnitPriceSpecification",
        price,
        priceCurrency: "SAR",
        valueAddedTaxIncluded: false,
      },
      seller: { "@type": "Organization", "@id": `${SITE_URL}/#organization`, name: "نظامي" },
    },
  };
}

/** The Riyadh calendar day (UTC+3, no DST) of an instant, «YYYY-MM-DD»; null for a bad input. */
export function riyadhDay(iso: string): string | null {
  const ms = Date.parse(String(iso ?? ""));
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + 3 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * l21 (owner v4.5, «07_استقاء…» §1 item ٦): the LAWYER30 library offer on
 * /laws-offer as schema.org Product + Offer — the monthly library plan
 * (lib-m1) at 0.00 SAR with the coupon, its list price from the same price
 * book checkout charges, valid to the campaign's last Riyadh day (the
 * campaign row's ends_at). null when the book does not sell lib-m1 or the
 * end is unreadable. No `availability`, as the founder offer.
 */
/** l24 (owner replies 1–2 Dec 2026, item ١١ place ٧): the owner's words exactly; the price stays "0.00". */
export const LIBRARY_OFFER_JSONLD_NAME = "عرض المكتبة القانونية والمذكرة المجانية — للمحامي المرخّص (٠ ر.س)";

/**
 * l28 (Track O): in the paid stages the page passes `paid` — the stage's net
 * price from the book (catalog.quoteLawsOffer) and the stage's name — and the
 * offer carries that price, no coupon; `endsAt` is the stage's end (paid150)
 * or null (paid300: no priceValidUntil). Ends are EXCLUSIVE (the l28 setter
 * stores 20 Dec 00:00 Riyadh): the day named is that of ends_at − 1 ms, so a
 * «23:59:59» end keeps its day and a midnight end names the day before.
 */
export function buildLibraryOfferJsonLd(input: {
  description: string;
  /** The free stages' coupon; the paid stages name none. */
  couponCode?: string;
  endsAt: string | null;
  paid?: { netHalalas: number; nameAr: string } | null;
}): Record<string, unknown> | null {
  const q = quote("lib-m1", "once");
  if (!q.ok) return null;
  const endMs = typeof input.endsAt === "string" ? Date.parse(input.endsAt) : Number.NaN;
  const validUntil = Number.isFinite(endMs) ? riyadhDay(new Date(endMs - 1).toISOString()) : null;
  const paid = input.paid ?? null;
  if (!validUntil && !paid) return null;
  if (paid && !(Number.isSafeInteger(paid.netHalalas) && paid.netHalalas > 0)) return null;
  const price = paid ? sarFromHalalas(paid.netHalalas) : "0.00";
  const url = `${SITE_URL}/laws-offer`;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: paid ? paid.nameAr : LIBRARY_OFFER_JSONLD_NAME,
    description: input.description,
    url,
    brand: { "@type": "Brand", name: "نظامي" },
    offers: {
      "@type": "Offer",
      url,
      price,
      priceCurrency: "SAR",
      ...(validUntil ? { priceValidUntil: validUntil } : {}),
      description: paid
        ? "دفعة واحدة للمحامي المرخّص بعد توثيق رخصته، دون تجديد تلقائي"
        : input.couponCode
          ? `بكوبون ${input.couponCode} للمحامي المرخّص بعد توثيق رخصته`
          : "للمحامي المرخّص بعد توثيق رخصته",
      priceSpecification: [
        { "@type": "UnitPriceSpecification", price, priceCurrency: "SAR", valueAddedTaxIncluded: false },
        {
          "@type": "UnitPriceSpecification",
          priceType: "https://schema.org/ListPrice",
          price: sarFromHalalas(q.netHalalas),
          priceCurrency: "SAR",
          valueAddedTaxIncluded: false,
        },
      ],
      seller: { "@type": "Organization", "@id": `${SITE_URL}/#organization`, name: "نظامي" },
    },
  };
}
