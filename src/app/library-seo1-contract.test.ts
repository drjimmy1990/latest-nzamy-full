/**
 * Batch seo1 (library) — source contract for what reads the database or
 * renders on the server: the hubs, the sitemaps, the guard's pass-through and
 * the icon imports. Pinned by source, as library-seo-contract.test.ts does.
 *
 * Negative controls (run against the base commit 4c8b2df5):
 *   - the hub routes, libraryHubsServer.ts and taxonomyIcons.ts did not exist;
 *   - the library sitemap returned [] on a failed read (cached for 6 hours by
 *     `revalidate = 21600`) and set changeFrequency / priority;
 *   - /laws/(index)/page.tsx, LibraryHero.tsx and ListItems.tsx imported
 *     `* as PhosphorIcons` (ListItems looked an icon up by name on it);
 *   - isLawsHubPath / isPrecedentsHubPath did not exist (every hub path was
 *     under the section guard, which server-renders only a spinner).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { isLawReaderPath, isLawsHubPath, isOrderReaderPath, isCollectionReaderPath, isPrecedentsHubPath } from "../components/library/libraryGuardPaths.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");

const HUB_ROUTES: Array<[string, string, boolean]> = [
  ["./laws/page/[n]/page.tsx", "law", true],
  ["./laws/orders/page.tsx", "order", false],
  ["./laws/orders/page/[n]/page.tsx", "order", true],
  ["./laws/books/page.tsx", "book", false],
  ["./laws/books/page/[n]/page.tsx", "book", true],
  ["./precedents/page.tsx", "collection", false],
  ["./precedents/page/[n]/page.tsx", "collection", true],
];

test("every hub route renders on request through LibraryHubPage, with its own metadata", () => {
  for (const [file, kind, paged] of HUB_ROUTES) {
    const src = code(file);
    assert.match(src, /export const dynamic = "force-dynamic";/, file);
    assert.doesNotMatch(src, /^\s*["']use client["']/m, file);
    if (paged) {
      assert.match(src, new RegExp(`libraryHubMetadata\\("${kind}", n\\)`), file);
      assert.match(src, new RegExp(`<LibraryHubPage kind="${kind}" rawPage=\\{n\\} />`), file);
    } else {
      assert.match(src, new RegExp(`libraryHubMetadata\\("${kind}"\\)`), file);
      assert.match(src, new RegExp(`<LibraryHubPage kind="${kind}" />`), file);
    }
  }
  // /precedents is a hub now, not a redirect.
  assert.doesNotMatch(code("./precedents/page.tsx"), /redirect\(/);
  // /laws: page 1 under the catalogue, outside the catalogue's own guard, a screen reserved above it.
  const index = code("./laws/(index)/layout.tsx");
  assert.match(index, /export const dynamic = "force-dynamic";/);
  assert.ok(index.indexOf("<LibraryGuard>{children}</LibraryGuard>") > 0);
  // l21 (§2.2ن): a small link to /laws/page/1 replaces the list, still outside the guard.
  assert.ok(index.indexOf("<LawsIndexLink />") > index.indexOf("</LibraryGuard>"), "the index link sits outside the guard");
  assert.doesNotMatch(index, /<LawsIndexHub/, "the list of titles is not under the catalogue any more");
  // seo1 review: ONE site footer, printed after the list (negative control:
  // bd9a84f5 had the catalogue's own <Footer /> above the list, none here).
  assert.equal((index.match(/<Footer \/>/g) ?? []).length, 1);
  assert.ok(index.indexOf("<Footer />") > index.indexOf("<LawsIndexLink />"), "the footer follows the link");
  assert.doesNotMatch(code("./laws/(index)/page.tsx"), /<Footer|import Footer/, "the catalogue prints no footer of its own");
  assert.match(index, /<div className="min-h-screen">\s*<LibraryGuard>/);
});

test("a hub page: 404 for a bad or past-the-end number, /page/1 → the hub, nothing listed while closed", () => {
  const src = code("../components/library/LibraryHub.tsx");
  const page = src.slice(src.indexOf("export async function LibraryHubPage"), src.indexOf("export function LawsIndexLink"));
  assert.match(page, /const page = rawPage === undefined \? 1 : parseHubPage\(rawPage\);\s*if \(page === null\) notFound\(\);/);
  assert.match(page, /if \(rawPage !== undefined && page === 1 && kind !== "law"\) permanentRedirect\(hubRootPath\(kind\)\);/);
  assert.match(page, /if \(load\.status === "past-end"\) notFound\(\);/);
  assert.match(page, /load\.status === "closed" \? <ClosedHub kind=\{kind\} \/>/);
  // Closed → the hub's <head> is noindex too.
  assert.match(src, /noIndex: await hubLibraryClosed\(\),/);
  assert.doesNotMatch(page, /catch/, "a failed read is an error page, not an empty hub");
  // Under /laws (l21 §2.2ن): a plain link to the index, no read at all.
  const index = src.slice(src.indexOf("export function LawsIndexLink"), src.indexOf("export async function libraryHubMetadata"));
  assert.match(index, /<Link href=\{hubPagePath\("law", 1\)\}/);
  assert.doesNotMatch(index, /loadHubPage/);
  // Names and links only — no موجز, no description, no article text.
  const list = src.slice(src.indexOf("export function LibraryHubList"), src.indexOf("function ClosedHub"));
  assert.doesNotMatch(list, /description|summary|excerpt|\.text\b/);
  assert.match(list, /<Link href=\{it\.href\}[^>]*>\s*\{it\.name\}\s*<\/Link>/);
});

test("the hub read: cached count per kind, cached page per (kind, page, switch), named columns, the switch first", () => {
  const src = code("../lib/library/libraryHubsServer.ts");
  const read = code("../lib/library/libraryHubRead.ts");
  assert.match(src, /unstable_cache\(/);
  // The count's key has no page number; the page's key carries the Q96 switch (seo1 review S2).
  assert.match(src, /\["library-hub-total-v1", host, kind\]/);
  assert.match(src, /\["library-hub-v4", host, kind, String\(page\), reviewedOnly \? "r" : "a"\]/);
  assert.match(src, /revalidate: HUB_REVALIDATE_SECONDS/);
  // The switch is read outside the cached functions (its own 30-second memo).
  assert.match(src, /reviewedOnly: readSummariesReviewedOnly,/);
  assert.doesNotMatch(src.slice(src.indexOf("const readHubPage"), src.indexOf("const readClosed")), /readSummariesReviewedOnly/);
  assert.match(read, /if \(res\.error\) throw new HubReadError/);
  assert.match(read, /if \(typeof count !== "number"\) throw new HubReadError/);
  for (const sel of ['"slug, title, type"', '"id, title, type, summary_brief, summary_status"', '"id, title, type"', '"id, title"']) {
    assert.ok(read.includes(sel), sel);
  }
  assert.doesNotMatch(src + read, /select\("\*"\)|preamble|articles|principles|official_url|\bref\b|\bdate\b/);
  assert.match(read, /\.range\(from, to\)/);
  const load = src.slice(src.indexOf("export async function loadHubPage"));
  assert.match(load, /closed: \(\) => readClosed\(host\)/);
  // A decree's موجز names it only when it may be shown (Q96).
  assert.match(src, /summaryShown\(row\.summary_status, reviewedOnly\)/);
  assert.match(src, /publicDocumentTitle\(kind, \{ title: str\(row\.title\), type: str\(row\.type\), summary \}\)/);
});

test("the library sitemaps: rendered on request, cached data, a failed read throws, hubs listed, no changefreq / priority", () => {
  const src = code("./library-sitemaps/sitemap.ts");
  assert.match(src, /export const dynamic = "force-dynamic";/);
  assert.match(src, /unstable_cache\(\(\) => readEntries\(id\)/);
  assert.match(src, /if \(error\) throw new Error/);
  assert.doesNotMatch(src, /catch|changeFrequency|priority|lawDateModified/);
  assert.match(src, /rowUpdatedDay\(row\.updated_at\)/);
  assert.match(src, /\n  out\.push\(\{ url: hubPageUrl\(kind, 1\) \}\);/, "every hub's page 1, /laws/page/1 included (l21 §2.2ن)");
  const meta = code("../lib/library/libraryMetadata.ts");
  assert.doesNotMatch(meta, /changeFrequency|SITEMAP_PRIORITY/);
});

test("the guard lets exactly the hub paths through; readers and every other library page stay as they were", () => {
  for (const p of ["/laws", "/laws/", "/laws/page/2", "/laws/orders", "/laws/orders/page/12", "/laws/books", "/laws/books/page/3"]) {
    assert.equal(isLawsHubPath(p), true, p);
  }
  for (const p of ["/laws/my", "/laws/subscribe", "/laws/research", "/laws/labor-law", "/laws/orders/0015f634-bdd9-577a-ab2b-6513b52edefe", "/laws/page", "/laws/page/0", "/laws/page/x", "/laws/orders/page", "/laws/feqh-preview", "/laws/civil-procedure", "/laws/books/x", "/lawsx", "/precedents", null]) {
    assert.equal(isLawsHubPath(p), false, String(p));
  }
  for (const p of ["/precedents", "/precedents/page/2"]) assert.equal(isPrecedentsHubPath(p), true, p);
  for (const p of ["/precedents/FILE-10045000", "/precedents/judgment/x", "/precedents/page", "/laws"]) assert.equal(isPrecedentsHubPath(p), false, p);
  // The new folders are static siblings, never readers.
  for (const p of ["/laws/page", "/laws/books"]) assert.equal(isLawReaderPath(p), false, p);
  assert.equal(isCollectionReaderPath("/precedents/page"), false);
  assert.equal(isOrderReaderPath("/laws/orders/page/2"), false);
  const guard = code("../components/library/LibraryGuard.tsx");
  assert.match(guard, /if \(lawReaderGuardsItself && isLawsHubPath\(pathname\)\) return <>\{children\}<\/>;/);
  assert.match(guard, /if \(collectionReaderGuardsItself && isPrecedentsHubPath\(pathname\)\) return <>\{children\}<\/>;/);
});

test("a hub page is not a document read: no read-quota spend, no library API bucket", async () => {
  const { libraryQuotaTarget } = await import("../lib/library/readQuota.ts");
  const { libraryBudgetBuckets } = await import("../lib/rateLimitRoutes.ts");
  for (const p of ["/laws", "/laws/page/2", "/laws/orders", "/laws/orders/page/2", "/laws/books", "/laws/books/page/2", "/precedents", "/precedents/page/2"]) {
    assert.equal(libraryQuotaTarget("GET", p), null, p);
    assert.deepEqual(libraryBudgetBuckets("GET", p), [], p);
  }
  // The control: a document's API read is both.
  assert.notEqual(libraryQuotaTarget("GET", "/api/library/laws/labor-law"), null);
  assert.ok(libraryBudgetBuckets("GET", "/api/library/laws/labor-law").includes("library-doc"));
});

/** Every .ts / .tsx file under a folder. */
function walk(dir: URL): URL[] {
  const out: URL[] = [];
  for (const name of readdirSync(dir)) {
    const u = new URL(name, dir);
    if (statSync(u).isDirectory()) out.push(...walk(new URL(`${name}/`, dir)));
    else if (/\.tsx?$/.test(name) && !/\.test\.ts$/.test(name)) out.push(u);
  }
  return out;
}

