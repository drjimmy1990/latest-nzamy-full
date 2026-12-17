import { MetadataRoute } from "next";
import { BETA_MONOPOLY_MODE } from "@/lib/betaConfig";
import { FOUNDER_TERMS_PUBLISHED } from "@/lib/founder/founderTerms";
import { createServiceClient } from "@/lib/supabase/server";
import { selectAllPages } from "@/lib/supabase/selectAllPages";
import { blogCategorySlug } from "./blog/_categories";
import { canonicalPostsOnly } from "./blog/_articleUrl.ts";
import { isPrivatePath } from "../lib/publicSeo/privatePages.ts";
import { sitemapReadFailed } from "../lib/publicSeo/sitemapRead.ts";
import { lawyerCitySitemapPaths } from "./lawyers/in/_cityData";
import { PUBLIC_LAWYER_DIRECTORY_OPEN } from "@/lib/lawyers/directoryStatus";
import { journalEnabled } from "@/lib/journal/journalServer";
import { journalSitemapEntries } from "../lib/journal/journalSitemap.ts";

const BASE_URL = "https://nezamy.sa";

/**
 * seo1 (audit sitemap M3, I10, I11): a static route carries no lastmod —
 * every one used to read the build date, which taught search engines to
 * ignore the field for the whole file (the blog's real dates included) — and
 * no priority / changefreq, which they ignore. Put a `lastModified` back on a
 * route only as a real, hand-kept date of its content.
 */
type SitemapRoute = {
  url: string;
};

/**
 * Rebuilt at most once an hour (ISR): the blog half is a database read, and
 * the file used to be fixed at its build-time copy. A failed read at run time
 * THROWS (getBlogSitemapEntries), so the previous copy stays served instead
 * of an hour of a sitemap without the blog; at build time it lists the static
 * routes alone (the build must pass without a database).
 */
export const revalidate = 3600;

