import { buildMetadata } from "@/lib/seo";
import { servicePageSeo } from "@/lib/publicSeo/servicePages";
import ServiceJsonLd from "@/components/seo/ServiceJsonLd";

// Its own title, description and self canonical (owner 18 Nov, item 4.2) —
// not /services's, which every sub-page inherited before. The copy lives in
// src/lib/publicSeo/servicePages.ts.
export const metadata = buildMetadata(servicePageSeo("/services/corporate/seconded-counsel"));

// seo1: Service + BreadcrumbList JSON-LD (serviceSchema.ts). No Offer: the
// page's prices, if any, are typed in the client page itself.
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ServiceJsonLd path="/services/corporate/seconded-counsel" />
      {children}
    </>
  );
}
