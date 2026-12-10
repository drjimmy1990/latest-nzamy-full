/**
 * adminDisplay.w3.test.ts — small display fixes on the admin console
 * (profile audit 2026-12-10, F-22). Run with:
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/admin/adminDisplay.w3.test.ts
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

test("the admin home's date is set in the browser, never at render (cached HTML)", () => {
  const src = readFileSync(join(import.meta.dirname, "page.tsx"), "utf8");
  assert.doesNotMatch(src, /\{new Date\(\)\.toLocaleDateString/);
  assert.match(src, /useState<string \| null>\(null\)/);
  assert.match(src, /useEffect\(\(\) => \{\s*setToday\(new Date\(\)\.toLocaleDateString/);
});

test("the payment-links nav comment names the action the page needs", () => {
  const nav = readFileSync(join(import.meta.dirname, "../../../constants/adminNavItems.ts"), "utf8");
  const at = nav.indexOf('href: "/dashboard/admin/payment-links"');
  assert.ok(at > -1, "fixture: payment-links entry");
  const comment = nav.slice(nav.lastIndexOf("//", at), at);
  assert.doesNotMatch(comment, /payments\.refund/);
  assert.match(comment, /payment_links\.write/);
});
