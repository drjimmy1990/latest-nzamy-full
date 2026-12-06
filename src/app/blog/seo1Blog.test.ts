/**
 * Batch seo1 (2026-11-28 audit), the blog:
 *  - /blog and /blog/category/<slug> list their first page of articles in the
 *    first HTML, read on the server, with crawlable numbered pages
 *    /…/page/<n> (each its own canonical; past the last page a real 404);
 *  - the lists are cached (ISR + unstable_cache) and a failed read never
 *    stores an empty list;
 *  - an article's canonical / og:url / JSON-LD @id is its own address unless
 *    the stored canonical_url names another published article; older Arabic
 *    addresses are sent on (308);
 *  - one <h1> per article; JSON-LD always BlogPosting, at most one FAQPage,
 *    a breadcrumb with an address on every crumb but the last, no author URL.
 * .tsx files cannot load under node --test, so they are source-read
 * (comments stripped); the rules are the pure modules.
 *
 * Negative controls (each run against the pre-seo1 code, all failed):
 *  - canonical: the old generateMetadata (`row.canonical_url || …`) fails
 *    "the article's canonical is the checked address";
 *  - JSON-LD: the old ArticleJsonLd (schema_type picks FAQPage/LegalArticle,
 *    author.url, crumb without item) fails the BlogPosting tests;
 *  - one <h1>: the old renderer (body «# » → <h1>) fails the h1 count;
 *  - hubs: the old /blog page (no server read, no revalidate) and the old
 *    BlogList (no seed) fail the hub tests; the old API route (no `id`
 *    tiebreak) fails the order test.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/blog/seo1Blog.test.ts
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import {
  BLOG_LIST_COLUMNS,
  BLOG_LIST_REVALIDATE,
  BLOG_MAX_PAGE,
  BLOG_PAGE_SIZE,
  arabicDigits,
  blogListReadFailure,
  blogPageCount,
  blogPagePath,
  blogPageWindow,
  parseBlogPageParam,
  rowToListItem,
} from "./_listItems.ts";
import { articleUrl, canonicalTargetSlug, movedSlugCandidates, safeDecode } from "./_articleUrl.ts";
import { buildBlogPostingJsonLd, serializeJsonLd } from "../../lib/publicSeo/structuredData.ts";

const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");
const read = (rel: string) => strip(readFileSync(new URL(rel, import.meta.url), "utf8"));

/* ── Page numbers ─────────────────────────────────────────────────────── */

test("a page number is digits 2..BLOG_MAX_PAGE; anything else is no page (404 before any read)", () => {
  assert.equal(parseBlogPageParam("2"), 2);
  assert.equal(parseBlogPageParam("26"), 26);
  assert.equal(parseBlogPageParam(String(BLOG_MAX_PAGE)), BLOG_MAX_PAGE);
  for (const bad of ["1", "0", "01", "002", "-2", "2.5", "2a", "abc", "", " 2", "1000", "99999", "١٢"]) {
    assert.equal(parseBlogPageParam(bad), null, JSON.stringify(bad));
  }
});

test("page addresses: page 1 is the list itself, the rest /…/page/<n>", () => {
  assert.equal(blogPagePath("/blog", 1), "/blog");
  assert.equal(blogPagePath("/blog", 2), "/blog/page/2");
  assert.equal(blogPagePath("/blog/category/labor", 3), "/blog/category/labor/page/3");
  assert.equal(blogPageCount(0), 1);
  assert.equal(blogPageCount(BLOG_PAGE_SIZE), 1);
  assert.equal(blogPageCount(BLOG_PAGE_SIZE + 1), 2);
  assert.equal(blogPageCount(614), Math.ceil(614 / BLOG_PAGE_SIZE));
  assert.deepEqual(blogPageWindow(1, 1), [1]);
  assert.deepEqual(blogPageWindow(1, 26), [1, 2, 3, null, 26]);
  assert.deepEqual(blogPageWindow(10, 26), [1, null, 8, 9, 10, 11, 12, null, 26]);
  assert.deepEqual(blogPageWindow(26, 26), [1, null, 24, 25, 26]);
  assert.equal(arabicDigits(26), "٢٦");
});

