/**
 * Owner package v9, OWN16-02: one staff member's permissions on top of their
 * role. Run: node --test src/lib/auth/staffAccess.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  STAFF_MATRIX,
  SWITCHABLE_ACTIONS,
  SWITCHABLE_ROLES,
  staffCan,
  toStaffAccess,
  type StaffAction,
  type StaffRole,
} from "./staffRoles.ts";
import { staffDecision } from "./staffDecision.ts";
import { adminHrefVisible, adminPageAllowed, staffMaySee } from "./adminNavAccess.ts";
import { paymentLinksRoleRefusal } from "../payments/paymentLinksGate.ts";

const ROLES = Object.keys(STAFF_MATRIX) as StaffRole[];
const EVERY = [...STAFF_MATRIX.super_admin] as StaffAction[];
const OWNER_ONLY: StaffAction[] = ["payments.refund", "staff.manage", "users.delete", "users.view_as"];

test("with nothing switched, a member may do exactly what their role may", () => {
  for (const role of ROLES) {
    for (const access of [toStaffAccess(role), toStaffAccess(role, [], []), toStaffAccess(role, undefined, null), toStaffAccess(role, "settings.write", {})]) {
      for (const a of EVERY) assert.equal(staffCan(access, a), staffCan(role, a), `${role} ${a}`);
    }
  }
});

test("a switch adds one action or takes one, for that member alone", () => {
  const rami = toStaffAccess("operations", ["settings.write"], ["verifications.decide"]);
  assert.equal(staffCan(rami, "settings.write"), true);
  assert.equal(staffCan(rami, "verifications.decide"), false);
  assert.equal(staffCan(rami, "orders.manage"), true, "the rest of the role is untouched");
  assert.equal(staffCan("operations", "settings.write"), false, "the role itself did not change");
  assert.equal(staffCan("operations", "verifications.decide"), true);
});

test("refunds, the team, deleting a user and view-as never open by a switch (v9 ح٢١)", () => {
  for (const a of OWNER_ONLY) {
    assert.equal(SWITCHABLE_ACTIONS.includes(a), false, a);
    for (const role of SWITCHABLE_ROLES) {
      assert.equal(staffCan(toStaffAccess(role, OWNER_ONLY, []), a), false, `${role} ${a}`);
      // …nor by a hand-made access object that skipped toStaffAccess.
      assert.equal(staffCan({ role, extra: OWNER_ONLY, revoked: [] }, a), false, `${role} ${a} (raw)`);
    }
  }
  assert.equal(SWITCHABLE_ACTIONS.includes("read"), false, "a member who may not read is disabled, not switched");
});

test("super_admin and marketing cannot be switched", () => {
  for (const a of EVERY) {
    assert.equal(staffCan(toStaffAccess("super_admin", [], SWITCHABLE_ACTIONS), a), true, a);
    assert.equal(staffCan({ role: "super_admin", extra: [], revoked: SWITCHABLE_ACTIONS }, a), true, a);
    assert.equal(staffCan(toStaffAccess("marketing", SWITCHABLE_ACTIONS, []), a), a === "outreach.manage", a);
    assert.equal(staffCan({ role: "marketing", extra: SWITCHABLE_ACTIONS, revoked: [] }, a), a === "outreach.manage", a);
  }
});

test("unknown roles and unknown stored actions give nothing", () => {
  assert.equal(toStaffAccess("owner", ["settings.write"], []), null);
  assert.equal(staffCan(null, "read"), false);
  const a = toStaffAccess("auditor", ["settings.write", "nope", 7, "payments.refund"], ["constructor"]);
  assert.deepEqual(a, { role: "auditor", extra: ["settings.write"], revoked: [] });
  assert.deepEqual(toStaffAccess("auditor", ["settings.write"], ["settings.write"])?.extra, [], "in both lists: taken");
});

test("the server gate reads the switches, and hands the access on", () => {
  const base = { isAdmin: true, tableMissing: false, readFailed: false };
  const given = staffDecision({ ...base, role: "operations", extra: ["settings.write"] }, "settings.write");
  assert.equal(given.allowed, true);
  assert.deepEqual(given.allowed && given.access.extra, ["settings.write"]);
  const taken = staffDecision({ ...base, role: "operations", revoked: ["orders.manage"] }, "orders.manage");
  assert.equal(taken.allowed, false);
  assert.equal(!taken.allowed && taken.status, 403);
});

test("the switches hold only for an admin with a readable role", () => {
  const extra = ["settings.write"];
  const d = (over: object) =>
    staffDecision({ isAdmin: true, role: "operations", tableMissing: false, readFailed: false, extra, ...over }, "settings.write");
  assert.equal(d({ isAdmin: false }).allowed, false);
  const failed = d({ readFailed: true });
  assert.equal(!failed.allowed && failed.status, 503, "an outage lends nothing");
  assert.equal(d({ role: null }).allowed, false, "a member with no role is the auditor's row alone");
  assert.equal(d({ role: "nope" }).allowed, false);
});

test("the library area still needs library.admin on top", () => {
  const base = { isAdmin: true, tableMissing: false, readFailed: false, role: "partner_ops" };
  assert.equal(staffDecision({ ...base, extra: ["settings.write"] }, "settings.write", { area: "library" }).allowed, false);
  assert.equal(staffDecision({ ...base, extra: ["settings.write", "library.admin"] }, "settings.write", { area: "library" }).allowed, true);
  assert.equal(
    staffDecision({ ...base, role: "operations", revoked: ["library.admin"] }, "library.lock_lift", { area: "library" }).allowed,
    false,
  );
});

test("the menus and pages follow the switches", () => {
  const more = toStaffAccess("operations", ["broadcasts.send"], ["tickets.manage"]);
  assert.equal(adminHrefVisible("/dashboard/admin/broadcasts", more), true);
  assert.equal(adminHrefVisible("/dashboard/admin/tickets", more), false);
  assert.equal(adminPageAllowed("/dashboard/admin/tickets", more), false);
  assert.equal(staffMaySee(more, "staff.manage"), false);
  assert.equal(staffMaySee(null, "staff.manage"), true, "an unreadable role stays as it was: the server decides");
});

test("payment links: by role, or by name", () => {
  assert.equal(paymentLinksRoleRefusal("super_admin"), null);
  assert.equal(paymentLinksRoleRefusal(toStaffAccess("partner_ops")), null);
  assert.notEqual(paymentLinksRoleRefusal(toStaffAccess("operations")), null);
  assert.equal(paymentLinksRoleRefusal(toStaffAccess("operations", ["payment_links.write"])), null);
  assert.notEqual(paymentLinksRoleRefusal(toStaffAccess("partner_ops", [], ["payment_links.write"])), null);
  assert.notEqual(paymentLinksRoleRefusal(null), null);
});

test("the database allows exactly the same list, for the same roles", () => {
  const sql = readFileSync(new URL("../../../supabase/migrations/20270118_10_staff_permissions.sql", import.meta.url), "utf8");
  const check = /platform_staff_permissions_check check \(([\s\S]*?)\n\);/.exec(sql)?.[1] ?? "";
  const list = /array\[([\s\S]*?)\]::text\[\]/.exec(check)?.[1] ?? "";
  assert.deepEqual([...list.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort(), [...SWITCHABLE_ACTIONS].sort());
  const roles = /staff_role in \(([^)]*)\)/.exec(check)?.[1] ?? "";
  assert.deepEqual([...roles.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort(), [...SWITCHABLE_ROLES].sort());
});
