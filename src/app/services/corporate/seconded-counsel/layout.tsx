import { buildMetadata } from "@/lib/seo";
import { servicePageSeo } from "@/lib/publicSeo/servicePages";
import ServiceJsonLd from "@/components/seo/ServiceJsonLd";
import { servicePriceOffers } from "@/lib/publicSeo/servicePriceOffers";

// Its own title, description and self canonical (owner 18 Nov, item 4.2) —
// not /services's, which every sub-page inherited before. The copy lives in
// src/lib/publicSeo/servicePages.ts.
export const metadata = buildMetadata(servicePageSeo("/services/corporate/seconded-counsel"));

// Service + Offer + BreadcrumbList JSON-LD (serviceSchema.ts). The offers
// are the card prices, from the module the page's cards read
// (src/constants/servicePagePrices.ts via servicePriceOffers.ts).
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ServiceJsonLd path="/services/corporate/seconded-counsel" offers={servicePriceOffers("/services/corporate/seconded-counsel")} />
      {children}
    </>
  );
}
