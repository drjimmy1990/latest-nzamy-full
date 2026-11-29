/**
 * servicePriceOffers.ts — the Offers of the five service pages whose prices
 * are the office's own card figures (batch seo3), read from the module the
 * cards read (src/constants/servicePagePrices.ts), so the markup says what
 * the card says:
 *
 *   - a fixed amount → `price`;
 *   - «يبدأ من» → a PriceSpecification with `minPrice`;
 *   - a monthly plan → a UnitPriceSpecification with billingDuration P1M;
 *   - an indicative figure → the same, with a description saying the final
 *     price is set in a written quote;
 *   - a card with no amount («حسب الاتفاق» / «تواصل معنا») → no Offer.
 *
 * Service + BreadcrumbList around them: serviceSchema.ts.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */

import type { OfferNode } from "./serviceSchema.ts";
import {
  COMPANY_FORMATION_PRICES,
  CORPORATE_PLAN_PRICES,
  HEALTH_CHECK_TIERS,
  SECONDED_COUNSEL_PRICES,
  TRADEMARK_PRICES,
  type ServicePrice,
} from "../../constants/servicePagePrices.ts";

const SITE_URL = "https://nezamy.sa";

const INDICATIVE_AR = "سعر استرشادي للفحص الأولي؛ السعر النهائي ونطاق العمل يُثبَّتان في عرض سعر مكتوب.";

/** One card's Offer, or null when the card names no amount. Named `offerNameAr` when the card sets one (owner ٢٦٦). */
export function priceOffer(p: ServicePrice, url: string, name: string = p.offerNameAr ?? p.nameAr): OfferNode | null {
  if (p.sar === null || !(p.sar > 0)) return null;
  const base = { "@type": "Offer" as const, name, priceCurrency: "SAR" as const, url };
  const description = p.indicative ? { description: INDICATIVE_AR } : {};
  if (p.from) {
    return {
      ...base,
      ...description,
      priceSpecification: { "@type": "PriceSpecification", minPrice: p.sar, priceCurrency: "SAR" },
    };
  }
  return {
    ...base,
    ...description,
    price: String(p.sar),
    ...(p.monthly
      ? {
          priceSpecification: {
            "@type": "UnitPriceSpecification",
            price: p.sar,
            priceCurrency: "SAR",
            billingDuration: "P1M",
          },
        }
      : {}),
  };
}

function offersOf(list: readonly ServicePrice[], url: string): OfferNode[] {
  return list.map((p) => priceOffer(p, url)).filter((o): o is OfferNode => o !== null);
}

/** The paths this module prices, and their Offers. */
export const SERVICE_PRICE_PATHS = [
  "/services/business/company-formation",
  "/services/business/trademark",
  "/services/corporate",
  "/services/corporate/seconded-counsel",
  "/services/corporate/health-check",
] as const;

export type ServicePricePath = (typeof SERVICE_PRICE_PATHS)[number];

export function servicePriceOffers(path: ServicePricePath): OfferNode[] {
  const url = `${SITE_URL}${path}`;
  switch (path) {
    case "/services/business/company-formation":
      return offersOf(Object.values(COMPANY_FORMATION_PRICES.entities), url);
    case "/services/business/trademark":
      return offersOf(Object.values(TRADEMARK_PRICES.services), url);
    case "/services/corporate":
      return offersOf(
        Object.values(CORPORATE_PLAN_PRICES).map((p) => ({ ...p, nameAr: `باقة ${p.nameAr}` })),
        url,
      );
    case "/services/corporate/seconded-counsel":
      return offersOf(
        Object.values(SECONDED_COUNSEL_PRICES).map((p) => ({ ...p, nameAr: `المستشار المنتدب — ${p.nameAr}` })),
        url,
      );
    case "/services/corporate/health-check":
      return HEALTH_CHECK_TIERS.flatMap((t) => [
        { nameAr: `الفحص القانوني — ${t.docsAr} — بدون باقة`, sar: t.standalone, indicative: true },
        { nameAr: `الفحص القانوني — ${t.docsAr} — للمشترك في باقة`, sar: t.subscriber, indicative: true },
      ]).map((p) => priceOffer(p, url)).filter((o): o is OfferNode => o !== null);
  }
}