test("a card from a row: label not code, the platform's byline, read time with its unit; no body column", () => {
  const item = rowToListItem(
    { slug: "s", title: "t", category: "sec_07_labor", author_name: " ", read_time: "6", published_at: "2026-04-14T00:00:00+00:00" },
    0,
    "فريق نظامي القانوني",
  );
  assert.equal(item.tag, "أنظمة العمل والعمال والخدمة المدنية");
  assert.equal(item.author, "فريق نظامي القانوني");
  assert.equal(item.readTime, "6 دقائق");
  assert.ok(item.date.length > 0);
  assert.doesNotMatch(BLOG_LIST_COLUMNS, /\bbody\b|\*/);
  for (const col of ["slug", "title", "excerpt", "published_at", "cover"]) assert.match(BLOG_LIST_COLUMNS, new RegExp(`\\b${col}\\b`));
});

/* ── Hubs: server read, cache, failure ────────────────────────────────── */

test("a failed list read: the client list during the build, a throw at run time (never a stored empty list)", () => {
  assert.equal(blogListReadFailure("phase-production-build"), "client-list");
  assert.equal(blogListReadFailure(undefined), "throw");
  assert.equal(blogListReadFailure("phase-production-server"), "throw");
  assert.equal(blogListReadFailure(""), "throw");
  const data = read("./_blogData.ts");
  assert.match(data, /import "server-only";/);
  assert.match(data, /blogListReadFailure\(process\.env\.NEXT_PHASE\) === "client-list"/);
  assert.match(data, /throw err;/);
  // Errors are thrown inside the cached functions, so nothing failed is cached.
  assert.match(data, /if \(error\) throw new Error\(`\[blog list\] category tally/);
  assert.match(data, /if \(error\) throw new Error\(`\[blog list\] page read/);
});

test("the list read: cookie-less service client, cached per window, newest first with a unique tiebreak, card columns only", () => {
  const data = read("./_blogData.ts");
  // the cookie-bound server.ts — not serverRoute.ts, the on-host route
  assert.doesNotMatch(data, /@\/lib\/supabase\/server["']/, "no cookie-bound client inside unstable_cache");
  assert.match(data, /unstable_cache\(/);
  assert.match(data, /revalidate: BLOG_LIST_REVALIDATE/);
  assert.match(data, /\.select\(BLOG_LIST_COLUMNS, \{ count: "exact" \}\)/);
  assert.match(data, /\.eq\("status", "published"\)/);
  assert.match(data, /\.order\("published_at", \{ ascending: false, nullsFirst: false \}\)\s*\.order\("id", \{ ascending: false \}\)/);
  assert.match(data, /\.range\(offset, offset \+ BLOG_PAGE_SIZE - 1\)/);
  // Past the last page: a 404 from the shared tally, before rows are read.
  assert.match(data, /if \(blogPagePastEnd\(page, blogFilterUpperBound\(tally, values\)\)\) return \{ kind: "past-end" \};/);
  // The browser list's API pages the same way (it used to overlap and skip).
  const api = strip(readFileSync(new URL("../api/v1/blog/route.ts", import.meta.url), "utf8"));
  assert.match(api, /\.order\("published_at", \{ ascending: false, nullsFirst: false \}\)\s*\.order\("id", \{ ascending: false \}\)/);
});

const LIST_ROUTES = {
  "/blog": "./(list)/page.tsx",
  "/blog/category/<slug>": "./category/[slug]/page.tsx",
  "/blog/page/<n>": "./page/[page]/page.tsx",
  "/blog/category/<slug>/page/<n>": "./category/[slug]/page/[page]/page.tsx",
};

// seo1 review: ISR only where the addresses are a fixed list (/blog, the 30
// category pages with dynamicParams = false); a numbered page's number comes
// from the URL, so it is rendered on request from the cached reads.
// Negative control: bd9a84f5 had `revalidate = 300` on both numbered routes.
const ISR_ROUTES = new Set(["/blog", "/blog/category/<slug>"]);

test("/blog and the category pages are rebuilt on the list's window (ISR); numbered pages are per request; all read on the server", () => {
  for (const [route, file] of Object.entries(LIST_ROUTES)) {
    assert.ok(existsSync(new URL(file, import.meta.url)), `${route}: ${file}`);
    const code = read(file);
    assert.doesNotMatch(code, /^\s*["']use client["']/m, `${route} is a server component`);
    if (ISR_ROUTES.has(route)) {
      assert.match(code, new RegExp(`export const revalidate = ${BLOG_LIST_REVALIDATE};`), `${route} revalidate`);
    } else {
      assert.doesNotMatch(code, /export const (revalidate|dynamicParams)\b|generateStaticParams/, `${route} is per request`);
    }
    assert.match(code, /await loadBlogHub\(\{/, `${route} reads its page`);
    assert.doesNotMatch(code, /searchParams/, `${route} reads no search params (that would make it dynamic)`);
  }
});

test("numbered pages: on demand, page 1 sent to the list, not-a-page and past-the-end are 404s, outside (list)", () => {
  for (const file of [LIST_ROUTES["/blog/page/<n>"], LIST_ROUTES["/blog/category/<slug>/page/<n>"]]) {
    const code = read(file);
    assert.match(code, /if \(page === "1"\) permanentRedirect\(/);
    assert.match(code, /const n = parseBlogPageParam\(page\);\s*if \(!n\) notFound\(\);/);
    assert.match(code, /if \(hub\.kind === "past-end"\) notFound\(\);/);
    assert.match(code, /if \(hub\.kind !== "ok"\) throw new Error\(/);
    // Its own canonical: buildMetadata's path is this page's address.
    assert.match(code, /path: blogPagePath\(/);
  }
  // The (list) group's loading.tsx would turn notFound() into a soft 404.
  assert.equal(existsSync(new URL("./(list)/page/[page]/page.tsx", import.meta.url)), false);
  const cat = read(LIST_ROUTES["/blog/category/<slug>/page/<n>"]);
  assert.match(cat, /const category = blogCategoryBySlug\(slug\);\s*if \(!category\) notFound\(\);/);
});

test("BlogList starts from the server's page: no mount read, no hidden cards, page links in the HTML", () => {
  const code = read("./BlogList.tsx");
  assert.match(code, /seed\?: BlogListSeed; pageBase\?: string/);
  assert.match(code, /useState<Article\[\]>\(\(\) => start\?\.items \?\? \[\]\)/);
  assert.match(code, /useState\(\(\) => !start\)/, "no skeleton when the server sent the page");
  // The mount read is skipped while the list is the server's page.
  assert.match(code, /if \(seededKeyRef\.current !== null && search === "" && categoryKey === seededKeyRef\.current\) return;/);
  // The pills' tally and «الكل»'s total come with the seed.
  assert.equal((code.match(/if \(start\) return;/g) ?? []).length, 2);
  // Cards in the first HTML are not rendered at opacity 0.
  assert.equal((code.match(/initial=\{serverPage \? false : \{ opacity: 0/g) ?? []).length, 2);
  assert.doesNotMatch(code, /initial=\{\{ opacity: 0/);
  // Page links: real <Link href> to the numbered pages.
  assert.match(code, /<nav aria-label=\{isRTL \? "صفحات المقالات"/);
  assert.match(code, /<Link href=\{blogPagePath\(pageBase, serverPage\.page - 1\)\}/);
  assert.match(code, /<Link href=\{blogPagePath\(pageBase, serverPage\.page \+ 1\)\}/);
  assert.match(code, /<Link key=\{n\} href=\{blogPagePath\(pageBase, n\)\}/);
  // A number formatted the same on the server and in the browser.
  assert.doesNotMatch(code, /toLocaleString\(\)/);
});

/* ── Article address ──────────────────────────────────────────────────── */

const ROUTE = "company-incorporation-saudi-arabia";

test("canonicalTargetSlug: only another /blog/<slug> on this site; the real stored shapes", () => {
  // The stored shapes seen on the live blog (2026-11-28).
  assert.equal(canonicalTargetSlug(ROUTE, `https://nezamy.sa/blog/${ROUTE}`), null, "self");
  assert.equal(canonicalTargetSlug(ROUTE, `https://nezamy.sa/blog/${ROUTE}/`), null, "self, closing slash");
  assert.equal(canonicalTargetSlug(ROUTE, "https://nezamy.sa/blog/تأسيس-شركة-في-السعودية"), "تأسيس-شركة-في-السعودية");
  assert.equal(
    canonicalTargetSlug(ROUTE, "https://nezamy.sa/blog/%D8%A7%D9%86%D9%82%D8%B6%D8%A7%D8%A1-2026"),
    "انقضاء-2026",
    "percent-encoded → decoded",
  );
  assert.equal(canonicalTargetSlug(ROUTE, `https://nezamy.sa/${ROUTE}/`), null, "outside /blog");
  assert.equal(canonicalTargetSlug(ROUTE, `https://nezamy.online/blog/${ROUTE}-2026`), null, "another site");
  assert.equal(canonicalTargetSlug(ROUTE, `http://nezamy.sa/blog/other`), null, "not https");
  assert.equal(canonicalTargetSlug(ROUTE, "https://nezamy.sa/blog/page/2"), null, "a list page");
  assert.equal(canonicalTargetSlug(ROUTE, "https://nezamy.sa/blog/category/labor"), null, "a category page");
  for (const v of [null, undefined, "", "   ", "not a url", "/blog/other"]) {
    assert.equal(canonicalTargetSlug(ROUTE, v), null, String(v));
  }
  assert.equal(canonicalTargetSlug(ROUTE, "https://nezamy.sa/blog/other-post"), "other-post");
  assert.equal(articleUrl(ROUTE), `https://nezamy.sa/blog/${ROUTE}`);
  assert.equal(safeDecode("%E0%A4%A"), "%E0%A4%A", "a malformed escape does not throw");
});

test("movedSlugCandidates: only for a non-ASCII slug; decoded and encoded spellings, with and without '/'", () => {
  assert.equal(movedSlugCandidates(ROUTE), null);
  assert.equal(movedSlugCandidates(""), null);
  const ar = "تأسيس-شركة-في-السعودية";
  const fromDecoded = movedSlugCandidates(ar);
  const fromEncoded = movedSlugCandidates(encodeURIComponent(ar));
  assert.ok(fromDecoded && fromEncoded);
  assert.deepEqual(fromEncoded, fromDecoded, "the route may pass either form");
  assert.ok(fromDecoded.includes(`https://nezamy.sa/blog/${ar}`));
  assert.ok(fromDecoded.includes(`https://nezamy.sa/blog/${ar}/`));
  assert.ok(fromDecoded.includes(`https://nezamy.sa/blog/${encodeURIComponent(ar)}`));
  assert.equal(movedSlugCandidates("أ/ب"), null);
});

test("the article's canonical, og:url, JSON-LD and share link are the checked address; older addresses 308", () => {
  const page = read("./[slug]/page.tsx");
  assert.doesNotMatch(page, /row\.canonical_url \|\|/, "the stored value is never used unchecked");
  assert.match(page, /const url = load\.canonical;/);
  assert.match(page, /alternates: \{ canonical: url \}/);
  assert.match(page, /openGraph: \{[\s\S]*?\burl,/);
  assert.match(page, /url: load\.canonical,/, "JSON-LD");
  assert.match(page, /const article = rowToDetail\(row, load\.canonical\);/, "share links");
  assert.match(page, /canonical_url: canonical,/);
  assert.match(page, /const target = canonicalTargetSlug\(row\.slug, row\.canonical_url\);/);
  assert.match(page, /\.eq\("slug", target\)\s*\.eq\("status", "published"\)/, "another article only when published");
  assert.match(page, /if \(load\.status === "moved"\) permanentRedirect\(`\/blog\/\$\{load\.slug\}`\);/);
  assert.match(page, /\.in\("canonical_url", candidates\)/);
  // No author address: there are no author pages.
  assert.doesNotMatch(page, /author_url: row\.author_url,\s*author_credentials/);
});

/* ── One <h1>; JSON-LD ────────────────────────────────────────────────── */

test("an article has one <h1>: the title; the body's «# » heading is an <h2>", () => {
  const view = read("./[slug]/ArticleView.tsx");
  assert.equal((view.match(/<h1\b/g) ?? []).length, 1);
  assert.match(view, /<h1 className=\{`text-2xl font-black/);
  assert.match(view, /if \(line\.startsWith\("# "\) && !line\.startsWith\("## "\)\) \{[\s\S]*?out\.push\(<h2 key=\{key\+\+\}/);
  // The visible breadcrumb's category links to its page.
  assert.match(view, /<Link href=\{`\/blog\/category\/\$\{categorySlug\}`\}/);
  // The cover is the page's first image: loaded first.
  assert.match(view, /src=\{article\.cover\}[\s\S]{0,400}?priority/);
});

const POST = {
  url: `https://nezamy.sa/blog/${ROUTE}`,
  title: "شروط تأسيس شركة في السعودية",
  description: "d",
  cover: "https://example.invalid/c.webp",
  published_at: "2026-04-14T00:00:00+00:00",
  date_modified: "2026-07-04",
  authorName: "أ.د/ أشرف",
  authorCredentials: "أستاذ دكتور بكلية الحقوق",
  aeo_pairs: [{ question: "س؟", answer: "ج." }],
  categoryLabel: "الأنظمة التجارية والشركات والإفلاس",
  categorySlug: "commercial",
};

test("buildBlogPostingJsonLd: a BlogPosting, one FAQPage at most, a valid breadcrumb, no author URL", () => {
  const blocks = buildBlogPostingJsonLd(POST) as any[];
  const types = blocks.map((b) => b["@type"]);
  assert.deepEqual(types, ["BlogPosting", "FAQPage", "BreadcrumbList"]);
  const [post, faq, crumbs] = blocks;
  assert.equal(post["@id"], `${POST.url}#article`);
  assert.equal(post.url, POST.url);
  assert.deepEqual(post.mainEntityOfPage, { "@type": "WebPage", "@id": POST.url });
  assert.equal(post.inLanguage, "ar");
  assert.equal(post.articleSection, POST.categoryLabel);
  assert.equal(post.publisher["@id"], "https://nezamy.sa/#organization");
  assert.deepEqual(post.author, { "@type": "Person", name: POST.authorName, description: POST.authorCredentials });
  assert.equal(faq.mainEntity.length, 1);
  const items = crumbs.itemListElement;
  assert.deepEqual(items.map((c: any) => c.item), [
    "https://nezamy.sa/",
    "https://nezamy.sa/blog",
    "https://nezamy.sa/blog/category/commercial",
    POST.url,
  ]);
  assert.deepEqual(items.map((c: any) => c.position), [1, 2, 3, 4]);
  assert.doesNotMatch(JSON.stringify(blocks), /\/team\/|LegalArticle|HowTo|LegalService|Legislation/);
});

test("buildBlogPostingJsonLd: no pairs → no FAQPage; a category with no page → no crumb without an address", () => {
  const blocks = buildBlogPostingJsonLd({ ...POST, aeo_pairs: null, categorySlug: null }) as any[];
  assert.deepEqual(blocks.map((b) => b["@type"]), ["BlogPosting", "BreadcrumbList"]);
  for (const c of blocks[1].itemListElement) assert.ok(c.item, c.name);
  assert.equal(blocks[1].itemListElement.length, 3);
  const junk = buildBlogPostingJsonLd({ ...POST, aeo_pairs: [null as any, { question: "", answer: "x" }] }) as any[];
  assert.equal(junk.filter((b) => b["@type"] === "FAQPage").length, 0);
  assert.doesNotMatch(serializeJsonLd(buildBlogPostingJsonLd({ ...POST, title: "</script>" })[0]), /<\/script>/);
});

test("ArticleJsonLd takes no schema_type and no author URL: the builder decides", () => {
  const code = strip(readFileSync(new URL("../../components/ArticleJsonLd.tsx", import.meta.url), "utf8"));
  assert.match(code, /buildBlogPostingJsonLd\(\{/);
  assert.doesNotMatch(code, /schema_type|author_url|canonical_url/);
});
