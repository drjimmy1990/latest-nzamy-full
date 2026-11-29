/**
 * Batch seo1 (meta row): per-route <head>, sitemap.xml, the sitemap index,
 * the service-page FAQs and the /services/labor links.
 *
 * Source-read where the file imports Next or "@/" (node:test cannot load
 * it); the pure helpers are loaded for real.
 *
 * Negative controls (each run against the base commit's files, then put
 * back): the /ai, /ai/monitor, /ai/procedures, /pro, /academy/quiz and
 * /ai-disclaimer heads did not exist (the head tests fail); sitemap.ts gave
 * every static route `lastModified: today`, priority and changefreq, listed
 * /laws/companies-law and /ai/collector and had no revalidate (the sitemap
 * tests fail); the FAQ answers were added on click (`{openFaq === i && (`,
 * the FAQ test fails); the labor page linked /services/lawyers, /ai/consult
 * and /dashboard/… for everyone (the labor test fails).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/seo1-meta.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { buildMetadata } from "../lib/seo.ts";
import { isBuildPhase, sitemapReadFailed } from "../lib/publicSeo/sitemapRead.ts";
import { buildSitemapIndexXml, sitemapIndexUrls } from "../lib/publicSeo/sitemapIndex.ts";
import { buildRobotsTxt } from "../lib/publicSeo/robotsTxt.ts";
import { librarySitemapUrls } from "../lib/library/libraryMetadata.ts";
import { isPrivatePath } from "../lib/publicSeo/privatePages.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

/* ── per-route <head> ── */

