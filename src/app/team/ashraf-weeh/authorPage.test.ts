/**
 * /team/ashraf-weeh and the places that point at it (owner decision ٢٦٠,
 * batch seo2): the page's JSON-LD, its cached article read and its failure
 * policy, the sitemap, robots and private-path rules, the old address's
 * redirect, the «من نحن» entry and the article page's byline and «راجعه»
 * line. Source-read where a .tsx cannot load under node --test.
 *
 * Negative controls (run on 5b26f220, before this batch): the page, the
 * redirect and ./_profile.ts did not exist (every test fails on read/import);
 * sitemap.ts had no /team entry; about/page.tsx printed «أ. أشرف ويح —
 * المدير التقني والتشغيلي»; ArticleView printed no «راجعه» line and the
 * seal beside every byline with credentials.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/team/ashraf-weeh/authorPage.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { ASHRAF_WEEH } from "../../../constants/authors.ts";
import { BIO_SECTIONS, PAGE_TITLE_AR, WORKS_AR, buildAuthorProfileJsonLd } from "./_profile.ts";
import { isPrivatePath } from "../../../lib/publicSeo/privatePages.ts";
import { buildRobotsTxt } from "../../../lib/publicSeo/robotsTxt.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");

test("JSON-LD: a ProfilePage whose Person has the articles' @id, the owner's description and sameAs; a breadcrumb", () => {
  const [page, crumbs] = buildAuthorProfileJsonLd() as any[];
  assert.equal(page["@type"], "ProfilePage");
  assert.equal(page.url, "https://nezamy.sa/team/ashraf-weeh");
  const person = page.mainEntity;
  assert.equal(person["@type"], "Person");
  assert.equal(person["@id"], ASHRAF_WEEH.personId);
  assert.equal(person.name, "أ.د. أشرف ويح");
  assert.equal(person.alternateName, "Dr. Ashraf Weeh");
  assert.equal(person.description, "محامٍ مصري بدرجة نقض وأستاذ جامعي");
  assert.equal(person.url, ASHRAF_WEEH.url);
  assert.deepEqual(person.sameAs, ["https://drashrafweeh.com"]);
  assert.equal(crumbs["@type"], "BreadcrumbList");
  assert.deepEqual(crumbs.itemListElement.map((c: any) => c.item), [
    "https://nezamy.sa/",
    "https://nezamy.sa/about",
    "https://nezamy.sa/team/ashraf-weeh",
  ]);
  assert.equal(PAGE_TITLE_AR, "أ.د. أشرف ويح — محامٍ مصري بدرجة نقض وأستاذ جامعي");
});

test("the bio holds only the facts kept from his site: no consultancy title, no year or count", () => {
  const all = [...BIO_SECTIONS.flatMap((s) => [...s.itemsAr, ...s.itemsEn, s.titleAr, s.titleEn]), ...WORKS_AR].join("\n");
  assert.doesNotMatch(all, /مستشار|consultant|مرخ|licensed|المملكة|سعود|Saudi/iu);
  assert.doesNotMatch(all, /\d|[٠-٩]/u, "no years or counts");
  assert.match(all, /جامعة طنطا/);
  assert.match(all, /بدرجة النقض والإدارية العليا في جمهورية مصر العربية/);
});

test("the page: server-rendered, its own head and canonical, ISR on a short literal window, one cached read", () => {
  const page = strip(read("./page.tsx"));
  assert.doesNotMatch(page, /^"use client"/m);
  assert.match(page, /export const revalidate = 300;/);
  assert.match(page, /buildMetadata\(\{\s*titleAr: PAGE_TITLE_AR,\s*descriptionAr: PAGE_DESCRIPTION_AR,\s*path: PROFILE\.path,/);
  assert.match(page, /await loadAuthorArticles\(ASHRAF_WEEH_STORED_NAMES, isAshrafWeehName\)/);
  assert.match(page, /type="application\/ld\+json" dangerouslySetInnerHTML=\{\{ __html: serializeJsonLd\(block\) \}\}/);
  const listItems = read("../../blog/_listItems.ts");
  assert.match(listItems, /export const BLOG_LIST_REVALIDATE = 300;/, "the page's literal is the blog's window");
});

test("the article read: cached, capped, filtered to his names, a run-time failure throws, the build has no list", () => {
  const data = strip(read("../../blog/_blogData.ts"));
  const fn = data.slice(data.indexOf("const readAuthorPage"), data.indexOf("export async function loadAuthorArticles"));
  assert.match(fn, /unstable_cache\(/);
  assert.match(fn, /\.select\(BLOG_LIST_COLUMNS, \{ count: "exact" \}\)/);
  assert.match(fn, /\.eq\("status", "published"\)/);
  assert.match(fn, /\.in\("author_name", \[\.\.\.names\]\)/);
  assert.match(fn, /\.range\(0, BLOG_PAGE_SIZE - 1\)/);
  assert.match(fn, /if \(error\) throw new Error/);
  assert.match(fn, /\{ revalidate: BLOG_LIST_REVALIDATE, tags: \["blog-list"\] \}/);
  const load = data.slice(data.indexOf("export async function loadAuthorArticles"));
  assert.match(load, /rows\.filter\(\(row\) => isAuthor\(row\.author_name\)\)/);
  assert.match(load, /if \(blogListReadFailure\(process\.env\.NEXT_PHASE\) === "client-list"\) \{[\s\S]*?return \{ kind: "unavailable" \};[\s\S]*?\}\s*throw err;/);
  const view = strip(read("./AuthorProfileView.tsx"));
  // No list (the build) is a sentence and a link to the blog, never an empty list.
  assert.match(view, /articles && articles\.length > 0 \?/);
  assert.match(view, /تجد مقالاته في المدونة القانونية\./);
});

test("sitemap lists the page; it is public for robots and for the private-page rules", () => {
  const sitemap = read("../../sitemap.ts");
  assert.match(sitemap, /\{ url: "\/team\/ashraf-weeh" \},/);
  assert.equal(isPrivatePath("/team/ashraf-weeh"), false);
  assert.equal(isPrivatePath("https://nezamy.sa/team/ashraf-weeh"), false);
  const robots = buildRobotsTxt();
  assert.doesNotMatch(robots, /Disallow: \/team/);
});

test("the older address /team/ashraf-abdelrazek moves permanently to his page", () => {
  const moved = strip(read("../ashraf-abdelrazek/page.tsx"));
  assert.match(moved, /permanentRedirect\(ASHRAF_WEEH\.path\)/);
});

test("«من نحن»: his entry is the profile (name, description, link to his page), not «المدير التقني والتشغيلي»", () => {
  const about = strip(read("../../about/page.tsx"));
  assert.doesNotMatch(about, /أ\. أشرف ويح|Ashraf Wih|المدير التقني والتشغيلي|CTO & COO/);
  assert.match(about, /nameAr: ASHRAF_WEEH\.nameAr, nameEn: ASHRAF_WEEH\.nameEn, titleAr: ASHRAF_WEEH\.descriptionAr, titleEn: ASHRAF_WEEH\.descriptionEn,[^\n]*href: ASHRAF_WEEH\.path/);
  assert.match(about, /\{member\.href && \(\s*<Link\s+href=\{member\.href\}/);
});

test("the article byline: his name links to his page on this site (same tab); «راجعه» only for a named reviewer; no seal beside the profile", () => {
  const view = strip(read("../../blog/[slug]/ArticleView.tsx"));
  assert.match(view, /const profileHref = article\.author\.slug \? `\/team\/\$\{article\.author\.slug\}` : null;/);
  assert.match(view, /<Link href=\{profileHref\}/);
  // Still the one new-tab link: the share buttons (N1.5).
  assert.equal((view.match(/target="_blank"/g) ?? []).length, 1);
  assert.match(view, /const showSeal = Boolean\(authorTitle\) && !profileHref;/);
  assert.equal((view.match(/\{showSeal \? <SealCheck/g) ?? []).length, 2);
  assert.doesNotMatch(view, /\{authorTitle \? <SealCheck/);
  assert.match(view, /\{reviewerName && \(\s*<p[^>]*>\{isRTL \? "راجعه:" : "Reviewed by:"\} \{reviewerName\}<\/p>/);
});
