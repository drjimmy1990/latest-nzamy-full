/**
 * serviceSchema.ts — Service (+ Offer) and BreadcrumbList JSON-LD for a
 * /services page (batch seo1, meta row; audit schema M3). Name and
 * description are the page's own <head> (servicePages.ts); offers come from
 * the price data the page's cards read (built in siteSchema.ts / the page).
 *
 * Who delivers: a lawyer's service is arranged by نظامي — `broker`, never
 * `provider` (owner Q27: نظامي is not a law firm; NO_DIRECT_CONSULTATION_AR).
 * Only نظامي's own software (tools for lawyers) names it `provider`.
 *
 * Light on purpose — it imports servicePages.ts only — because the three
 * service pages that have sub-pages (/services/business, /corporate,
 * /lawyers) print it from the client page itself: their layout wraps the
 * sub-pages too.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */

import { SERVICE_PAGES } from "./servicePages.ts";

const SITE_URL = "https://nezamy.sa";
export const ORGANIZATION_ID = `${SITE_URL}/#organization`;

type Node = Record<string, unknown>;

export interface OfferNode extends Node {
  "@type": "Offer";
  name: string;
  priceCurrency: "SAR";
}

/* ── Breadcrumbs ────────────────────────────────────────────────────────── */

export interface Crumb {
  name: string;
  /** Site path, e.g. "/services/labor". */
  path: string;
}

export function buildBreadcrumbNode(crumbs: readonly Crumb[], pageUrl: string): Node {
  return {
    "@type": "BreadcrumbList",
    "@id": `${pageUrl}#breadcrumb`,
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: c.path === "/" ? `${SITE_URL}/` : `${SITE_URL}${c.path}`,
    })),
  };
}

const SERVICES_HUB: Crumb = { name: "الخدمات القانونية", path: "/services" };
export const HOME_CRUMB: Crumb = { name: "الرئيسية", path: "/" };

/** الرئيسية › الخدمات القانونية › (its parent service page) › the page — names from servicePages.ts. */
export function serviceCrumbs(path: string): Crumb[] {
  const crumbs: Crumb[] = [HOME_CRUMB, SERVICES_HUB];
  const parts = path.split("/").filter(Boolean); // ["services", "business", "trademark"]
  for (let i = 2; i <= parts.length; i++) {
    const p = `/${parts.slice(0, i).join("/")}`;
    const entry = SERVICE_PAGES[p];
    if (entry) crumbs.push({ name: entry.titleAr, path: p });
  }
  return crumbs;
}

/* ── A /services page ───────────────────────────────────────────────────── */

/** نظامي's own software: the only services it `provide`s itself. */
const PLATFORM_SERVICES: readonly string[] = ["/services/lawyers"];

export interface ServicePageSchemaInput {
  path: string;
  offers?: ReadonlyArray<OfferNode | null>;
}

/**
 * Service + BreadcrumbList for a /services page, its name and description
 * from servicePages.ts (the page's own <title> / description). null for a
 * path with no entry there (the /services hub has its own head) and for a
 * noindex page (the vault).
 */
export function buildServicePageJsonLd({ path, offers = [] }: ServicePageSchemaInput): Node | null {
  const entry = SERVICE_PAGES[path];
  if (!entry || entry.noIndex) return null;
  const url = `${SITE_URL}${path}`;
  const priced = offers.filter((o): o is OfferNode => o !== null);
  const party = PLATFORM_SERVICES.includes(path) ? "provider" : "broker";
  const graph: Node[] = [
    {
      "@type": "Service",
      "@id": `${url}#service`,
      name: entry.titleAr,
      serviceType: entry.titleAr,
      description: entry.descriptionAr,
      url,
      areaServed: { "@type": "Country", name: "المملكة العربية السعودية" },
      [party]: { "@id": ORGANIZATION_ID },
      ...(priced.length ? { offers: priced } : {}),
    },
    buildBreadcrumbNode(serviceCrumbs(path), url),
  ];
  return { "@context": "https://schema.org", "@graph": graph };
}
