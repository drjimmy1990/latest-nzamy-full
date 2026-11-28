/**
 * Batch seo1: /blog/<slug> is cached per slug (ISR, 5 minutes) instead of being
 * rendered on every request, and a failed read throws so the last good copy is
 * kept. Source-read (.tsx cannot load under node --test).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/blog/articleIsr.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("./[slug]/page.tsx", import.meta.url), "utf8");

test("the article route revalidates every 5 minutes and builds no slug ahead", () => {
  assert.match(page, /export const revalidate = 300;/);
  assert.match(page, /export async function generateStaticParams\(\)[^\n]*\n\s*return \[\];/);
});

test("a failed read throws instead of rendering a cacheable error page", () => {
  assert.match(page, /if \(load\.status === "error"\) throw new Error\(/);
});

test("the article page reads no request cookies or headers (it would stay per-request)", () => {
  assert.doesNotMatch(page, /\bcookies\(\)|\bheaders\(\)/);
});
