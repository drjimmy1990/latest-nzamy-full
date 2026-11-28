import { buildSitemapIndexXml } from "@/lib/publicSeo/sitemapIndex";

/**
 * GET /sitemap_index.xml (batch seo1): the index of the site's sitemaps
 * (src/lib/publicSeo/sitemapIndex.ts). The same for every visitor and built
 * from constants only, so it is static. robots.txt is unchanged (its Sitemap
 * lines are the owner's text); the index is for the search consoles.
 */
export const dynamic = "force-static";

export function GET() {
  return new Response(buildSitemapIndexXml(), {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
