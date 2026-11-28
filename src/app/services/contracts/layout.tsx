import { buildMetadata } from "@/lib/seo";
import { servicePageSeo } from "@/lib/publicSeo/servicePages";
import ServiceJsonLd from "@/components/seo/ServiceJsonLd";
import { catalogOffer } from "@/lib/publicSeo/siteSchema";
import { CLIENT_SERVICE_CATALOG } from "@/constants/clientServiceCatalog";

// Its own title, description and self canonical (owner 18 Nov, item 4.2) —
// not /services's, which every sub-page inherited before. The copy lives in
// src/lib/publicSeo/servicePages.ts.
export const metadata = buildMetadata(servicePageSeo("/services/contracts"));

// seo1: Service + Offer + BreadcrumbList JSON-LD. The offers are the review
// price the page prints (dualAudiencePriceLabel("contract-review",
// CLIENT_SERVICE_CATALOG)): «يبدأ من» for individuals and, when the catalogue
// has one, the business variant.
const URL_ = "https://nezamy.sa/services/contracts";
const OFFERS = [
  catalogOffer("contract-review", CLIENT_SERVICE_CATALOG, "مراجعة عقد — للأفراد", URL_),
  catalogOffer("contract-review", CLIENT_SERVICE_CATALOG, "مراجعة عقد — للأعمال", URL_, "corporate"),
];

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ServiceJsonLd path="/services/contracts" offers={OFFERS} />
      {children}
    </>
  );
}
