import { buildMetadata } from "@/lib/seo";
import { servicePageSeo } from "@/lib/publicSeo/servicePages";
import ServiceJsonLd from "@/components/seo/ServiceJsonLd";
import { catalogOffer } from "@/lib/publicSeo/siteSchema";
import { consultationServiceId } from "@/components/consultation/consultationPrices";
import { loadClientPricingCatalogCached } from "@/lib/pricing/clientPricingCached";

// Its own title, description and self canonical (owner 18 Nov, item 4.2) —
// not /services's, which every sub-page inherited before. The copy lives in
// src/lib/publicSeo/servicePages.ts.
export const metadata = buildMetadata(servicePageSeo("/services/consultations"));

// seo1: Service + Offer + BreadcrumbList JSON-LD. The offers are the three
// session prices the cards print — consultationServiceId's mapping (voice →
// voice-call, video → video-short, in-person) over the same client catalogue
// GET /api/client-pricing serves, read here through Next's cache for an hour
// (loadClientPricingCatalogCached) so the page is not rendered per request.
const SESSIONS = [
  { type: "voice", name: "استشارة صوتية (٢٠ دقيقة)" },
  { type: "video", name: "استشارة مرئية (٣٠ دقيقة)" },
  { type: "in-person", name: "استشارة حضورية (٤٥ دقيقة)" },
] as const;

export default async function Layout({ children }: { children: React.ReactNode }) {
  const { catalog } = await loadClientPricingCatalogCached();
  const url = "https://nezamy.sa/services/consultations";
  const offers = SESSIONS.map(({ type, name }) => {
    const id = consultationServiceId(type);
    return id ? catalogOffer(id, catalog, name, url) : null;
  });
  return (
    <>
      <ServiceJsonLd path="/services/consultations" offers={offers} />
      {children}
    </>
  );
}
