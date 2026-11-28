import { buildServicePageJsonLd, type OfferNode } from "@/lib/publicSeo/serviceSchema";
import { serializeJsonLd } from "@/lib/library/libraryMetadata";

/**
 * A /services page's Service (+ Offer) and BreadcrumbList JSON-LD. A leaf
 * page prints it from its server layout; the three pages with sub-pages
 * (business, corporate, lawyers) from the page itself, since their layout
 * wraps the sub-pages too. No hook, no server-only import: it renders in the
 * first HTML either way. Name and description come from servicePages.ts.
 */
export default function ServiceJsonLd({ path, offers }: { path: string; offers?: ReadonlyArray<OfferNode | null> }) {
  const data = buildServicePageJsonLd({ path, offers });
  if (!data) return null;
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