// Owner package 25-Nov (annex 09 GSC-01, gap A-74): only final, real pages.
// Out: /precedents (the judicial collections hub since seo1 — listed once, in
// /library-sitemaps/sitemap/collections.xml), /community/public (a
// redirect to /community), /lawyers (always a redirect: /services/lawyers or
// /lawyers/browse), and the «قريباً» pages /academy, /media and
// /ai/legal-translate. /marketplace and /lawyers/browse redirect during the
// single-firm beta, so they are filtered below while BETA_MONOPOLY_MODE is on.
// Put a page back here the day it serves its own content.
const publicRoutes: SitemapRoute[] = [
  { url: "/" },
  { url: "/about" },
  { url: "/academy/quiz" },
  { url: "/blog" },
  // No per-article entries here: article slugs come from the `articles` table and
  // change with every reseed. A hardcoded one (wrongful-termination-rights) was
  // advertising a 404 after the corpus was cleared. Emit them from the DB instead
  // — see REMAINING_WORK / خطة_المقالات for the pending dynamic-sitemap item.
  { url: "/community" },
  { url: "/contact" },
  { url: "/erp" },
  { url: "/faq" },
  // The founder-lawyer campaign page (owner package 17 Nov 2026). Its terms
  // page joins only once published: until then it is noindex.
  { url: "/founder" },
  // Release 30 (owner v9, 16 Dec 2026): the client and the company founder plans.
  { url: "/founder/client" },
  { url: "/founder/business" },
  ...(FOUNDER_TERMS_PUBLISHED
    ? [{ url: "/founder-terms" }]
    : []),
  { url: "/join" },
  { url: "/lawyers/browse" },
  { url: "/laws" },
  // /laws-offer (l20, LAWYER30) is NOT listed: an ad landing page, noindex
  // (l20 fixer, review F4) — it offers nothing while the campaign is closed.
  // No single law here (seo1, audit sitemap L6): every law page, the
  // companies law and the civil-procedure law included, is listed once, in
  // /library-sitemaps/sitemap/laws.xml with its own date. /laws/civil-procedure
  // is a 308 alias and is never listed.
  { url: "/marketplace" },
  { url: "/partners" },
  { url: "/pricing" },
  { url: "/privacy" },
  { url: "/refund-policy" },
  { url: "/pro" },
  { url: "/security" },
  { url: "/services" },
  { url: "/services/arbitration" },
  { url: "/services/business" },
  { url: "/services/business/company-formation" },
  { url: "/services/business/trademark" },
  { url: "/services/cases" },
  { url: "/services/collection" },
  { url: "/services/consultations" },
  { url: "/services/contracts" },
  { url: "/services/corporate" },
  { url: "/services/corporate/governance" },
  { url: "/services/corporate/health-check" },
  { url: "/services/corporate/seconded-counsel" },
  { url: "/services/creators" },
  { url: "/services/individuals" },
  { url: "/services/labor" },
  { url: "/services/lawyers" },
  { url: "/services/legal-representation" },
  { url: "/services/notary" },
  { url: "/services/tracking" },
  // The blog writer's page (owner ٢٦٠, batch seo2).
  { url: "/team/ashraf-weeh" },
  { url: "/terms" },
  // seo1 (audit sitemap L9): linked from the home page and the footer.
  { url: "/ai-disclaimer" },
  { url: "/ai" },
  // No tool that opens to the beta gate or «قريباً» (TERMINAL_TOOL_ROUTES in
  // src/constants/betaGatedRoutes.ts; sitemap-tools.test.ts holds it).
  // Nor a lawyer-only tool page (LAWYER_ONLY_AI_PAGES, owner ٤١٧): it sends a
  // guest to /login and any other account to its dashboard (final review
  // 2026-11-08, item 8).
  // Nor an older login-only page (/ai/secretary, /ai/fee-calculator,
  // /ai/direction-support): a guest lands on /login (8 Nov 2026).
  // Nor /ai/templates or the marketplace pages that act for an account
  // (/marketplace/post, /marketplace/collaborate): PROTECTED since 17 Nov 2026.
  // Nor /ai/draft or /ai/legal-opinion: PROTECTED too, so a guest (and a
  // crawler) lands on /login (owner 18 Nov, item 4.3). No private page at all:
  // sign-in, registration, a member's own academy pages, the vault — every
  // path of src/lib/publicSeo/privatePages.ts stays out (filtered below too).
  // Nor /ai/collector (seo1): the visitor's own saved results, an app screen
  // with a noindex head.
  { url: "/ai/monitor" },
  { url: "/ai/procedures" },
];

/** Listed only outside the single-firm beta (each redirects while it is on). */
const BETA_HIDDEN_ROUTES: readonly string[] = ["/lawyers/browse", "/marketplace"];

interface PublishedArticleRow {
  id: string;
  slug: string;
  category: string | null;
  updated_at: string | null;
  published_at: string | null;
  date_modified: string | null;
  canonical_url: string | null;
}

/**
 * Published blog article slugs, server-side, for the sitemap. Mirrors the
 * `articles` table query used by src/app/blog/[slug]/page.tsx (status =
 * 'published').
 *
 * seo1: the sitemap is ISR now (revalidate above). A failed read THROWS at
 * run time, so Next keeps serving the previous copy rather than an hour of a
 * sitemap without the blog. Only during `next build` (no database behind the
 * build) does a failed read give an empty list, so the build still renders
 * the static routes — see src/lib/publicSeo/sitemapRead.ts.
 *
 * LIB-14: the old unranged `.select()` relied on PostgREST's implicit
 * max-rows cap (1000 on self-hosted) to stop it, which was fine at 614
 * published rows but would have silently dropped entries the day the blog
 * passed 1,000 — a sitemap that stops advertising real, published pages with
 * no error anywhere. selectAllPages() walks it in windows instead, ordered by
 * `slug` with the primary key `id` as the unique tiebreaker selectAllPages
 * requires, so pages can never overlap or skip a row.
 *
 * A window failing partway through still returns the rows read before the
 * failure; this function discards them on ANY error: a sitemap missing its
 * SECOND half (whichever half a mid-scan timeout landed on) is a worse,
 * silently-inconsistent failure than the previous copy.
 *
 * The same read lists the category pages, /blog/category/<slug> (4 Oct item
 * 99) — each one that holds at least one published article, so no empty
 * page is advertised. Its lastModified is its newest article's. On a failed
 * read they go with the articles, for the same reason.
 *
 * seo1: a post whose stored canonical_url names ANOTHER published post (its
 * page's canonical is that post — blog/[slug]/page.tsx resolveCanonical) is
 * not listed: only the canonical address is (canonicalPostsOnly,
 * blog/_articleUrl.ts). The category dates still count every post.
 */
