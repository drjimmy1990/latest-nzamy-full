/**
 * R4-6 (review of the 2026-12-10 fixes, A-40 regression): an unfinished task
 * on a closed case used to leave the active board AND stay out of the archive
 * view, while the header still counted it — it could not be seen anywhere on
 * /tasks. It now shows in the archive view (marked «القضية مغلقة») and the
 * counters are cut by the same rule as the lists.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_TASK_FILTERS, isOnClosedCase, taskBoardCounts, visibleTasks } from "./taskFilters.ts";
import type { Task } from "../_types.ts";

const TODAY = "2026-12-10";
const closed: ReadonlySet<string> = new Set(["c-closed"]);
const task = (id: string, over: Partial<Task> = {}): Task =>
  ({ id, title: `مهمة ${id}`, category: "case", priority: "normal", status: "todo", ...over });

const tasks: Task[] = [
  task("archived", { status: "archived" }),
  task("openOnClosed", { caseId: "c-closed", status: "in_progress" }),
  task("archivedOnClosed", { caseId: "c-closed", status: "archived" }),
  task("live", { status: "todo", caseId: "c-open" }),
  task("doneLive", { status: "done" }),
];

test("R4-6: isOnClosedCase — a task on a closed case, whatever its status", () => {
  assert.equal(isOnClosedCase(tasks[1], closed), true);
  assert.equal(isOnClosedCase(tasks[2], closed), true);
  assert.equal(isOnClosedCase(tasks[3], closed), false);
  assert.equal(isOnClosedCase(tasks[4], closed), false);
  assert.equal(isOnClosedCase(tasks[1], undefined), false);
});

test("R4-6: an open task on a closed case leaves the board and is in the archive view", () => {
  const active = visibleTasks(tasks, DEFAULT_TASK_FILTERS, { today: TODAY, archivedCaseIds: closed });
  assert.deepEqual(active.map(t => t.id).sort(), ["doneLive", "live"]);
  const archive = visibleTasks(tasks, { ...DEFAULT_TASK_FILTERS, showArchive: true }, { today: TODAY, archivedCaseIds: closed });
  assert.deepEqual(archive.map(t => t.id).sort(), ["archived", "archivedOnClosed", "openOnClosed"]);
});

test("R4-6: the counters are cut by the same rule as the lists", () => {
  const c = taskBoardCounts(tasks, closed);
  assert.deepEqual(c, { all: 2, todo: 1, in_progress: 0, done: 1, archived: 2, onClosedCases: 1, archiveView: 3 });
  const active = visibleTasks(tasks, DEFAULT_TASK_FILTERS, { today: TODAY, archivedCaseIds: closed });
  const archive = visibleTasks(tasks, { ...DEFAULT_TASK_FILTERS, showArchive: true }, { today: TODAY, archivedCaseIds: closed });
  assert.equal(c.all, active.length);
  assert.equal(c.archiveView, archive.length);
});

test("R4-6 wiring: the page counts with taskBoardCounts and marks the card", () => {
  const dir = join(process.cwd(), "src/app/dashboard/lawyer/tasks");
  const page = readFileSync(join(dir, "page.tsx"), "utf8");
  const card = readFileSync(join(dir, "_components/TaskCard.tsx"), "utf8");
  assert.match(page, /const counts = taskBoardCounts\(tasks, closedCaseIds\);/);
  assert.match(page, /caseClosed=\{isOnClosedCase\(task, closedCaseIds\)\}/);
  assert.match(page, /archivedCount=\{countsKnown \? counts\.archiveView : null\}/);
  assert.match(page, /counts\.onClosedCases > 0 && ` · \$\{toArabicDigits\(counts\.onClosedCases\)\} على قضايا مغلقة`/);
  assert.match(card, /\{caseClosed && task\.status !== "archived" && \(/);
  assert.match(card, /القضية مغلقة/);
});
