/**
 * A-12 (profile audit 2026-12-10, Wave 2 leftover): on the free side a case
 * page opens only a case that reached the lawyer from the market. The home's
 * rows that open a case page — «أحدث القضايا», the hearing and critical-date
 * rows, the urgent banner — and «جراف القضايا» carry 🔒 + the plan for any
 * other case. The summary sends `marketCase` per row; unknown → no chip.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { caseLinkLocked, marketCaseOf } from "./caseLinkLock.ts";

const home = readFileSync(join(import.meta.dirname, "../../app/dashboard/lawyer/page.tsx"), "utf8");

test("marketCaseOf: a boolean when the server sent one, else null", () => {
  assert.equal(marketCaseOf({ marketCase: true }), true);
  assert.equal(marketCaseOf({ marketCase: false }), false);
  assert.equal(marketCaseOf({ marketCase: null }), null);
  assert.equal(marketCaseOf({}), null);
  assert.equal(marketCaseOf(null), null);
});

test("caseLinkLocked: only the free side, only a case known not to be a market case", () => {
  assert.equal(caseLinkLocked(true, false), true);
  assert.equal(caseLinkLocked(true, true), false);
  assert.equal(caseLinkLocked(true, null), false);
  assert.equal(caseLinkLocked(false, false), false);
});

test("lawyer home: rows that open a case page, and the graph link, carry the chip", () => {
  assert.match(home, /const caseChipFor = \(marketCase: boolean \| null\) => caseLinkLocked\(officeGate\.locked, marketCase\) \? <OfficeLockChip plan=\{lockAudience\} \/> : null;/);
  // the rows keep their own flag
  assert.ok((home.match(/marketCase: marketCaseOf\([a-z]\),/g) ?? []).length >= 3);
  // hearing rows, critical rows, the banner, recent cases, the graph button
  assert.match(home, /\{lockChipFor\(h\.href\)\}\s*\{caseChipFor\(h\.marketCase\)\}/);
  assert.match(home, /\{d\.label\}\{lockChipFor\(d\.href\)\}\{caseChipFor\(d\.marketCase\)\}/);
  assert.match(home, /\{caseChipFor\(soonestUrgent\.marketCase\)\}/);
  assert.match(home, /<CaretLeft size=\{14\} \/>\s*\{caseChipFor\(c\.marketCase\)\}/);
  assert.match(home, /جراف القضايا 🕸️\s*\{caseChipFor\(recentCases\[0\]\.marketCase\)\}/);
});

test("A-43 lawyer home: one name per thing", () => {
  // the market button names the page it opens (OpenRequestsList «سوق الطلبات»)
  assert.match(home, /<Storefront size=\{16\} weight="duotone" \/> سوق الطلبات/);
  assert.doesNotMatch(home, /نشر في السوق/);
  // «المواعيد القادمة» says «مواعيد» when empty too
  assert.match(home, /<p className="text-xs">لا توجد مواعيد قادمة<\/p>/);
});
