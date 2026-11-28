/**
 * clientPricingCached.ts — the client-service catalogue for a PUBLIC server
 * page's JSON-LD (batch seo1): the same loader GET /api/client-pricing serves
 * (loadClientPricingCatalog — admin_pricing_catalog merged over the code
 * catalogue, the code catalogue on any failure), but cached by Next for an
 * hour instead of `no-store`, which would render the page per request.
 *
 * A price an admin changes reaches the markup within the hour; the cards
 * themselves read the live catalogue in the browser as before. Server-only.
 */
import "server-only";
import { loadClientPricingCatalog } from "./clientPricingServer";

export const CLIENT_PRICING_JSONLD_REVALIDATE_SECONDS = 3600;

/** The loader's own request, its `cache: "no-store"` replaced by an hour's revalidation. */
export const revalidatingFetch: typeof fetch = (input, init) =>
  fetch(input, {
    ...init,
    cache: undefined,
    next: { revalidate: CLIENT_PRICING_JSONLD_REVALIDATE_SECONDS, tags: ["client-pricing"] },
  });

export function loadClientPricingCatalogCached() {
  return loadClientPricingCatalog(revalidatingFetch);
}
