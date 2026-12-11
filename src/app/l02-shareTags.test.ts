/**
 * L-02 (owner package 12-10): every public page carries og:title,
 * og:description, og:image, og:url and og:type, and the matching twitter:*.
 *
 * Next merges metadata SHALLOWLY: a page with no openGraph of its own
 * inherits the root layout's (the site's generic title, and no og:url — the
 * root states none on purpose), and a page that sets its own openGraph loses
 * every root field it does not repeat (/ lost og:type that way). So the
 * nearest file that sets a page's metadata must set its openGraph too —
 * through a builder of src/lib/seo.ts (tested below for url, type and image)
 * or a literal that names url, type and images itself.
 *
 * Source-read for the pages (they import Next and "@/", which node:test
 * cannot load); the builders and the issue page's HTML are run for real.
 *
 * Negative control (ac25579a): /journal had its own title and no openGraph
 * (the root's tags, no og:url) and / had no og:type — both route tests fail;
 * shareMetadata and the issue page's share tags did not exist.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/l02-shareTags.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { BASE_URL, DEFAULT_OG, DEFAULT_OG_SIZE, buildLibraryMetadata, buildMetadata, shareMetadata } from "../lib/seo.ts";
import { issueShare, renderIssueHtml } from "../lib/journal/journalRender.ts";

const APP = new URL("./", import.meta.url);
const read = (rel: string) => readFileSync(new URL(rel, APP), "utf8").replace(/\r\n/g, "\n");
const has = (rel: string) => existsSync(new URL(rel, APP));
// Drop block and line comments so a comment can explain without counting.
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");

/* ── the routes ─────────────────────────────────────────────────────────── */

