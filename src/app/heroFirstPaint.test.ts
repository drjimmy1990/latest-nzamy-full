/**
 * Batch seo1: the hero heading of /partners and /ai-disclaimer is in the first
 * HTML already visible (no entrance animation from opacity 0), like the home,
 * pricing, services and about heroes. Source-read (.tsx cannot load under node --test).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/heroFirstPaint.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("/partners hero container starts in its visible state", () => {
  const src = read("./partners/page.tsx");
  const hero = src.slice(src.indexOf("variants={container}"), src.indexOf("<motion.h1"));
  assert.match(hero, /initial=\{false\}/);
  assert.doesNotMatch(hero, /initial="hidden"/);
});

test("/ai-disclaimer breadcrumb, badge, heading, intro and warning start visible", () => {
  const src = read("./ai-disclaimer/page.tsx");
  const hero = src.slice(src.indexOf("{/* Breadcrumb */}"), src.indexOf("{/* Warning banner */}") + 200);
  assert.doesNotMatch(hero, /initial=\{\{ opacity: 0/);
  assert.equal((hero.match(/initial=\{false\}/g) ?? []).length, 5);
});