test("no file under src/app/laws imports the whole Phosphor namespace or looks an icon up by name on it", () => {
  const files = walk(new URL("./laws/", import.meta.url));
  assert.ok(files.length > 50, "the laws files were read");
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    assert.doesNotMatch(src, /import \* as \w+ from "@phosphor-icons\/react"/, f.pathname);
    assert.doesNotMatch(src, /PhosphorIcons/, f.pathname);
  }
});

// seo1 review: ONE section icon map (src/lib/icons/taxonomyIcons.ts, whose
// coverage and fallback src/lib/icons/iconMaps.test.ts holds); the laws
// catalogue's own copy is gone, so the two can never drift apart.
// Negative control: with the second copy back (bd9a84f5) the first assert fails.
test("the laws catalogue draws section icons from the one shared map; an unknown one falls back", () => {
  assert.equal(existsSync(new URL("./laws/components/taxonomyIcons.ts", import.meta.url)), false, "no second copy");
  const list = read("./laws/components/ListItems.tsx");
  assert.match(list, /import \{ taxonomyIcon \} from "@\/lib\/icons\/taxonomyIcons";/);
  assert.match(list, /const CatIcon = catInfo \? taxonomyIcon\(catInfo\.iconName\) : BookOpen;/);
  const shared = read("../lib/icons/taxonomyIcons.ts");
  assert.match(shared, /export const TAXONOMY_ICON_FALLBACK: Icon = BookOpen;/);
});
