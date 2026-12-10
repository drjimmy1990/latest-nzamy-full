/**
 * A-12 (profile audit 2026-12-10, Wave 4): the lawyer home when the summary
 * could not classify its case rows — the free side is told, the paid side is
 * not bothered, and no row is guessed either way.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  HOME_MARKET_CASES_SECTION, HOME_MARKET_CASES_UNKNOWN_AR, HOME_SECTIONS_UNREAD_AR, homeFailedSections, homeReadFailureNote,
} from "./_homeMarketCases.ts";
import { MARKET_CASES_SECTION } from "../../api/v1/lawyer/dashboard/summary/_summaryRules.ts";

const home = readFileSync(join(import.meta.dirname, "page.tsx"), "utf8");

test("the home and the route name the same degraded key", () => {
  assert.equal(HOME_MARKET_CASES_SECTION, MARKET_CASES_SECTION);
});

test("the market-case key counts as a failure only on the free side", () => {
  assert.deepEqual(homeFailedSections(["marketCases"], true), ["marketCases"]);
  assert.deepEqual(homeFailedSections(["marketCases"], false), []);
  assert.deepEqual(homeFailedSections(["hearings", "marketCases"], false), ["hearings"]);
  assert.deepEqual(homeFailedSections([], true), []);
});

test("the banner says which it is", () => {
  assert.equal(homeReadFailureNote(["marketCases"]), HOME_MARKET_CASES_UNKNOWN_AR);
  assert.equal(homeReadFailureNote(["hearings"]), HOME_SECTIONS_UNREAD_AR);
  const both = homeReadFailureNote(["hearings", "marketCases"]);
  assert.ok(both.includes(HOME_SECTIONS_UNREAD_AR) && both.includes(HOME_MARKET_CASES_UNKNOWN_AR));
});

test("home wiring: the failed sections follow the gate; the banner uses the note", () => {
  assert.match(home, /const failedSections = homeFailedSections\(dashboardData\?\.degraded \?\? \[\], officeGate\.locked\);/);
  assert.match(home, /: homeReadFailureNote\(failedSections\)\}/);
  // an unknown row still draws no chip (no guess); the chip rule is unchanged
  assert.match(home, /const caseChipFor = \(marketCase: boolean \| null\) => caseLinkLocked\(officeGate\.locked, marketCase\) \? <OfficeLockChip plan=\{lockAudience\} \/> : null;/);
});
