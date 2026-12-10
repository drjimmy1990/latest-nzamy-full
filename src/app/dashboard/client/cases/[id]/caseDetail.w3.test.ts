/**
 * caseDetail.w3.test.ts — one case file for the client (profile audit
 * 2026-12-10, wave 3: C-09, C-11).
 *
 *   - C-11: «مدفوع» counts a payment only when the payment itself is paid —
 *     a completed request is not a paid one (free intake is `not_required`).
 *   - C-09: a failed read says it failed and offers «إعادة المحاولة»; «not
 *     found / maybe deleted» is said only when the server answered 404.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test "src/app/dashboard/client/cases/[id]/caseDetail.w3.test.ts"
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { paidAmountOf } from "./_caseFee.ts";

const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const page = strip(readFileSync(join(import.meta.dirname, "page.tsx"), "utf8"));

test("C-11: only a paid payment counts as paid", () => {
  assert.equal(paidAmountOf({ amount: 500, status: "paid" }), 500);
  assert.equal(paidAmountOf({ amount: "750", status: "paid" }), 750);
  for (const status of ["not_required", "pending", "failed", "refunded", undefined]) {
    assert.equal(paidAmountOf({ amount: 500, status }), 0, String(status));
  }
  assert.equal(paidAmountOf(null), 0);
  assert.equal(paidAmountOf(undefined), 0);
  assert.equal(paidAmountOf({ amount: "x", status: "paid" }), 0);
  // the page reads the helper, not the request status
  assert.match(page, /const paid = paidAmountOf\(r\.payment\);/);
  assert.doesNotMatch(page, /r\.status === "completed" \? amount/);
});

test("C-09: a failed read is not reported as a missing case, and can be retried", () => {
  assert.match(page, /setLoadState\("not_found"\)/);
  assert.match(page, /setLoadState\("failed"\)/);
  // the "maybe deleted" line sits only in the not-found branch
  const notFound = page.indexOf('loadState === "not_found"');
  const deleted = page.indexOf("لم يتم العثور على قضية بهذا المعرف، أو قد تكون محذوفة.");
  assert.ok(notFound > 0 && deleted > notFound);
  assert.equal((page.match(/أو قد تكون محذوفة/g) ?? []).length, 1);
  assert.match(page, /onClick=\{\(\) => setAttempt\(\(n\) => n \+ 1\)\}/);
  assert.match(page, /إعادة المحاولة/);
  assert.match(page, /\}, \[params\.id, attempt\]\);/);
});
