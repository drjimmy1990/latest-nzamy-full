/** Run: node --test src/lib/admin/staffPermissions.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PERMISSION_GROUPS, PERMISSIONS_ANSWER, parsePermissionsBody, permissionLists, permissionsOn } from "./staffPermissions.ts";
import { SWITCHABLE_ACTIONS, SWITCHABLE_ROLES, toStaffAccess } from "../auth/staffRoles.ts";

const ID = "00000000-0000-4000-8000-000000000003";
const body = { userId: ID, role: "operations", on: ["orders.manage"], version: null, reason: "تفويض مؤقت لرامي" };

test("the screen draws every switch once, each with its Arabic name", () => {
  const drawn = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.action));
  assert.deepEqual([...drawn].sort(), [...SWITCHABLE_ACTIONS].sort());
  const labels = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.label));
  assert.equal(new Set(labels).size, labels.length);
  for (const l of labels) assert.match(l, /[\u0600-\u06FF]/);
});

test("what is stored is the difference from the role, and reads back as the same switches", () => {
  for (const role of SWITCHABLE_ROLES) {
    assert.deepEqual(permissionLists(role, permissionsOn(toStaffAccess(role)!)), { extra: [], revoked: [] }, role);
    for (const on of [[], ["settings.write", "payments.read"], [...SWITCHABLE_ACTIONS]] as const) {
      const { extra, revoked } = permissionLists(role, on);
      assert.deepEqual(permissionsOn(toStaffAccess(role, extra, revoked)!), SWITCHABLE_ACTIONS.filter((a) => (on as readonly string[]).includes(a)));
    }
  }
});

test("the body: a real reason, a known role, known switches", () => {
  assert.deepEqual(parsePermissionsBody(body), { ...body });
  for (const bad of [
    null, [], {}, { ...body, reason: "قصير" }, { ...body, reason: "س".repeat(301) }, { ...body, userId: "x" },
    { ...body, role: "super_admin" }, { ...body, role: "marketing" }, { ...body, version: undefined }, { ...body, version: "أمس" },
    { ...body, on: "orders.manage" }, { ...body, on: ["payments.refund"] }, { ...body, on: ["staff.manage"] }, { ...body, on: [null] },
  ]) assert.equal(parsePermissionsBody(bad), null, JSON.stringify(bad));
});

test("every refusal of the database function has an Arabic answer", () => {
  const sql = readFileSync(new URL("../../../supabase/migrations/20270118_10_staff_permissions.sql", import.meta.url), "utf8");
  const answers = new Set([...sql.matchAll(/return '([a-z_]+)'/g)].map((m) => m[1]));
  for (const a of answers) if (a !== "ok" && a !== "unchanged") assert.ok(PERMISSIONS_ANSWER[a], a);
});

test("a save needs the super admin, the authenticator app, and the role the screen was drawn for", () => {
  const src = readFileSync(new URL("../../app/api/v1/admin/teams/permissions/route.ts", import.meta.url), "utf8");
  const put = src.slice(src.indexOf("export async function PUT"));
  const order = ["await requireStaff(\"staff.manage\")", "superAdminRefusal(gate.role)", "ownerTotpRefusal(gate.userId)", "parsePermissionsBody(", "role !== input.role", "\"staff_permissions_change\""].map((s) => put.indexOf(s));
  assert.ok(order.every((i, n) => i > 0 && (n === 0 || i > order[n - 1])), String(order));
  assert.match(src, /requireStaff\("staff\.manage"\)/);
  assert.match(src, /return role === "super_admin"\s+\? null/);
});

test("release 30 (L3): the save says which role its lists were computed for; before 20270119_54 runs it saves as it did", () => {
  const src = readFileSync(new URL("../../app/api/v1/admin/teams/permissions/route.ts", import.meta.url), "utf8");
  assert.match(src, /rpc\("staff_permissions_change", \{ \.\.\.args, p_role: input\.role \}\)/);
  assert.match(src, /if \(error && missingFunction\(error\)\) \(\{ data, error \} = await db\.rpc\("staff_permissions_change", args\)\);/);
  const sql = readFileSync(new URL("../../../supabase/migrations/20270119_54_staff_permissions_role_check.sql", import.meta.url), "utf8");
  for (const a of [...sql.matchAll(/return '([a-z_]+)'/g)].map((m) => m[1])) assert.ok(PERMISSIONS_ANSWER[a], a);
});

test("release 30 (L4): inviting a member again under the role they hold leaves their switches alone", () => {
  const src = readFileSync(new URL("../../app/api/v1/admin/teams/route.ts", import.meta.url), "utf8");
  // a former member's old row is still rewritten: the same role alone is not enough
  assert.match(src, /const keepsRole = previousUserType === "admin" && previousRole === staffRole;/);
  assert.match(src, /if \(!change\.tableMissing && !keepsRole\) \{/);
});
