import { buildSiteGraphJsonLd } from "@/lib/publicSeo/siteSchema";
import JsonLd from "./JsonLd";

/**
 * The site's Organization + WebSite on every page (root layout). Static: it
 * reads no setting, no cookie and no header, so it changes no page's caching.
 * The admin-set legal name and registration stay on the home page
 * (buildOrganizationRegistryJsonLd, same @id).
 */
export default function SiteJsonLd() {
  return <JsonLd data={buildSiteGraphJsonLd()} />;
}