/** Every static route sitemap.ts lists. */
function sitemapRoutes(): string[] {
  const src = read("./sitemap.ts");
  const block = src.slice(src.indexOf("const publicRoutes"), src.indexOf("const BETA_HIDDEN_ROUTES"));
  return [...block.matchAll(/\{ url: "([^"]+)" \}/g)].map((m) => m[1]);
}

/** Public pages the sitemap does not list (noindex landing pages, hubs, the journal). */
const EXTRA_ROUTES = [
  "/journal",
  "/laws-offer",
  "/laws-offer-terms",
  "/founder-terms",
  "/lawyers/in",
  "/laws/books",
  "/laws/orders",
  "/precedents",
  "/laws/subscribe",
  "/book/consultation",
];

/** The public page families with an id in the address (no literal path to compare). */
const DYNAMIC_ROUTES = [
  "/blog/[slug]",
  "/blog/category/[slug]",
  "/blog/page/[page]",
  "/laws/[slug]",
  "/laws/page/[n]",
  "/laws/orders/[slug]",
  "/laws/orders/page/[n]",
  "/laws/books/page/[n]",
  "/precedents/[slug]",
  "/precedents/page/[n]",
  "/book/[slug]",
  "/lawyers/in/[city]",
];

/** The folder (relative to src/app, ending in "/") whose page.tsx serves `route`, through route groups. */
function pageDir(route: string): string {
  const groups = (dir: string) =>
    has(dir || "./") ? readdirSync(new URL(dir || "./", APP)).filter((n) => /^\(.+\)$/.test(n)) : [];
  const find = (dir: string, segs: string[]): string | null => {
    if (segs.length === 0) {
      if (has(`${dir}page.tsx`)) return dir;
      for (const g of groups(dir)) {
        const hit = find(`${dir}${g}/`, []);
        if (hit !== null) return hit;
      }
      return null;
    }
    const [head, ...rest] = segs;
    if (has(`${dir}${head}`)) {
      const hit = find(`${dir}${head}/`, rest);
      if (hit !== null) return hit;
    }
    for (const g of groups(dir)) {
      const hit = find(`${dir}${g}/`, segs);
      if (hit !== null) return hit;
    }
    return null;
  };
  const dir = find("", route.split("/").filter(Boolean));
  assert.ok(dir !== null, `${route}: no page.tsx`);
  return dir;
}

const SETS_METADATA = /export (const metadata\b|async function generateMetadata|function generateMetadata)/;

/** The nearest file that sets the route's metadata: its page, else the closest layout up to the root. */
function nearestMetadataFile(route: string): string {
  const dir = pageDir(route);
  const candidates = [`${dir}page.tsx`];
  const parts = dir.split("/").filter(Boolean);
  for (let i = parts.length; i >= 0; i--) candidates.push(`${parts.slice(0, i).map((p) => `${p}/`).join("")}layout.tsx`);
  const file = candidates.find((f) => has(f) && SETS_METADATA.test(read(f)));
  assert.ok(file, `${route}: no metadata anywhere`);
  return file;
}

/** The text of the first `openGraph: { … }` literal, or null. */
function openGraphLiteral(src: string): string | null {
  const start = src.indexOf("openGraph: {");
  if (start < 0) return null;
  let depth = 0;
  for (let i = src.indexOf("{", start); i < src.length; i++) {
    if (src[i] === "{") depth++;
    if (src[i] === "}" && --depth === 0) return src.slice(start, i + 1);
  }
  return null;
}

const BUILDER = /\b(buildMetadata|shareMetadata|libraryHubMetadata|libraryDocMetadata)\(/;

/** The route's nearest metadata file sets a full openGraph (+ twitter), for its own address. */
function assertShareTags(route: string, { literalPath }: { literalPath: boolean }) {
  const file = nearestMetadataFile(route);
  const src = strip(read(file));
  const og = openGraphLiteral(src);
  const where = `${route} (${file})`;
  assert.ok(file !== "layout.tsx", `${where}: inherits the root layout's generic openGraph (no og:url)`);
  if (og && !/\.\.\.\w+\.openGraph\b/.test(og)) {
    // A literal of its own: url, type and the image, and a twitter block beside it.
    assert.match(og, /\burl\s*[:,]/, `${where}: og:url`);
    assert.match(og, /\btype\s*:/, `${where}: og:type`);
    assert.match(og, /\bimages\s*:/, `${where}: og:image`);
    assert.match(src, /\btwitter\s*:\s*\{/, `${where}: twitter:*`);
  } else {
    assert.match(src, BUILDER, `${where}: sets no openGraph (the parent's url and title would show)`);
  }
  if (literalPath) {
    // A literal path in that file must be the route's own (not a parent's og:url).
    const paths = [...src.matchAll(/\bpath:\s*"([^"]*)"|servicePageSeo\("([^"]+)"\)/g)].map((m) => m[1] ?? m[2]);
    if (paths.length) {
      const own = route === "/" ? ["", "/"] : [route];
      assert.ok(paths.some((p) => own.includes(p)), `${where}: its path is ${JSON.stringify(paths)}, not ${route}`);
    }
  }
}

test("L-02: the sitemap's static routes and the other public pages each set full share tags for their own address", () => {
  const routes = sitemapRoutes();
  assert.ok(routes.length > 40, `sitemap.ts lists ${routes.length} routes`);
  for (const r of ["/", "/pricing", "/about", "/laws", "/blog", "/services", "/founder", "/contact", "/faq", "/terms", "/privacy", "/refund-policy"]) {
    assert.ok(routes.includes(r), `${r} is in the sitemap list`);
  }
  for (const route of [...routes, ...EXTRA_ROUTES]) assertShareTags(route, { literalPath: true });
});

test("L-02: the public page families with an id in the address set full share tags", () => {
  for (const route of DYNAMIC_ROUTES) assertShareTags(route, { literalPath: false });
});

/* ── the builders behind those files ───────────────────────────────────── */

type Og = { title?: string; description?: string; url?: string; type?: string; siteName?: string; images?: Array<{ url: string; width?: number; height?: number }> };
type Tw = { card?: string; title?: string; description?: string; images?: string[] };

function assertFull(meta: { openGraph?: unknown; twitter?: unknown }, url: string) {
  const og = meta.openGraph as Og;
  const tw = meta.twitter as Tw;
  assert.ok(og.title && og.description, "og:title, og:description");
  assert.equal(og.url, url);
  assert.ok(og.type, "og:type");
  assert.equal(og.images?.[0]?.url, DEFAULT_OG);
  assert.deepEqual({ width: og.images?.[0]?.width, height: og.images?.[0]?.height }, { ...DEFAULT_OG_SIZE });
  assert.equal(tw.card, "summary_large_image");
  assert.equal(tw.title, og.title);
  assert.equal(tw.description, og.description);
  assert.deepEqual(tw.images, [DEFAULT_OG]);
}

test("L-02: buildMetadata, buildLibraryMetadata and shareMetadata each give url, type, image and the matching twitter", () => {
  assertFull(buildMetadata({ titleAr: "الأسعار", descriptionAr: "الباقات.", path: "/pricing" }), "https://nezamy.sa/pricing");
  assertFull(buildLibraryMetadata({ kind: "law", id: "nizam", name: "نظام العمل", description: "تنظيم العمل." }), "https://nezamy.sa/laws/nizam");
  const home = shareMetadata({ title: "نظامي | الرئيسية", description: "وصف.", path: "" });
  assertFull(home, BASE_URL);
  assert.equal((home.openGraph as Og).type, "website");
  assert.equal((home.openGraph as Og).siteName, "نظامي");
  assert.equal((shareMetadata({ title: "ت", description: "و", path: "/x", type: "article" }).openGraph as Og).type, "article");
});

/* ── the pages the owner named ─────────────────────────────────────────── */

test("L-02: / keeps its title and descriptions and gains og:type, site name and locale (shareMetadata)", () => {
  const src = strip(read("./page.tsx"));
  const meta = src.slice(src.indexOf("export const metadata"), src.indexOf("import HomeRedirectGuard"));
  assert.match(meta, /title: "نظامي \| منصة الخدمات القانونية الذكية في السعودية",\n\s*description: HOME_DESCRIPTION,/);
  assert.match(meta, /\.\.\.shareMetadata\(\{\n\s*title: "نظامي \| منصة الخدمات القانونية الذكية في السعودية",\n\s*description: "استشارات قانونية فورية، صياغة عقود بالذكاء الاصطناعي، وتمثيل قضائي — كل ما تحتاجه في منصة واحدة\.",\n\s*path: "",/);
  assert.doesNotMatch(meta, /openGraph:/, "no hand-written openGraph left to lose a root field");
});

test("L-02: /journal keeps its title and description and gets its own openGraph (buildMetadata)", () => {
  const src = read("./journal/page.tsx");
  const start = src.indexOf("buildMetadata({");
  assert.ok(start > 0, "journal/page.tsx calls buildMetadata({…})");
  let depth = 0;
  let end = start + "buildMetadata(".length;
  for (; end < src.length; end++) {
    if (src[end] === "{") depth++;
    if (src[end] === "}" && --depth === 0) break;
  }
  const meta = buildMetadata(new Function(`return (${src.slice(start + "buildMetadata(".length, end + 1)});`)());
  assert.equal(meta.title, "المجلة التشريعية | نظامي");
  assert.equal(meta.description, "أحدث الأخبار التشريعية في المملكة العربية السعودية، والعدد الشهري لمجلة نظامي التشريعية.");
  assertFull(meta, "https://nezamy.sa/journal");
});

/* ── /journal/issues/[id]: raw HTML, so the tags are printed by hand ────── */

const ISSUE = { id: "0b1c2d3e-0000-4000-8000-000000000000", title: 'مجلة نظامي التشريعية — عدد "نوفمبر"', period_month: "2026-11-01", social_path: null as string | null };
const metaContent = (html: string, attr: "property" | "name", key: string) =>
  html.match(new RegExp(`<meta ${attr}="${key}" content="([^"]*)">`))?.[1];

test("L-02: the issue page prints og:* and twitter:* for its own address (escaped), the default picture at its size", () => {
  const html = renderIssueHtml({ title: ISSUE.title, periodMonth: ISSUE.period_month, entries: [], viewer: "visitor", share: issueShare(ISSUE) });
  const url = `https://nezamy.sa/journal/issues/${ISSUE.id}`;
  assert.equal(metaContent(html, "property", "og:title"), "مجلة نظامي التشريعية — عدد &quot;نوفمبر&quot;");
  assert.ok(metaContent(html, "property", "og:description"), "og:description");
  assert.equal(metaContent(html, "property", "og:url"), url);
  assert.equal(metaContent(html, "property", "og:type"), "article");
  assert.equal(metaContent(html, "property", "og:site_name"), "نظامي");
  assert.equal(metaContent(html, "property", "og:image"), DEFAULT_OG);
  assert.equal(metaContent(html, "property", "og:image:width"), String(DEFAULT_OG_SIZE.width));
  assert.equal(metaContent(html, "property", "og:image:height"), String(DEFAULT_OG_SIZE.height));
  assert.equal(metaContent(html, "name", "twitter:card"), "summary_large_image");
  assert.equal(metaContent(html, "name", "twitter:title"), metaContent(html, "property", "og:title"));
  assert.equal(metaContent(html, "name", "twitter:description"), metaContent(html, "property", "og:description"));
  assert.equal(metaContent(html, "name", "twitter:image"), DEFAULT_OG);
  // the tags sit in the <head>, and the page stays noindex
  assert.ok(html.indexOf('property="og:title"') < html.indexOf("</head>"));
  assert.match(html, /<meta name="robots" content="noindex">/);
});

test("L-02: the issue's own share card (social_path) is its picture, with no guessed size; a bad path is ignored", () => {
  const social = issueShare({ ...ISSUE, social_path: "/journal/2026-11/social_card.png" });
  const html = renderIssueHtml({ title: ISSUE.title, periodMonth: ISSUE.period_month, entries: [], viewer: "visitor", share: social });
  assert.equal(metaContent(html, "property", "og:image"), "https://nezamy.sa/journal/2026-11/social_card.png");
  assert.equal(metaContent(html, "property", "og:image:width"), undefined);
  assert.equal(issueShare({ ...ISSUE, social_path: "https://evil.example/x.png" }).image.url, DEFAULT_OG);
});

test("L-02: the PDF render prints no share tag; only the page route passes them", () => {
  const pdf = renderIssueHtml({ title: ISSUE.title, periodMonth: ISSUE.period_month, entries: [], viewer: "visitor", forPdf: true });
  assert.doesNotMatch(pdf, /og:|twitter:/);
  const page = strip(read("./journal/issues/[id]/route.ts"));
  assert.match(page, /share: issueShare\(view\.issue\)/);
  const pdfRoute = strip(readFileSync(new URL("./api/v1/journal/issues/[id]/pdf/route.ts", APP), "utf8"));
  assert.doesNotMatch(pdfRoute, /share:|issueShare/);
});
