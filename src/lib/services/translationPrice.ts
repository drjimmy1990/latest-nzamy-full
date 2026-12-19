/**
 * translationPrice.ts — what the translation card of the public /services page
 * shows as its price (owner v10, 19 Dec 2026, live note 5).
 *
 * The one source is the client service catalogue the signed-in services page
 * reads (CLIENT_SERVICE_CATALOG merged with the admin's row by
 * useClientPricingCatalog), so the two pages cannot name two prices. No number
 * is typed here. null = the service is not offered now (the admin switched it
 * off), and the card is then not drawn.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */
import type { ClientServiceCatalogItem } from "../../constants/clientServiceCatalog.ts";
import { formatClientServicePrice } from "../pricingRepository.ts";

export function translationPriceText(catalog: readonly ClientServiceCatalogItem[], lang: "ar" | "en"): string | null {
  const service = catalog.find((s) => s.serviceId === "translation");
  if (!service || service.enabled === false || service.betaVisibility !== "public") return null;
  const perPage = service.priceMode === "per_page";
  const stated = perPage || service.priceMode === "fixed" || service.priceMode === "starting_from";
  if (!stated || !(service.basePrice > 0)) return lang === "ar" ? "يُحدَّد بعد المراجعة" : "Set after review";
  if (lang === "ar") return formatClientServicePrice(service);
  const amount = `${service.basePrice.toLocaleString("en-US")} SAR`;
  return service.priceMode === "fixed" ? amount : `From ${amount}${perPage ? " / page" : ""}`;
}
