import { buildMetadata } from "@/lib/seo";
import { servicePageSeo } from "@/lib/publicSeo/servicePages";
import ServiceJsonLd from "@/components/seo/ServiceJsonLd";
import { bookOffers } from "@/lib/publicSeo/siteSchema";
import { INDIVIDUALS_PYRAMID_PLANS } from "@/lib/pricing/plans";

// Its own title, description and self canonical (owner 18 Nov, item 4.2) —
// not /services's, which every sub-page inherited before. The copy lives in
// src/lib/publicSeo/servicePages.ts.
export const metadata = buildMetadata(servicePageSeo("/services/individuals"));

// seo1: Service + Offer + BreadcrumbList JSON-LD. The offers are the plan
// cards the page draws: each INDIVIDUALS_PYRAMID_PLANS entry in the cycles
// the page toggles (monthly / yearly), priced from the price book exactly as
// the page's pyramidPrice reads it (offeredSar) — a cycle the book does not
// sell is left out, as on the page.
const OFFERS = Object.values(INDIVIDUALS_PYRAMID_PLANS).flatMap((plan) =>
  bookOffers(plan.id, "https://nezamy.sa/services/individuals", ["monthly", "yearly"]),
);

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ServiceJsonLd path="/services/individuals" offers={OFFERS} />
      {children}
    </>
  );
}
