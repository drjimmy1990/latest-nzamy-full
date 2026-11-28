/**
 * Batch seo1 (perf), extra requirement 1: the public blog and library pages
 * are not on the private list, so next.config.ts sends them neither
 * `X-Robots-Tag: noindex` nor `Cache-Control: private, no-store`; and every
 * private prefix still is matched, itself and below.
 *
 * Checked on 2026-11-28 against the live site: /blog/<slug> and
 * /laws/<slug> answer `private, no-cache, no-store, max-age=0,
 * must-revalidate` with no X-Robots-Tag — Next's own header for a route it
 * renders on every request (`ƒ` in the build's route table), not this list's
 * `private, no-store`. /book/consultation (on no list either) is
 * prerendered. So no prefix needs narrowing; this pins that it stays so.
 *
 * Negative control: adding "/book" or "/blog" to PRIVATE_PATH_PREFIXES makes
 * the first two tests fail.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/publicSeo/publicPagesNotPrivate.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  PRIVATE_CACHE_CONTROL,
  PRIVATE_PATH_PREFIXES,
  isPrivatePath,
  privateRobotsHeaderRules,
} from "./privatePages.ts";

const PUBLIC_PATHS = [
  "/",
  "/pricing",
  "/services",
  "/blog",
  "/blog/absent-missing-rulings-saudi-2026",
  "/blog/category/labor",
  "/laws",
  "/laws/companies-law",
  "/laws/orders",
  "/laws/orders/some-order",
  "/laws/mystery-law", // "/laws/my" is private; a slug that merely starts with "my" is not
  "/book/consultation",
  "/book/إعلام الموقعين عن رب العالمين - الجزء 01",
  "/precedents",
  "/precedents/FILE-00000001",
];

/** Whether a next.config `source` of privateRobotsHeaderRules() matches a path. */
function sourceMatches(source: string, p: string): boolean {
  if (source.endsWith("/:path*")) {
    const base = source.slice(0, -"/:path*".length);
    return p === base || p.startsWith(`${base}/`);
  }
  return p === source;
}

test("public blog and library paths are not private", () => {
  for (const p of PUBLIC_PATHS) assert.equal(isPrivatePath(p), false, p);
});

test("no private header rule (noindex, private no-store) matches a public path", () => {
  const rules = privateRobotsHeaderRules();
  for (const p of PUBLIC_PATHS) {
    const hit = rules.find((r) => sourceMatches(r.source, p));
    assert.equal(hit, undefined, `${p} matched ${hit?.source}`);
  }
});

test("every private prefix is still matched, itself and below, with private no-store", () => {
  const rules = privateRobotsHeaderRules();
  for (const prefix of PRIVATE_PATH_PREFIXES) {
    for (const p of [prefix, `${prefix}/x`]) {
      assert.equal(isPrivatePath(p), true, p);
      const hit = rules.find((r) => sourceMatches(r.source, p));
      assert.ok(hit, `${p} has a header rule`);
      assert.ok(hit.headers.some((h) => h.key === "Cache-Control" && h.value === PRIVATE_CACHE_CONTROL), p);
    }
  }
});
