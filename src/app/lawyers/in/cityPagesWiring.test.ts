/**
 * The city pages' wiring (owner decision ٢٦١, batch seo3), read from source
 * where a .tsx or a server-only module cannot load under node --test: the
 * read applies the public directory's gate and projects no private column,
 * it is one cached bounded read with the build/run-time failure policy, the
 * routes are a fixed list on a short ISR window, the head's noindex and the
 * sitemap use the one guard, and /lawyers/browse links the cities page.
 *
 * Negative controls (run on eea5914a, before this batch): src/app/lawyers/in
 * did not exist and sitemap.ts named no city page — every test here failed.
 * On this batch: dropping `.neq("lawyer_profiles.practice_kind", …)` from the
 * read, adding `license_number` to its projection, or replacing
 * `noIndex: !cityIsIndexable(load, city)` by `noIndex: false` each failed
 * its test. Review fixes: with `CITY_DIRECTORY_CLOSED = false`, with the
 * pages' noIndex back on the content guard alone, with the sitemap's early
 * `return []` removed, or with no revalidateLawyerCityPages() call in one
 * write route, the matching test below failed.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/lawyers/in/cityPagesWiring.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CITY_PAGES_REVALIDATE } from "../../../lib/lawyers/cityPages.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");

const data = strip(read("./_cityData.ts"));
const listRoute = strip(read("../../api/v1/lawyers/route.ts"));
const cityPage = strip(read("./[city]/page.tsx"));
const hubPage = strip(read("./page.tsx"));
const views = strip(read("./_CityViews.tsx"));
const sitemap = strip(read("../../sitemap.ts"));

test("the read applies every filter of the public directory (GET /api/v1/lawyers)", () => {
  for (const filter of [
    '.eq("user_type", "lawyer")',
    '.eq("lawyer_profiles.verification_status", "verified")',
    '.eq("lawyer_profiles.marketplace_visible", true)',
    '.neq("lawyer_profiles.practice_kind", "consultant")',
  ]) {
    assert.ok(listRoute.includes(filter), `the directory route still has ${filter}`);
    assert.ok(data.includes(filter), `the city read has ${filter}`);
  }
  assert.match(data, /lawyer_profiles!inner\(/);
});

test("the projection: public columns + the gate columns, never a private one", () => {
  const m = data.match(/CITY_LAWYER_COLUMNS =\s*([\s\S]*?);/);
  assert.ok(m, "CITY_LAWYER_COLUMNS");
  const cols = m![1];
  for (const c of ["verification_status", "marketplace_visible", "practice_kind", "user_type", "city", "slug"]) {
    assert.match(cols, new RegExp(`\\b${c}\\b`), c);
  }
  for (const c of ["license_number", "hourly_rate", "show_hourly_rate", "bar_association", "phone", "email", "show_contact", "bio_ar", "avatar_url"]) {
    assert.doesNotMatch(cols, new RegExp(`\\b${c}\\b`), c);
  }
  assert.doesNotMatch(data, /select\(\s*["']\*["']/);
});

test("one cached, bounded read on a cookie-less client; a run-time failure throws, the build gets «unavailable»", () => {
  assert.match(data, /^import "server-only";/m);
  assert.match(data, /unstable_cache\(/);
  assert.match(data, /\["lawyer-cities-v1", host\]/);
  assert.match(data, /revalidate: CITY_PAGES_REVALIDATE/);
  assert.match(data, /\.limit\(CITY_LAWYERS_READ_CAP\)/);
  assert.match(data, /\.order\("id"\)/);
  assert.doesNotMatch(data, /createServiceClient|cookies\(\)/, "no cookie-bound client inside unstable_cache");
  assert.match(data, /if \(error\) throw new Error/);
  assert.match(data, /if \(isBuildPhase\(\)\) \{[\s\S]*?return \{ kind: "unavailable" \};[\s\S]*?\}\s*throw err;/);
  // The sitemap side: sitemapReadFailed (empty in the build, a throw at run time), never [] on its own.
  assert.match(data, /lawyerCitySitemapPaths[\s\S]*?sitemapReadFailed<string>\("lawyer cities"[\s\S]*?if \(load\.kind !== "ok"\) return sitemapReadFailed/);
});

test("routes: a fixed list (404 otherwise) on the read's short ISR window", () => {
  assert.equal(CITY_PAGES_REVALIDATE, 300);
  for (const page of [cityPage, hubPage]) {
    assert.doesNotMatch(page, /^"use client"/m);
    assert.match(page, /export const revalidate = 300;/);
    assert.match(page, /loadCityDirectory\(\)/);
    assert.doesNotMatch(page, /searchParams/);
  }
  assert.match(cityPage, /export const dynamicParams = false;/);
  assert.match(cityPage, /LAWYER_CITIES\.map\(\(c\) => \(\{ city: c\.slug \}\)\)/);
  assert.match(cityPage, /if \(!city\) notFound\(\);/);
});

test("the head: own title/description/canonical; noindex from the one guard", () => {
  assert.match(cityPage, /titleAr: cityPageTitle\(city\)/);
  assert.match(cityPage, /descriptionAr: cityPageDescription\(city\)/);
  assert.match(cityPage, /path: cityPagePath\(city\)/);
  assert.match(cityPage, /noIndex: cityPageNoIndex\(load, city, CITY_DIRECTORY_CLOSED\)/);
  assert.match(hubPage, /path: CITY_PAGES_BASE/);
  assert.match(hubPage, /noIndex: cityHubNoIndex\(load, CITY_DIRECTORY_CLOSED\)/);
});

test("the body: JSON-LD, the fair order, the charter above the list, honest empty and failed states", () => {
  assert.match(cityPage, /<JsonLd data=\{buildCityPageJsonLd\(city, lawyers\)\} \/>/);
  assert.match(cityPage, /fairOrder\(listed, riyadhDayIndex\(new Date\(\)\)\)/);
  assert.match(hubPage, /<JsonLd data=\{buildCityHubJsonLd\(/);
  const charterAt = views.indexOf("<FairnessCharter />");
  assert.ok(charterAt > 0 && charterAt < views.indexOf("<LawyerCard"), "the charter comes before the list");
  assert.match(views, /lawyers === null \?[\s\S]*?UNAVAILABLE_AR[\s\S]*?lawyers\.length === 0 \?[\s\S]*?EMPTY_CITY_AR\(city\)[\s\S]*?<ConsultationLink/);
  assert.match(views, /CONSULTATION_PATH/);
  assert.doesNotMatch(views, /founder|Founder|badge|Badge|rating|avgRating|hourly/);
  assert.doesNotMatch(views, /text-gray-(100|200)\b/, "dark mode remaps gray-100/200 to surfaces");
  assert.doesNotMatch(views, /initial=\{\{|motion\./, "no entrance animation");
});

test("the sitemap lists only the guard's city pages, through lawyerCitySitemapPaths", () => {
  assert.match(sitemap, /import \{ lawyerCitySitemapPaths \} from "\.\/lawyers\/in\/_cityData";/);
  assert.match(sitemap, /\(await lawyerCitySitemapPaths\(\)\)\.map\(\(path\) => \(\{ url: `\$\{BASE_URL\}\$\{path\}` \}\)\)/);
  assert.match(sitemap, /\.\.\.cityEntries/);
  assert.doesNotMatch(sitemap, /\{ url: "\/lawyers\/in/, "no hard-coded city entry");
});

test("the beta gate is the flag that keeps /lawyers/browse closed, applied to both heads and the sitemap", () => {
  const browseLayout = strip(read("../browse/layout.tsx"));
  assert.match(browseLayout, /if \(BETA_MONOPOLY_MODE\) redirect\(/, "the directory's own check");
  assert.match(data, /import \{ BETA_MONOPOLY_MODE \} from "@\/lib\/betaConfig";/);
  assert.match(data, /export const CITY_DIRECTORY_CLOSED: boolean = BETA_MONOPOLY_MODE;/);
  for (const [name, page] of [["city", cityPage], ["hub", hubPage]] as const) {
    assert.match(page, /import \{ CITY_DIRECTORY_CLOSED, loadCityDirectory \} from "\.\.?\/_cityData";/, name);
    assert.doesNotMatch(page, /noIndex: !city(Hub)?IsIndexable/, `${name}: noindex is never the content guard alone`);
  }
  // The sitemap: nothing is read or listed while the directory is closed.
  assert.match(data, /lawyerCitySitemapPaths\(\): Promise<string\[\]> \{\s*if \(CITY_DIRECTORY_CLOSED\) return \[\];/);
  assert.match(data, /return citySitemapPathsFor\(load, CITY_DIRECTORY_CLOSED\);/);
});

test("every write that can change who is listed clears the city pages' cache at once", () => {
  assert.match(data, /tags: \[LAWYER_CITIES_CACHE_TAG\]/);
  const helper = strip(read("../../../lib/lawyers/cityPagesCache.ts"));
  assert.match(helper, /^import "server-only";/m);
  assert.match(helper, /revalidateTag\(LAWYER_CITIES_CACHE_TAG, \{ expire: 0 \}\)/, "immediate expiry, not stale-while-revalidate");
  assert.match(helper, /try \{[\s\S]*?\} catch/, "a failed clear never fails the write");
  for (const rel of [
    "../../api/v1/profile/route.ts",
    "../../api/v1/admin/verifications/[id]/route.ts",
    "../../api/v1/admin/users/[id]/route.ts",
    "../../api/v1/onboarding/account-type/route.ts",
    "../../api/v1/onboarding/practice-kind/route.ts",
    "../../api/v1/lawyer/signup-verification/route.ts",
    "../../api/v1/lawyer/signup-verification/licence/route.ts",
    "../../api/v1/lawyer/signup-verification/email/verify/route.ts",
  ]) {
    const src = strip(read(rel));
    assert.match(src, /import \{ revalidateLawyerCityPages \} from "@\/lib\/lawyers\/cityPagesCache";/, rel);
    assert.match(src, /revalidateLawyerCityPages\(\);/, rel);
  }
});

test("/lawyers/browse links the cities page", () => {
  const browse = read("../browse/page.tsx");
  assert.match(browse, /href="\/lawyers\/in"/);
});