/** The buildMetadata({...}) call of a server file, evaluated for real. */
function headOf(rel: string): ReturnType<typeof buildMetadata> {
  const src = read(rel);
  assert.doesNotMatch(src, /^\s*["']use client["']/m, `${rel} must be a server file`);
  const start = src.indexOf("buildMetadata({");
  assert.ok(start > 0, `${rel}: no buildMetadata({…})`);
  let depth = 0;
  let end = start + "buildMetadata(".length;
  for (; end < src.length; end++) {
    if (src[end] === "{") depth++;
    if (src[end] === "}" && --depth === 0) break;
  }
  const literal = src.slice(start + "buildMetadata(".length, end + 1);
  // eslint-disable-next-line no-new-func
  const options = new Function(`return (${literal});`)();
  return buildMetadata(options);
}

const INDEXED: Array<[string, string]> = [
  ["./ai/page.tsx", "/ai"],
  ["./ai/monitor/layout.tsx", "/ai/monitor"],
  ["./ai/procedures/layout.tsx", "/ai/procedures"],
  ["./pro/layout.tsx", "/pro"],
  ["./academy/quiz/layout.tsx", "/academy/quiz"],
  ["./ai-disclaimer/layout.tsx", "/ai-disclaimer"],
];

const NOINDEX: Array<[string, string]> = [
  ["./ai/collector/layout.tsx", "/ai/collector"],
  ["./ai/global/layout.tsx", "/ai/global"],
  ["./ai/mail-advisor/layout.tsx", "/ai/mail-advisor"],
  ["./ai/transcriber/layout.tsx", "/ai/transcriber"],
  ["./ai/letter-drafter/layout.tsx", "/ai/letter-drafter"],
  ["./ai/micro/layout.tsx", "/ai/micro"],
];

const ROOT_TITLE = "نظامي - المنصة القانونية الذكية في السعودية";

test("seo1: /ai, its public tools, /pro, /academy/quiz and /ai-disclaimer have their own head and canonical", () => {
  const titles = new Set<string>();
  for (const [file, path] of INDEXED) {
    const m = headOf(file);
    assert.equal((m.alternates as { canonical?: string }).canonical, `https://nezamy.sa${path}`, file);
    assert.equal((m.openGraph as { url?: string }).url, `https://nezamy.sa${path}`, file);
    assert.deepEqual(m.robots, { index: true, follow: true }, file);
    assert.notEqual(m.title, ROOT_TITLE, file);
    // «… | نظامي», or a title that already names the brand as a word (seo1 review: pageTitle).
    assert.match(String(m.title), / \| نظامي$|(?<![\p{L}\p{M}\p{N}])نظامي(?![\p{L}\p{M}\p{N}])/u, file);
    assert.ok(String(m.description).length >= 50, `${file}: description too short`);
    titles.add(String(m.title));
  }
  assert.equal(titles.size, INDEXED.length, "no two share a title");
});

test("seo1: the app screens and «قريباً» screens under /ai say noindex, with their own canonical", () => {
  for (const [file, path] of NOINDEX) {
    const m = headOf(file);
    assert.deepEqual(m.robots, { index: false, follow: false }, file);
    assert.equal((m.alternates as { canonical?: string }).canonical, `https://nezamy.sa${path}`, file);
  }
  for (const name of ["compare", "legal-translate"]) {
    const src = read(`./ai/${name}/layout.tsx`);
    assert.match(src, /robots: \{ index: false, follow: false \}/, name);
    assert.match(src, new RegExp(`canonical: "https://nezamy\\.sa/ai/${name}"`), name);
  }
});

test("seo1: /ai/disclaimer repeats /ai-disclaimer and points its canonical there", () => {
  const m = headOf("./ai/disclaimer/layout.tsx");
  assert.equal((m.alternates as { canonical?: string }).canonical, "https://nezamy.sa/ai-disclaimer");
});

test("seo1: the /ai hub is a server wrapper; the hub itself (a client component) moved to _hub/AiHub.tsx", () => {
  const page = read("./ai/page.tsx");
  assert.match(page, /import AiHub from "\.\/_hub\/AiHub";/);
  // seo3: the hub sits in the first-paint wrapper (aiFirstPaint.test.ts).
  assert.match(page, /<div data-ai-guest="">\s*<AiHub \/>\s*<\/div>/);
  assert.match(read("./ai/_hub/AiHub.tsx"), /^"use client";/);
  // The /ai layout stays a client component with no head of its own (a head
  // there would hand /ai's canonical to every tool under it).
  assert.doesNotMatch(read("./ai/layout.tsx"), /export const metadata|generateMetadata/);
});

/* ── sitemap.xml ── */

const sitemap = read("./sitemap.ts");
const urls = [...sitemap.matchAll(/\{ url: "([^"]+)"/g)].map((m) => m[1]);

test("seo1: no build date, priority or changefreq in sitemap.xml", () => {
  assert.doesNotMatch(sitemap, /new Date\(/);
  assert.doesNotMatch(sitemap, /\btoday\b/);
  assert.doesNotMatch(sitemap, /priority:|changeFrequency:/);
  // The blog keeps its real dates.
  assert.match(sitemap, /lastModified: row\.date_modified \|\| row\.updated_at \|\| row\.published_at \|\| undefined,/);
});

test("seo1: sitemap.xml is rebuilt hourly (ISR), and a failed blog read never caches a blog-less copy", () => {
  assert.match(sitemap, /^export const revalidate = 3600;$/m);
  assert.match(sitemap, /if \(read\.error\) return sitemapReadFailed\("blog", read\.error\.message\);/);
  assert.match(sitemap, /return sitemapReadFailed\("blog", err instanceof Error \? err\.message : String\(err\)\);/);
  // At run time the failure throws (Next keeps the previous copy) …
  assert.throws(() => sitemapReadFailed("blog", "timeout", undefined), /blog read failed \(timeout\)/);
  assert.throws(() => sitemapReadFailed("blog", "timeout", "phase-production-server"));
  // … during `next build` it lists the static routes alone.
  assert.deepEqual(sitemapReadFailed("blog", "no database", "phase-production-build"), []);
  assert.equal(isBuildPhase("phase-production-build"), true);
  assert.equal(isBuildPhase(undefined), false);
});

test("seo1: /ai-disclaimer is listed; /ai/collector (noindex) and single laws are not", () => {
  assert.ok(urls.includes("/ai-disclaimer"));
  assert.ok(existsSync(new URL("./ai-disclaimer/layout.tsx", import.meta.url)), "listed only with its own head");
  assert.ok(!urls.includes("/ai/collector"));
  assert.ok(!urls.some((u) => u.startsWith("/laws/")), "laws.xml lists every law");
  // Every listed /ai page has an indexable head of its own.
  for (const u of urls.filter((x) => x === "/ai" || x.startsWith("/ai/"))) {
    const file = u === "/ai" ? "./ai/page.tsx" : `.${u}/layout.tsx`;
    assert.ok(existsSync(new URL(file, import.meta.url)), `${u}: ${file}`);
    assert.deepEqual(headOf(file).robots, { index: true, follow: true }, u);
  }
  assert.deepEqual(urls.filter(isPrivatePath), []);
});

/* ── the sitemap index ── */

test("seo1: /sitemap_index.xml names exactly the sitemaps robots.txt names, with no invented lastmod", () => {
  const robotsSitemaps = [...buildRobotsTxt().matchAll(/^Sitemap: (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(sitemapIndexUrls(), robotsSitemaps);
  assert.deepEqual(sitemapIndexUrls().slice(1), librarySitemapUrls());
  const xml = buildSitemapIndexXml();
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<sitemapindex xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.equal((xml.match(/<sitemap><loc>https:\/\/nezamy\.sa\/[^<]+<\/loc><\/sitemap>/g) ?? []).length, sitemapIndexUrls().length);
  assert.doesNotMatch(xml, /lastmod/);
  assert.equal(buildSitemapIndexXml(["https://nezamy.sa/a&b"]).includes("a&amp;b"), true);
  const route = read("./sitemap_index.xml/route.ts");
  assert.match(route, /export const dynamic = "force-static";/);
  assert.match(route, /"Content-Type": "application\/xml; charset=utf-8"/);
});

/* ── service-page FAQs ── */

const FAQ_PAGES = [
  "arbitration",
  "business/company-formation",
  "business/trademark",
  "consultations",
  "contracts",
  "legal-representation",
  "notary",
  "tracking",
];

test("seo1: every service-page FAQ answer is in the HTML, hidden while closed, not added on click", () => {
  for (const p of FAQ_PAGES) {
    const src = read(`./services/${p}/page.tsx`);
    assert.doesNotMatch(src, /\{openFaq === i && \(/, p);
    assert.match(src, /<div hidden=\{openFaq !== i\}>/, p);
    assert.match(src, /aria-expanded=\{openFaq === i\}/, p);
  }
  const shared = read("../components/services/ServiceComponents.tsx");
  assert.doesNotMatch(shared, /\{open && \(/);
  assert.match(shared, /<div hidden=\{!open\}>/);
});

/* ── /services/labor ── */

test("seo1: /services/labor links a visitor to the public consultation request, not to software, a login wall or «قريباً»", () => {
  const src = read("./services/labor/page.tsx");
  assert.doesNotMatch(src, /href="\/services\/lawyers"/, "the software-for-lawyers page");
  assert.doesNotMatch(src, /href="\/ai\/consult"/, "a sign-in page for a tool that is not available");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(code, /COMING_SOON_BADGE_AR|قريباً/);
  assert.doesNotMatch(src, /href="\/dashboard/, "no /dashboard link in the first HTML");
  assert.match(src, /const PUBLIC_CONSULTATION_REQUEST = '\/book\/consultation';/);
  assert.equal((src.match(/href=\{PUBLIC_CONSULTATION_REQUEST\}/g) ?? []).length, 2);
  // Owner ٤٤٣: a signed-in account keeps the request in its dashboard.
  assert.match(src, /const signedIn = !loading && isLoggedIn;/);
  assert.match(src, /const consultationHref = signedIn \? "\/dashboard\/client\/consultation\/new" : PUBLIC_CONSULTATION_REQUEST;/);
});
