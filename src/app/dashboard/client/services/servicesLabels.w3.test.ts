/**
 * servicesLabels.w3.test.ts — the services catalogue's own words (profile
 * audit 2026-12-10, C-19): the count under each category in Arabic digits and
 * number agreement, and an Arabic badge in place of the Latin «AI».
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/client/services/servicesLabels.w3.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { servicesCountAr } from "./_servicesCount.ts";

const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const page = strip(readFileSync(join(import.meta.dirname, "page.tsx"), "utf8"));

test("C-19: the category count agrees with its number, in Arabic digits", () => {
  assert.equal(servicesCountAr(1), "خدمة واحدة متاحة");
  assert.equal(servicesCountAr(2), "خدمتان متاحتان");
  assert.equal(servicesCountAr(3), "٣ خدمات متاحة");
  assert.equal(servicesCountAr(10), "١٠ خدمات متاحة");
  assert.equal(servicesCountAr(11), "١١ خدمة متاحة");
  assert.equal(servicesCountAr(25), "٢٥ خدمة متاحة");
  assert.match(page, /\{servicesCountAr\(cat\.services\.length\)\}/);
  assert.doesNotMatch(page, /\{cat\.services\.length\} خدمات متاحة/);
});

test("C-19: the AI badge is Arabic; the sub-list indent uses a logical side", () => {
  assert.doesNotMatch(page, /<Sparkle size=\{9\} weight="fill" \/> AI\b/);
  assert.match(page, /<Sparkle size=\{9\} weight="fill" \/> ذكاء اصطناعي/);
  assert.doesNotMatch(page, /\b(pr|pl|mr|ml)-\d/);
});