async function getBlogSitemapEntries(): Promise<MetadataRoute.Sitemap> {
  let data: PublishedArticleRow[] | null = null;
  try {
    const supabase = await createServiceClient();
    const read = await selectAllPages<PublishedArticleRow>((from, to) =>
      supabase
        .from("articles")
        .select("id, slug, category, updated_at, published_at, date_modified, canonical_url")
        .eq("status", "published")
        .order("slug")
        .order("id")
        .range(from, to)
    );
    if (read.error) return sitemapReadFailed("blog", read.error.message);
    data = read.data;
  } catch (err) {
    return sitemapReadFailed("blog", err instanceof Error ? err.message : String(err));
  }
  if (!data) return sitemapReadFailed("blog", "no data");

  const rows = data.filter((row) => Boolean(row.slug));
  const articleEntries: MetadataRoute.Sitemap = canonicalPostsOnly(rows).map((row) => ({
    url: `${BASE_URL}/blog/${row.slug}`,
    lastModified: row.date_modified || row.updated_at || row.published_at || undefined,
  }));

  // Newest article date per category page (undefined when none is dated).
  const newer = (a?: string, b?: string) => (!a ? b : !b ? a : Date.parse(b) > Date.parse(a) ? b : a);
  const newestBySlug = new Map<string, string | undefined>();
  for (const row of rows) {
    const slug = blogCategorySlug(row.category);
    if (!slug) continue;
    const date = row.date_modified || row.updated_at || row.published_at || undefined;
    newestBySlug.set(slug, newer(newestBySlug.get(slug), date));
  }
  const categoryEntries: MetadataRoute.Sitemap = [...newestBySlug.entries()].map(([slug, date]) => ({
    url: `${BASE_URL}/blog/category/${slug}`,
    lastModified: date,
  }));

  return [...categoryEntries, ...articleEntries];
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // The multi-vendor lawyer directory and the marketplace are hidden during
  // the single-firm beta: both redirect (marketplace/layout.tsx → /services).
  const routes = (BETA_MONOPOLY_MODE
    ? publicRoutes.filter((r) => !BETA_HIDDEN_ROUTES.includes(r.url))
    : publicRoutes
  )
    .filter((r) => !isPrivatePath(r.url))
    // l27 (owner q٦٥): the directory shows «قيد التجهيز» (noindex) while closed, beta or not
    .filter((r) => PUBLIC_LAWYER_DIRECTORY_OPEN || r.url !== "/lawyers/browse");

  const staticEntries: MetadataRoute.Sitemap = routes.map(({ url }) => ({
    url: `${BASE_URL}${url}`,
  }));

  // The city pages of verified lawyers (owner ٢٦١): only those that pass the
  // thin-page guard, and none while the beta keeps the lawyer directory closed
  // (src/lib/lawyers/cityPages.ts citySitemapPathsFor).
  const cityEntries: MetadataRoute.Sitemap = (await lawyerCitySitemapPaths()).map((path) => ({ url: `${BASE_URL}${path}` }));

  // L-11 (owner package 12-10): /journal while its switch is on — the page's
  // own gate (journalEnabled); off, it is the «قيد التفعيل» notice. No issue
  // page: /journal/issues/<id> is noindex (src/lib/journal/journalSitemap.ts).
  const journalEntries: MetadataRoute.Sitemap = journalSitemapEntries(await journalEnabled(), BASE_URL);

  return [...staticEntries, ...journalEntries, ...cityEntries, ...(await getBlogSitemapEntries())];
}
