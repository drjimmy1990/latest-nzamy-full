/**
 * A-09 (profile audit 2026-12-10): a case page lists every hearing and task
 * the database lets the viewer read on that case, with its owner's name; the
 * controls on each row follow the PATCH rules — the owner does everything,
 * the assignee moves the outcome / status, anyone else only reads.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { caseRowRole, hearingActionsForRole } from "./caseRowRights.ts";

const SRC = join(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

test("caseRowRole: owner, assignee, or a colleague who only reads", () => {
  assert.equal(caseRowRole({ ownerUserId: "me", assigneeUserId: null }, "me"), "owner");
  assert.equal(caseRowRole({ isOwn: true, assigneeUserId: "x" }, "me"), "owner");
  assert.equal(caseRowRole({ ownerUserId: "boss", assigneeUserId: "me" }, "me"), "assignee");
  assert.equal(caseRowRole({ isOwn: false, assigneeUserId: "me" }, "me"), "assignee");
  assert.equal(caseRowRole({ ownerUserId: "boss", assigneeUserId: "other" }, "me"), "viewer");
  assert.equal(caseRowRole({ isOwn: false, assigneeUserId: null }, "me"), "viewer");
  assert.equal(caseRowRole({ ownerUserId: "boss", assigneeUserId: "me" }, undefined), "viewer", "no session id: read only");
  assert.equal(caseRowRole({}, "me"), "owner", "a row without ownership fields keeps today's behaviour");
});

test("hearingActionsForRole: the PATCH rule per role", () => {
  const all = ["edit", "postpone", "cancel", "complete", "reopen"] as const;
  assert.deepEqual(hearingActionsForRole("owner", all), [...all]);
  assert.deepEqual(hearingActionsForRole("assignee", all), ["postpone", "complete", "reopen"]);
  assert.deepEqual(hearingActionsForRole("viewer", all), []);
});

test("the hearings and tasks GETs read every RLS-allowed row when scoped to a case", () => {
  for (const p of ["app/api/v1/lawyer/hearings/route.ts", "app/api/v1/lawyer/tasks/route.ts"]) {
    const src = read(p);
    assert.match(src, /if \(caseId\) query = query\.eq\("case_request_id", caseId\);\s*else query = query\.or\(`owner_user_id\.eq\.\$\{user\.id\},assignee_user_id\.eq\.\$\{user\.id\}`\);/,
      `${p}: own rows only without caseId; RLS decides with it`);
  }
  const tasks = read("app/api/v1/lawyer/tasks/route.ts");
  assert.match(tasks, /owner_user_id, case_request_id, title/);
  assert.match(tasks, /ownerUserId: row\.owner_user_id \?\? null,/);
  assert.match(tasks, /ownerName: row\.owner_user_id && row\.owner_user_id !== viewerId \? ownerName : null,/);
});

test("both case pages draw row controls from caseRowRole and name a colleague's row", () => {
  for (const p of ["app/dashboard/lawyer/cases/[id]/page.tsx", "app/dashboard/firm/cases/[id]/page.tsx"]) {
    const src = read(p);
    assert.match(src, /caseRowRole\(t, user\.userId\)/, `${p}: task controls follow the PATCH rule`);
    assert.match(src, /ownerName: t\.ownerName \?\? null,/, `${p}: the task keeps its owner's name`);
  }
  const lawyer = read("app/dashboard/lawyer/cases/[id]/page.tsx");
  assert.match(lawyer, /hearingActionsForRole\(caseRowRole\(h\.source, user\.userId\), allowedHearingActions\(h\.source\.status\)\)/);
});
