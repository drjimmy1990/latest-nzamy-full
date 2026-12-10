/**
 * Profile audit 2026-12-10, lawyer home summary:
 *   A-27  «القضايا النشطة» / «أحدث القضايا» count the same rows the case list does;
 *   A-58  «مواعيد حرجة» reads only overdue deadlines or those due within 3 days;
 *   A-12  each case row says whether it reached him from the market, so the
 *         home can mark the rows the free side cannot open.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CRITICAL_DEADLINE_DAYS, marketCaseFlag, marketCaseIdsOf, summaryCaseRows } from "./_summaryRules.ts";

const route = readFileSync(join(import.meta.dirname, "route.ts"), "utf8");
const ME = "u-me";

test("A-27: only case rows count — no consultation, client card, invoice or old hearing row", () => {
  const rows = [
    { id: "c1", type: "service", status: "assigned", metadata: {} },
    { id: "k1", type: "consultation", status: "assigned", metadata: {} },
    { id: "cl", type: "service", status: "assigned", metadata: { client: true } },
    { id: "in", type: "service", status: "assigned", metadata: { invoice: true } },
    { id: "h1", type: "service", status: "assigned", metadata: { hearing: true } },
    { id: "t1", type: "service", status: "assigned", metadata: { task: true } },
    { id: "c2", type: "service", status: "in_review", metadata: null },
  ];
  assert.deepEqual(summaryCaseRows(rows).map((r) => r.id), ["c1", "c2"]);
});

test("A-27 wiring: the route classifies with the case list's own rule", () => {
  assert.match(route, /const cases = summaryCaseRows\(workspace\);/);
  assert.doesNotMatch(route, /const isClient = meta\.client === true;/);
  // revenue still reads the payments of the whole workspace
  assert.match(route, /const requestIds = workspace\.map\(\(r\) => r\.id\);/);
});

test("A-12: market case ids — assigned to him and filed by someone else", () => {
  const ids = marketCaseIdsOf([
    { id: "m1", assigned_to: ME, requester_user_id: "client-1" },
    { id: "own", assigned_to: ME, requester_user_id: ME },
    { id: "nobody", assigned_to: ME, requester_user_id: null },
  ], ME);
  assert.ok(ids);
  assert.deepEqual([...ids].sort(), ["m1"]);
  assert.equal(marketCaseIdsOf(null, ME), null);
});

test("A-12: a row's flag — true / false, or null when unknown", () => {
  const ids = new Set(["m1"]);
  assert.equal(marketCaseFlag("m1", ids), true);
  assert.equal(marketCaseFlag("own", ids), false);
  assert.equal(marketCaseFlag(null, ids), null);
  assert.equal(marketCaseFlag("m1", null), null);
});

test("A-12 wiring: the route sends marketCase, never the requester id", () => {
  assert.match(route, /\.select\("id, title, status, type, updated_at, metadata, requester_user_id"\)/);
  assert.match(route, /marketCase: marketCaseFlag\(c\.id, marketIds\)/);
  assert.equal((route.match(/marketCase: marketCaseFlag\(row\.case_request_id, marketIds\)/g) ?? []).length, 2);
  assert.doesNotMatch(route, /requester_user_id: c\.requester_user_id/);
  // a filled or failed workspace read leaves every flag unknown
  assert.match(route, /workspace === null \|\| workspace\.length >= WORKSPACE_WINDOW\s*\? null/);
});

test("A-58: the deadline read and its count cover only critical dates", () => {
  assert.equal(CRITICAL_DEADLINE_DAYS, 3);
  assert.match(route, /const criticalDeadlineEnd = isoDate\(addDays\(todayDate, CRITICAL_DEADLINE_DAYS\)\);/);
  assert.match(route, /\.lte\("due_date", criticalDeadlineEnd\)/);
  assert.doesNotMatch(route, /addDays\(todayDate, 14\)/);
  assert.match(route, /urgency: "critical",/);
});
