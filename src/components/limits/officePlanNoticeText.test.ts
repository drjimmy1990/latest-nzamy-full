/**
 * A-44 (profile audit 2026-12-10): the free-plan notice names what is paid.
 * Personal tasks are free (owner ق٢٦-٤ «مهامي/البومودورو (بلا قضايا)»,
 * officePages.ts taskNeedsOfficePlan) — only tasks linked to a case are paid.
 * Source pin: the notice is a .tsx and cannot load under node --test.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = readFileSync(join(import.meta.dirname, "OfficePlanNotice.tsx"), "utf8");

test("A-44: the notice lists case-linked tasks as paid, not every task", () => {
  assert.match(src, /والمهام المرتبطة بالقضايا، والجلسات،/);
  assert.doesNotMatch(src, /والمهام والجلسات/);
});
