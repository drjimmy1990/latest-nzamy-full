/**
 * siteSchema.ts — the site-wide JSON-LD and the service / price markup (batch
 * seo1, meta row; audit schema M1–M3).
 *
 *   - buildSiteGraphJsonLd: one Organization + one WebSite, printed on every
 *     page by the root layout (SiteJsonLd). Static on purpose: no settings
 *     read, so no page changes how it is cached. The Organization facts are
 *     the home page's (buildOrganizationJsonLd with no registry fields).
 *   - buildOrganizationRegistryJsonLd: the admin-set legal name, commercial
 *     registration and licence (platform settings) for the home page only,
 *     under the same @id — the home page reads those settings already. The
 *     legal name is whatever the admin saved; nothing here changes it.
 *   - catalogOffer: an Offer from the client-service catalogue, read as the
 *     price cards read it (Service + breadcrumb: serviceSchema.ts).
 *   - buildPricingJsonLd: the plans /pricing shows a guest first, from the
 *     price book the cards read.
 *
 * Who delivers: a lawyer's service is arranged by نظامي — `broker`, never
 * `provider` (owner Q27: نظامي is not a law firm; NO_DIRECT_CONSULTATION_AR).
 * Only نظامي's own software (tools for lawyers, the AI plan) names it
 * `provider`.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */

import { buildOrganizationJsonLd, ORGANIZATION_REGISTRY, SITE_URL } from "./structuredData.ts";
import { HOME_CRUMB, ORGANIZATION_ID, buildBreadcrumbNode, type OfferNode } from "./serviceSchema.ts";
import type { ClientServiceCatalogItem } from "../../constants/clientServiceCatalog.ts";
import { getClientServiceById } from "../pricingRepository.ts";
import { resolveClientService } from "../pricing/clientPricingAudience.ts";
import { bookEntry, isOnSale, offeredBillings, offeredSar, type Billing } from "../pricing/priceBook.ts";

export { ORGANIZATION_ID };
export const WEBSITE_ID = `${SITE_URL}/#website`;

type Node = Record<string, unknown>;

/* ── Site-wide: Organization + WebSite ──────────────────────────────────── */

/** Every page: the Organization (no registry field) and the WebSite, in one @graph. */
export function buildSiteGraphJsonLd(): Node {
  const { ["@context"]: _context, ...organization } = buildOrganizationJsonLd(ORGANIZATION_REGISTRY);
  return {
    "@context": "https://schema.org",
    "@graph": [
      organization,
      {
        "@type": "WebSite",
        "@id": WEBSITE_ID,
        url: `${SITE_URL}/`,
        name: "نظامي",
        alternateName: ["Nezamy", "nezamy.sa"],
        inLanguage: "ar",
        publisher: { "@id": ORGANIZATION_ID },
      },
    ],
  };
}

/**
 * The registry half of the home page's Organization: legalName and identifier
 * exactly as buildOrganizationJsonLd(registry) prints them, under the shared
 * @id, so the facts the site-wide node already carries are not repeated.
 * null when no registry field is set.
 */
export function buildOrganizationRegistryJsonLd(
  registry: Parameters<typeof buildOrganizationJsonLd>[0],
): Node | null {
  const full = buildOrganizationJsonLd(registry);
  const extra: Node = {};
  if (full.legalName !== undefined) extra.legalName = full.legalName;
  if (full.identifier !== undefined) extra.identifier = full.identifier;
  if (Object.keys(extra).length === 0) return null;
  return { "@context": "https://schema.org", "@type": "Organization", "@id": ORGANIZATION_ID, ...extra };
}

/* ── Offers ─────────────────────────────────────────────────────────────── */


/**
 * The Offer for a client-catalogue service, read the way the price cards read
 * it (catalogPriceLabel / dualAudiencePriceLabel): a fixed price is `price`,
 * «يبدأ من» is a PriceSpecification with `minPrice`. null when the catalogue
 * states no amount (the card then says «يُحدَّد بعد المراجعة» — no Offer).
 * `audience: "corporate"` reads the business variant, and only when one exists.
 */
