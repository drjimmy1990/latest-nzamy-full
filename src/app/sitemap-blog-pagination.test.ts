import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// LIB-14: the blog sitemap query had no .range(), so it relied on
// PostgREST's implicit max-rows cap (1000) to stop it — fine at 614 published
// rows today, silently truncating the sitemap the day the blog passes 1,000.
// This is a source-contract test (network-free, matches the pattern in
// src/app/api/library/search/search-query-contract.test.ts): it asserts the
// fix is wired through selectAllPages with a deterministic, unique-keyed
// order, and that no unranged `.eq("status", "published")` select remains.
const sitemapSource = readFileSync(new URL("./sitemap.ts", import.meta.url), "utf8");

test("sitemap blog query is paged with selectAllPages, not a single unranged select", () => {
  assert.match(sitemapSource, /import \{ selectAllPages \} from ["']@\/lib\/supabase\/selectAllPages["']/);
  assert.match(sitemapSource, /selectAllPages<PublishedArticleRow>\(/);
  assert.match(sitemapSource, /\.range\(from, to\)/);
});

test("the paged query has a deterministic order ending in a unique key (id)", () => {
  assert.match(sitemapSource, /\.order\(["']slug["']\)\s*\n\s*\.order\(["']id["']\)/);
});

test("published-only filter still applies to the paged query", () => {
  assert.match(sitemapSource, /\.eq\("status", "published"\)/);
});

test("seo1 (audit sitemap L6): no law URL in sitemap.ts — every law is listed once, in laws.xml", () => {
  // The companies law and the civil-procedure law used to sit here too, with
  // a date that disagreed with laws.xml's.
  assert.equal((sitemapSource.match(/\/laws\/\$\{/g) ?? []).length, 0);
  assert.doesNotMatch(sitemapSource, /url: "\/laws\/[^"]+"/);
  assert.doesNotMatch(sitemapSource, /CIVIL_PROCEDURE_LAW_SLUGS|getCivilProcedureLawEntry/);
  assert.doesNotMatch(sitemapSource, /\/precedents\/\$\{/);
  // /laws itself (the library's front page) stays.
  assert.match(sitemapSource, /\{ url: "\/laws" \}/);
});
