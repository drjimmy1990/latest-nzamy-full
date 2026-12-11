/**
 * seo1 review fixes (blog side): per-request article and numbered pages, the
 * past-the-end bound, the older-address shape check, the article head, the
 * canonical-only sitemap / llms.txt lists, empty categories and the
 * Organization author.
 *
 * Negative controls (each run against bd9a84f5, the integration head before
 * these fixes):
 *   - "the article page is per request": bd9a84f5 had `revalidate = 300` and
 *     `generateStaticParams` on /blog/[slug] → fails;
 *   - blogFilterUpperBound / blogPagePastEnd / isRangePastEndError /
 *     canonicalPostsOnly / MOVED_SLUG_MAX did not exist (the file does not
 *     load); the old movedSlugCandidates returned 8 candidates for
 *     «عقد"x» and «عقد\x», so the shape test fails on it;
 *   - the article head printed «… - نظامي | Nezamy» and a 1200×630 size for
 *     the 1024×1024 default image → the head test fails;
 *   - the sitemap selected no canonical_url and listed every published slug;
 *   - buildBlogPostingJsonLd typed a missing author as a Person named
 *     «فريق نظامي القانوني».
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/blog/seo1ReviewFixes.test.ts
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import {
  BLOG_PAGE_SIZE,
  blogFilterUpperBound,
  blogPagePastEnd,
  isRangePastEndError,
} from "./_listItems.ts";
import { MOVED_SLUG_MAX, canonicalPostsOnly, isCanonicalElsewhere, movedSlugCandidates } from "./_articleUrl.ts";
import { buildBlogPostingJsonLd } from "../../lib/publicSeo/structuredData.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
// Drop block and line comments so a comment can explain without counting.
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");

/* ── Per request, not ISR ─────────────────────────────────────────────── */

test("the article page is per request again (no ISR entry per made-up slug)", () => {
  const page = strip(read("./[slug]/page.tsx"));
  assert.doesNotMatch(page, /export const (revalidate|dynamic|dynamicParams)\b/);
  assert.doesNotMatch(page, /generateStaticParams/);
  assert.equal(existsSync(new URL("./articleIsr.test.ts", import.meta.url)), false);
});

test("the numbered list pages are per request; the number is checked before any read", () => {
  for (const file of ["./page/[page]/page.tsx", "./category/[slug]/page/[page]/page.tsx"]) {
    const code = strip(read(file));
    assert.doesNotMatch(code, /export const (revalidate|dynamic|dynamicParams)\b|generateStaticParams/, file);
    // Malformed → 404 before loadBlogHub; past the end → 404 from the tally.
    assert.ok(code.indexOf("if (!n) notFound();") < code.indexOf("await loadBlogHub({", code.indexOf("export default")), file);
  }
});

/* ── Past the end ─────────────────────────────────────────────────────── */

const TALLY = {
  categories: [
    { category: "labor", count: 50 },
    { category: "civil", count: 10 },
  ],
  degraded: false,
  allTotal: 60,
};

test("the bound: the filter's categories, or every article; a degraded tally falls back to the exact total", () => {
  assert.equal(blogFilterUpperBound(TALLY, []), 60);
  assert.equal(blogFilterUpperBound(TALLY, ["labor"]), 50);
  assert.equal(blogFilterUpperBound(TALLY, ["labor", "civil", "none"]), 60);
  assert.equal(blogFilterUpperBound(TALLY, ["none"]), 0);
  // Degraded (the tally read only part of the rows): the exact count of all
  // articles is still a bound for any filter — never "no check".
  assert.equal(blogFilterUpperBound({ ...TALLY, degraded: true, allTotal: 1500 }, ["civil"]), 1500);
});

test("past the end: page 1 never; page n only beyond the bound's pages", () => {
  assert.equal(blogPagePastEnd(1, 0), false);
  assert.equal(blogPagePastEnd(2, BLOG_PAGE_SIZE), true);
  assert.equal(blogPagePastEnd(2, BLOG_PAGE_SIZE + 1), false);
  assert.equal(blogPagePastEnd(3, 2 * BLOG_PAGE_SIZE + 1), false);
  assert.equal(blogPagePastEnd(999, 1500), true);
  assert.equal(isRangePastEndError({ code: "PGRST103" }), true);
  assert.equal(isRangePastEndError({ code: "PGRST000" }), false);
  assert.equal(isRangePastEndError(null), false);
});

test("the list read: the bound decides before the page read; PGRST103 is an empty page (a 404), the key bumped", () => {
  const data = strip(read("./_blogData.ts"));
  const load = data.slice(data.indexOf("export async function loadBlogHub"));
  assert.ok(load.indexOf("blogPagePastEnd(page, blogFilterUpperBound(tally, values))") < load.indexOf("await readPage("));
  assert.doesNotMatch(load, /tally\.degraded\)/, "a degraded tally no longer skips the check");
  assert.match(data, /if \(isRangePastEndError\(error\)\) return \{ rows: \[\], total: 0 \};\s*if \(error\) throw/);
  assert.match(data, /"blog-list-page-v2"/);
});

/* ── Older Arabic addresses ───────────────────────────────────────────── */

test("an older address with a quote, comma, bracket, backslash or control character, or too long, is a plain 404", () => {
  for (const bad of ['عقد"x', "عقد,x", "عقد(x", "عقد)x", "عقد\\x", "عقد\u0000x", "عقد\nx", "عقد/x", "ع".repeat(MOVED_SLUG_MAX + 1)]) {
    assert.equal(movedSlugCandidates(bad), null, JSON.stringify(bad));
    assert.equal(movedSlugCandidates(encodeURIComponent(bad)), null, `encoded ${JSON.stringify(bad)}`);
  }
  // A real older address still looks up its spellings.
  const ok = movedSlugCandidates(encodeURIComponent("حقوق-العامل-في-نظام-العمل-السعودي"));
  assert.ok(ok && ok.length === 8);
  assert.ok(movedSlugCandidates("ع".repeat(MOVED_SLUG_MAX)));
  assert.ok(movedSlugCandidates("ما-هو-نظام-العمل؟"), "Arabic punctuation is not refused");
});

