/**
 * R3-1 (review of the 2026-12-10 fixes, A-11): «إضافة قيد صادر / وارد» on the
 * case timeline follows the office gate like the case page's other writes —
 * a 🔒 link to the plans on the free side (the ledger route refuses there),
 * nothing while the gate loads, the button only when open.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const timeline = readFileSync(join(import.meta.dirname, "CaseTimeline.tsx"), "utf8");
const casePage = readFileSync(
  join(import.meta.dirname, "../../../app/dashboard/lawyer/cases/[id]/page.tsx"),
  "utf8",
);

test("R3-1: the timeline takes the office state as a required prop", () => {
  assert.match(timeline, /officeWrites: "open" \| "locked" \| "hidden";/);
  assert.match(timeline, /lockAudience: OfficeLockAudience;/);
});

test("R3-1: locked draws the 🔒 link, open draws the button, hidden draws nothing", () => {
  assert.match(timeline, /officeWrites === "locked" \? \(\s*<OfficeLockedAction label="إضافة قيد صادر \/ وارد" plan=\{lockAudience\} \/>/);
  assert.match(timeline, /\) : officeWrites === "open" && \(\s*<button type="button" onClick=\{\(\) => setAdding\(true\)\}/);
  assert.match(timeline, /\{officeWrites === "open" && adding && \(/);
});

test("R3-1: the case page passes its own office state to the timeline", () => {
  assert.match(casePage, /<CaseTimeline caseId=\{id\} isDark=\{isDark\} officeWrites=\{officeWrites\} lockAudience=\{lockAudience\} \/>/);
});
