/**
 * Profile audit 2026-12-10, lawyer home summary:
 *   A-27  «القضايا النشطة» / «أحدث القضايا» count the same rows the case list does;
 *   A-58  «مواعيد حرجة» reads only overdue deadlines or those due within 3 days;
 *   A-12  each case row says whether it reached him from the market, so the
 *         home can mark the rows the free side cannot open. Wave 4: every
 *         case row the summary returns is classified by one read of those
 *         cases (not by the workspace window); a failed read is said.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CRITICAL_DEADLINE_DAYS, MARKET_CASES_SECTION, marketCaseFlag, marketCaseIdsOf, recentCaseRowsOf, summaryCaseIds, summaryCaseRows,
} from "./_summaryRules.ts";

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
  // Wave 4: pins updated on purpose. The workspace no longer carries the
  // requester (the classifying read below does), and a filled or failed
  // workspace no longer leaves the hearing / deadline rows unknown.
  assert.match(route, /\.select\("id, title, status, type, updated_at, metadata"\)/);
  assert.match(route, /marketCase: marketCaseFlag\(c\.id, marketIds\)/);
  assert.equal((route.match(/marketCase: marketCaseFlag\(row\.case_request_id, marketIds\)/g) ?? []).length, 2);
  assert.doesNotMatch(route, /requester_user_id: c\.requester_user_id/);
  assert.doesNotMatch(route, /workspace === null \|\| workspace\.length >= WORKSPACE_WINDOW\s*\? null/);
});

test("A-12: the recent case rows — live or completed cases, the four most recent", () => {
  const rows = [
    { id: "a", status: "assigned" }, { id: "b", status: "cancelled" }, { id: "c", status: "in_review" },
    { id: "d", status: "pending_assignment" }, { id: "e", status: "draft" }, { id: "f", status: "completed" },
    { id: "g", status: "assigned" },
  ];
  assert.deepEqual(recentCaseRowsOf(rows).map((r) => r.id), ["a", "c", "d", "f"]);
});

test("A-12: the case ids to classify — every case the summary returns, once", () => {
  assert.deepEqual(summaryCaseIds([["c1", "c2"], [null, "c2", "h1", ""], [undefined, "d1", "c1"]]), ["c1", "c2", "h1", "d1"]);
  assert.deepEqual(summaryCaseIds([[], [null]]), []);
});

test("A-12: classified by the case row itself — read but not his market case is false, unread is false", () => {
  // the classifying read returns the case rows RLS lets him see
  const ids = marketCaseIdsOf([
    { id: "m1", assigned_to: ME, requester_user_id: "client-1" },
    { id: "colleague", assigned_to: "u-colleague", requester_user_id: "client-2" },
  ], ME);
  assert.equal(marketCaseFlag("m1", ids), true);
  assert.equal(marketCaseFlag("colleague", ids), false);
  assert.equal(marketCaseFlag("hidden", ids), false); // the case page opens no case he cannot read
});

test("A-12 wiring: one classifying read of the returned cases; a failed read is degraded, never guessed", () => {
  assert.equal(MARKET_CASES_SECTION, "marketCases");
  assert.match(route, /const classifyIds = summaryCaseIds\(\[/);
  assert.match(route, /\.select\("id, assigned_to, requester_user_id"\)\s*\.in\("id", classifyIds\)/);
  assert.match(route, /marketIds = marketCaseIdsOf\(classified, uid\);/);
  assert.match(route, /if \(marketIds === null\) degraded\.push\(MARKET_CASES_SECTION\);/);
  // the classification is read before any row is built
  assert.ok(route.indexOf("const classifyIds") < route.indexOf("marketCase: marketCaseFlag("));
  // only the boolean leaves the route
  assert.doesNotMatch(route, /assigned_to: c\.|requester_user_id: row\./);
  assert.match(route, /recentCases = recentCaseRowsOf\(cases\)/);
});

test("A-58: the deadline read and its count cover only critical dates", () => {
  assert.equal(CRITICAL_DEADLINE_DAYS, 3);
  assert.match(route, /const criticalDeadlineEnd = isoDate\(addDays\(todayDate, CRITICAL_DEADLINE_DAYS\)\);/);
  assert.match(route, /\.lte\("due_date", criticalDeadlineEnd\)/);
  assert.doesNotMatch(route, /addDays\(todayDate, 14\)/);
  assert.match(route, /urgency: "critical",/);
});