export function catalogOffer(
  serviceId: string,
  catalog: ClientServiceCatalogItem[],
  name: string,
  pageUrl: string,
  audience: "individual" | "corporate" = "individual",
): OfferNode | null {
  let service: ClientServiceCatalogItem;
  if (audience === "corporate") {
    const resolved = resolveClientService(serviceId, "corporate", catalog);
    if (resolved.priceAudience !== "corporate") return null;
    service = resolved;
  } else {
    service = getClientServiceById(serviceId, catalog);
  }
  if (service.serviceId !== serviceId) return null;
  if (!(service.basePrice > 0)) return null;
  const base = { "@type": "Offer" as const, name, priceCurrency: "SAR" as const, url: pageUrl };
  if (service.priceMode === "fixed") return { ...base, price: String(service.basePrice) };
  if (service.priceMode === "starting_from") {
    return {
      ...base,
      priceSpecification: { "@type": "PriceSpecification", minPrice: service.basePrice, priceCurrency: "SAR" },
    };
  }
  return null;
}

/* ── /pricing ───────────────────────────────────────────────────────────── */

/**
 * The cards /pricing draws for a guest before any tab is picked (the
 * individuals family, pricing.individuals.ts) that the price book sells:
 * pricingSchema.test.ts holds this list against that file.
 */
export const PRICING_GUEST_BOOK_CARDS: readonly string[] = ["ind-ai", "topup-100", "topup-250"];

const BILLING_DURATION: Readonly<Record<Exclude<Billing, "once">, string>> = {
  monthly: "P1M",
  quarterly: "P3M",
  semiannual: "P6M",
  yearly: "P1Y",
};

const BILLING_NAME_AR: Readonly<Record<Billing, string>> = {
  monthly: "شهري",
  quarterly: "ربع سنوي",
  semiannual: "نصف سنوي",
  yearly: "سنوي",
  once: "مرة واحدة",
};

/**
 * The Offers of one price-book entry: one per billing the book sells today
 * (the listed price before any launch discount — the price a page's first
 * HTML prints; a launch price is read per request and shown beside it).
 * [] for an entry that is unknown, retired or coming soon.
 */
export function bookOffers(id: string, url: string, billings?: readonly Billing[]): OfferNode[] {
  const entry = bookEntry(id);
  if (!entry || !isOnSale(entry)) return [];
  const offers: OfferNode[] = [];
  for (const billing of offeredBillings(entry)) {
    if (billings && !billings.includes(billing)) continue;
    const sar = offeredSar(entry, billing);
    if (sar === null || !(sar > 0)) continue;
    offers.push({
      "@type": "Offer",
      name: `${entry.labelAr} — ${BILLING_NAME_AR[billing]}`,
      price: String(sar),
      priceCurrency: "SAR",
      url,
      ...(billing === "once"
        ? {}
        : {
            priceSpecification: {
              "@type": "UnitPriceSpecification",
              price: sar,
              priceCurrency: "SAR",
              billingDuration: BILLING_DURATION[billing],
            },
          }),
    });
  }
  return offers;
}

/** One Service per sold card, with bookOffers; nothing for a card the book does not sell. */
export function buildPricingJsonLd(ids: readonly string[] = PRICING_GUEST_BOOK_CARDS): Node {
  const url = `${SITE_URL}/pricing`;
  const graph: Node[] = [];
  for (const id of ids) {
    const offers = bookOffers(id, url);
    if (!offers.length) continue;
    graph.push({
      "@type": "Service",
      "@id": `${url}#${id}`,
      name: bookEntry(id)!.labelAr,
      url,
      provider: { "@id": ORGANIZATION_ID },
      offers,
    });
  }
  graph.push(buildBreadcrumbNode([HOME_CRUMB, { name: "الأسعار والباقات", path: "/pricing" }], url));
  return { "@context": "https://schema.org", "@graph": graph };
}
