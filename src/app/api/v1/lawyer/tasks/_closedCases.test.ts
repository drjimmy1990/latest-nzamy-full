/**
 * Profile audit 2026-12-10, A-40: the task board hides tasks of a closed or
 * cancelled case using the REAL case rows, not the demo case store.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CLOSED_CASE_STATUSES, closedCaseIdsOf } from "./_closedCases.ts";

test("A-40: completed and cancelled cases are the closed ones", () => {
  assert.deepEqual([...CLOSED_CASE_STATUSES].sort(), ["cancelled", "completed"]);
  assert.deepEqual(
    closedCaseIdsOf([
      { id: "a", status: "completed" },
      { id: "b", status: "assigned" },
      { id: "c", status: "cancelled" },
      { id: "", status: "completed" },
      { id: "d", status: null },
    ]),
    ["a", "c"],
  );
  assert.deepEqual(closedCaseIdsOf(null), []);
});

test("A-40: the route returns closedCaseIds (null when unreadable); the page uses them, not the demo store", () => {
  const route = readFileSync(join(import.meta.dirname, "route.ts"), "utf8");
  assert.match(route, /\.from\("service_requests"\)\s*\.select\("id, status"\)\s*\.in\("id", caseIds\)/);
  assert.match(route, /closedCaseIds = null;/);
  assert.match(route, /NextResponse\.json\(\{ data: tasks, total: count \?\? tasks\.length, closedCaseIds \}\)/);
  const page = readFileSync(join(process.cwd(), "src/app/dashboard/lawyer/tasks/page.tsx"), "utf8");
  assert.ok(!page.includes("SHARED_CASES"), "no demo case store on the task board");
  assert.match(page, /setClosedCaseIds\(new Set\(res\.closedCaseIds \?\? \[\]\)\)/);
  assert.match(page, /visibleTasks\(tasks, filters, \{ today, archivedCaseIds: closedCaseIds \}\)/);
});
