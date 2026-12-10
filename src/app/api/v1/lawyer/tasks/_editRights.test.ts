/**
 * _editRights.test.ts — who may change which part of a task.
 * Run with:
 *   node --test src/app/api/v1/lawyer/tasks/_editRights.test.ts
 *
 * Audit 2026-12-10 A-01: the PATCH matched `owner_user_id` only and always
 * answered `{ success: true }`, so a colleague a task was handed to ticked it,
 * saw the confetti, and lost the change on reload. The rule now lives in the
 * pure ./_editRights.ts; the route (which imports next/server) is asserted
 * against its source, as the other route tests here do.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  TASK_ASSIGNEE_FIELDS_AR,
  TASK_EDIT_NOT_ALLOWED_AR,
  TASK_NOT_FOUND_AR,
  taskEditDecision,
} from "./_editRights.ts";

const OWNER = "owner-1";
const ASSIGNEE = "assignee-2";
const OTHER = "colleague-3";
const row = { owner_user_id: OWNER, assignee_user_id: ASSIGNEE };

test("the owner edits every field", () => {
  const d = taskEditDecision({
    row,
    callerId: OWNER,
    fields: ["status", "title", "priority", "category", "dueDate", "notes", "subtasks", "assigneeUserId"],
  });
  assert.deepEqual(d, { ok: true, as: "owner" });
});

test("the assignee moves the status and ticks the steps", () => {
  assert.deepEqual(taskEditDecision({ row, callerId: ASSIGNEE, fields: ["status"] }), { ok: true, as: "assignee" });
  assert.deepEqual(taskEditDecision({ row, callerId: ASSIGNEE, fields: ["subtasks"] }), { ok: true, as: "assignee" });
  assert.deepEqual(taskEditDecision({ row, callerId: ASSIGNEE, fields: ["status", "subtasks"] }), {
    ok: true,
    as: "assignee",
  });
});

test("the assignee may not change the rest — refused with a reason, never a silent no-op", () => {
  for (const field of ["title", "priority", "category", "dueDate", "notes", "assigneeUserId"]) {
    const d = taskEditDecision({ row, callerId: ASSIGNEE, fields: ["status", field] });
    assert.deepEqual(d, { ok: false, status: 403, error: TASK_ASSIGNEE_FIELDS_AR }, field);
  }
});

test("a colleague who can only SEE the task (same firm) is refused", () => {
  assert.deepEqual(taskEditDecision({ row, callerId: OTHER, fields: ["status"] }), {
    ok: false,
    status: 403,
    error: TASK_EDIT_NOT_ALLOWED_AR,
  });
  assert.deepEqual(taskEditDecision({ row, callerId: OTHER, fields: ["subtasks"] }), {
    ok: false,
    status: 403,
    error: TASK_EDIT_NOT_ALLOWED_AR,
  });
});

test("a task the caller cannot read is a 404", () => {
  assert.deepEqual(taskEditDecision({ row: null, callerId: OWNER, fields: ["status"] }), {
    ok: false,
    status: 404,
    error: TASK_NOT_FOUND_AR,
  });
});

test("a task owned AND assigned to the same person is the owner's", () => {
  const self = { owner_user_id: OWNER, assignee_user_id: OWNER };
  assert.deepEqual(taskEditDecision({ row: self, callerId: OWNER, fields: ["title"] }), { ok: true, as: "owner" });
});

test("the arabic messages are arabic", () => {
  for (const m of [TASK_ASSIGNEE_FIELDS_AR, TASK_EDIT_NOT_ALLOWED_AR, TASK_NOT_FOUND_AR]) {
    assert.match(m, /[؀-ۿ]/);
  }
});

// ── the route ────────────────────────────────────────────────────────────────
const routeSrc = readFileSync(join(import.meta.dirname, "route.ts"), "utf8");
const patchSrc = routeSrc.slice(routeSrc.indexOf("export async function PATCH"));

test("PATCH reads the row and asks taskEditDecision before any write", () => {
  const decide = patchSrc.indexOf("taskEditDecision(");
  assert.ok(decide > 0, "PATCH must call taskEditDecision");
  const firstWrite = patchSrc.indexOf(".update(");
  const stepsWrite = patchSrc.indexOf('from("task_steps")');
  assert.ok(firstWrite > decide, "the decision comes before the task update");
  assert.ok(stepsWrite > decide, "the decision comes before the steps write");
});

test("PATCH no longer pins the update to the owner alone", () => {
  assert.doesNotMatch(patchSrc, /\.eq\("owner_user_id", user\.id\)\s*\n?\s*\.select\("id, title, case_request_id, firm_id"\)/);
});

test("PATCH answers an error, not success, when the update matched no row", () => {
  assert.match(patchSrc, /if \(!updated\)/);
  assert.match(patchSrc, /TASK_CHANGED_AR/);
});
