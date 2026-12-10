import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { taskEditorMode, taskEditPatch } from "./taskEditMode.ts";
import { TASK_ASSIGNEE_FIELDS } from "../../../../api/v1/lawyer/tasks/_editRights.ts";

const steps = [{ id: "s1", title: "خطوة", done: false }];

test("R1-1: the colleague a task is assigned to gets the steps-only editor", () => {
  assert.equal(taskEditorMode({ ownerUserId: "owner-1" }, "me"), "steps");
  assert.equal(taskEditorMode({ ownerUserId: "me" }, "me"), "full");
});

test("R1-1: an unknown owner or viewer keeps the full editor (demo mode, old rows)", () => {
  assert.equal(taskEditorMode({ ownerUserId: null }, "me"), "full");
  assert.equal(taskEditorMode({}, "me"), "full");
  assert.equal(taskEditorMode({ ownerUserId: "owner-1" }, null), "full");
  assert.equal(taskEditorMode({ ownerUserId: "owner-1" }, undefined), "full");
});

test("R1-1: the steps-only save sends nothing the route refuses from an assignee", () => {
  const patch = taskEditPatch("steps", {
    title: "عنوان", priority: "high", notes: "", subtasks: steps,
    assignee: { assigneeUserId: "x", assigneeName: "س" },
  });
  assert.deepEqual(Object.keys(patch), ["subtasks"]);
  for (const key of Object.keys(patch)) assert.ok(TASK_ASSIGNEE_FIELDS.includes(key), key);
  assert.deepEqual(patch.subtasks, steps);
});

test("R1-1: the owner's save still sends title, priority, steps, notes and a changed assignee", () => {
  const patch = taskEditPatch("full", {
    title: "عنوان", priority: "high", notes: "ملاحظة", subtasks: steps,
    assignee: { assigneeUserId: "x", assigneeName: "س" },
  });
  assert.deepEqual(patch, {
    title: "عنوان", priority: "high", subtasks: steps, notes: "ملاحظة",
    assigneeUserId: "x", assigneeName: "س",
  });
  const noAssignee = taskEditPatch("full", { title: "ع", priority: "low", subtasks: [] });
  assert.deepEqual(Object.keys(noAssignee).sort(), ["priority", "subtasks", "title"]);
});

test("R1-1 wiring: the card uses the mode, the page passes the viewer and maps the owner", () => {
  const dir = join(process.cwd(), "src/app/dashboard/lawyer/tasks");
  const card = readFileSync(join(dir, "_components/TaskCard.tsx"), "utf8");
  const page = readFileSync(join(dir, "page.tsx"), "utf8");
  const types = readFileSync(join(dir, "_types.ts"), "utf8");
  assert.match(card, /taskEditorMode\(task, viewerId\)/);
  assert.match(card, /taskEditPatch\(editMode,/);
  assert.match(page, /ownerUserId: d\.ownerUserId \?\? undefined/);
  assert.match(page, /viewerId=\{userId\}/);
  assert.match(types, /ownerUserId\?: string \| null;/);
});