/* ── The article head ─────────────────────────────────────────────────── */

test("the article head: «<title> | نظامي», site name نظامي, the default image at its real size (DEFAULT_OG_SIZE), a cover with no guessed size", () => {
  const page = strip(read("./[slug]/page.tsx"));
  const meta = page.slice(page.indexOf("export async function generateMetadata"), page.indexOf("export default"));
  assert.match(page, /import \{ DEFAULT_OG, DEFAULT_OG_SIZE, SITE_NAME, pageTitle \} from "@\/lib\/seo";/);
  assert.doesNotMatch(page, /Nezamy|1200|630|const SITE_NAME/);
  assert.match(meta, /title: pageTitle\("الصفحة غير موجودة"\)/);
  assert.match(meta, /const headTitle = pageTitle\(title\);/);
  assert.equal((meta.match(/title: headTitle,/g) ?? []).length, 3, "title, og:title, twitter:title");
  assert.match(meta, /siteName: SITE_NAME,/);
  assert.match(meta, /row\.cover \? \{ url: row\.cover, alt: title \} : \{ url: DEFAULT_OG, \.\.\.DEFAULT_OG_SIZE, alt: title \}/);
  const seo = read("../../lib/seo.ts");
  assert.match(seo, /export const SITE_NAME = "نظامي";/);
  // L-01 (owner package 12-10): public/og-image.png is the owner's 1200×630 picture now.
  assert.match(seo, /export const DEFAULT_OG_SIZE = \{ width: 1200, height: 630 \} as const;/);
});

/* ── Canonical-only lists ─────────────────────────────────────────────── */

const ROWS = [
  { slug: "a", canonical_url: null },
  { slug: "b", canonical_url: "https://nezamy.sa/blog/a" }, // canonical is a (published) → out
  { slug: "c", canonical_url: "https://nezamy.sa/blog/gone" }, // target not published → its own
  { slug: "d", canonical_url: "https://nezamy.sa/blog/d" }, // itself
  { slug: "e", canonical_url: "https://other.example/blog/a" }, // another site → its own
];

test("canonicalPostsOnly: a post whose canonical is ANOTHER published post is left out", () => {
  assert.deepEqual(canonicalPostsOnly(ROWS).map((r) => r.slug), ["a", "c", "d", "e"]);
  assert.equal(isCanonicalElsewhere(ROWS[1], new Set(["a"])), true);
  assert.equal(isCanonicalElsewhere(ROWS[1], new Set()), false, "target not known published → kept");
  assert.deepEqual(canonicalPostsOnly(ROWS, new Set()).map((r) => r.slug), ["a", "b", "c", "d", "e"]);
});

test("sitemap.xml and llms.txt list canonical posts only", () => {
  const sitemap = strip(readFileSync(new URL("../sitemap.ts", import.meta.url), "utf8"));
  assert.match(sitemap, /\.select\("id, slug, category, updated_at, published_at, date_modified, canonical_url"\)/);
  assert.match(sitemap, /canonicalPostsOnly\(rows\)\.map\(\(row\) => \(\{/);
  const llms = strip(readFileSync(new URL("../llms.txt/route.ts", import.meta.url), "utf8"));
  assert.match(llms, /\.select\("slug, title, canonical_url"\)/);
  assert.match(llms, /\.limit\(LLMS_TOP_POSTS \* 2\)/);
  assert.match(llms, /\.in\("slug", targets\)\.eq\("status", "published"\)/);
  assert.match(llms, /canonicalPostsOnly\(rows, published\)\s*\.slice\(0, LLMS_TOP_POSTS\)/);
});

/* ── Empty categories, the author ─────────────────────────────────────── */

test("a category with no published article is noindex — only when the read answered", () => {
  const cat = strip(read("./category/[slug]/page.tsx"));
  const meta = cat.slice(cat.indexOf("export async function generateMetadata"), cat.indexOf("export default"));
  assert.match(meta, /const hub = await loadBlogHub\(\{ categorySlug: category\.slug, page: 1 \}\);/);
  assert.match(meta, /noIndex: hub\.kind === "ok" && hub\.seed\.total === 0,/);
});

test("JSON-LD author: the row's own name as a Person; none → the site's Organization", () => {
  const base = { url: "https://nezamy.sa/blog/x", title: "عنوان" };
  const none = buildBlogPostingJsonLd({ ...base, authorName: null })[0] as Record<string, unknown>;
  assert.deepEqual(none.author, { "@type": "Organization", "@id": "https://nezamy.sa/#organization", name: "نظامي", url: "https://nezamy.sa" });
  const blank = buildBlogPostingJsonLd({ ...base, authorName: "  " })[0] as Record<string, unknown>;
  assert.equal((blank.author as Record<string, unknown>)["@type"], "Organization");
  const named = buildBlogPostingJsonLd({ ...base, authorName: "د. سارة" })[0] as Record<string, unknown>;
  assert.deepEqual(named.author, { "@type": "Person", name: "د. سارة" });
  const ld = strip(readFileSync(new URL("../../components/ArticleJsonLd.tsx", import.meta.url), "utf8"));
  assert.match(ld, /authorName: article\.author_name,/);
  assert.doesNotMatch(ld, /BLOG_FALLBACK_AUTHOR/);
});
