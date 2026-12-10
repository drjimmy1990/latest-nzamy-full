/**
 * sectorPagesReview.test.ts — profile review 2026-12-10, items E-06, E-09, E-13.
 *
 *   E-06  the provider layout admits the account types the edge admits to
 *         /dashboard/provider (provider) plus admin — not a lawyer;
 *   E-09  the NGO compliance page and its unfinished-module note do not explain
 *         how to use a governance checker the same page calls «قريباً»;
 *   E-13  the volunteer form's label icons use logical margins (me-1), not ml-1.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/ngo/sectorPagesReview.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SECTOR_UNFINISHED, unfinishedModuleAt } from "../../../constants/sectorUnfinishedModules.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("E-06: the provider layout admits provider and admin only", () => {
  const layout = read("../provider/layout.tsx");
  assert.match(layout, /<UserTypeGuard allowedTypes=\{\["provider", "admin"\]\}>/);
  assert.doesNotMatch(layout, /allowedTypes=\{\[[^\]]*"lawyer"/);
});

test("E-09: no sentence explains how to use the governance checker the page calls «قريباً»", () => {
  const page = read("./compliance/page.tsx");
  // The link keeps its «قريباً» mark …
  assert.match(page, /مدقق الحوكمة بالذكاء الاصطناعي <span className="text-\[10px\] opacity-70">قريباً<\/span>/);
  // … and nothing on the page or in its note describes how the checker behaves.
  assert.doesNotMatch(page, /مدقق الحوكمة حساب مؤقت|تظهر النسبة أثناء استخدامه/);
  const note = unfinishedModuleAt("/dashboard/ngo/compliance");
  assert.equal(note?.name, "الامتثال والحوكمة");
  assert.doesNotMatch(note?.state ?? "", /مدقق الحوكمة|حساب مؤقت/);
  assert.ok(SECTOR_UNFINISHED.ngo.modules.length > 0);
});

test("E-13: the volunteer form's label icons use logical margins", () => {
  const form = read("./volunteers/new/page.tsx");
  assert.doesNotMatch(form, /\binline ml-1\b/);
  assert.ok((form.match(/\binline me-1\b/g) ?? []).length >= 6);
});
