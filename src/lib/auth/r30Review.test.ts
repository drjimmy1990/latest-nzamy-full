/**
 * The independent review of the per-member switches (v9 OWN16-02), before they
 * shipped: what each finding could do, and what now stops it. The pure rules are
 * executed; each route is read for the line that asks them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { staffDecision, subscriptionChangeGrants, staffRecordNeedsStaffManage } from "./staffDecision.ts";
import { accessTokensFromCookies, teamApiHeld } from "./staffMfa.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const api = (p: string) => read(`../../app/api/v1/${p}/route.ts`);

test("H1: editing another staff member's record is staff.manage, which no switch can give", () => {
  assert.equal(staffRecordNeedsStaffManage("admin", { user_type: "individual" }), true);
  assert.equal(staffRecordNeedsStaffManage("admin", { metadata: {} }), true);
  assert.equal(staffRecordNeedsStaffManage("admin", { verified: true }), false);
  assert.equal(staffRecordNeedsStaffManage("lawyer", { user_type: "individual" }), false);
  assert.equal(staffRecordNeedsStaffManage(undefined, { user_type: "individual" }), false);
  const given = { isAdmin: true, role: "operations", tableMissing: false, extra: ["users.change_type"], revoked: [] };
  assert.equal(staffDecision(given, "users.change_type").allowed, true);
  assert.equal(staffDecision(given, "staff.manage").allowed, false);

  const route = api("admin/users/[id]");
  const asked = route.indexOf("staffRecordNeedsStaffManage(existingType, body)");
  assert.ok(asked > 0 && asked < route.indexOf("checkStaffRoleChange(adminClient, { targetId: userId"));
  assert.match(route.slice(asked, asked + 260), /await requireStaff\("staff\.manage"\)/);
  // an account that could not be read is never written to
  assert.match(route, /\(body\.user_type !== undefined \|\| body\.metadata !== undefined\) && existingError/);
});

test("M1: giving, raising or extending a plan needs entitlements.grant as well", () => {
  const now = { tier: "pro", plan_id: "lawyer-pro", status: "active" };
  assert.equal(subscriptionChangeGrants(null, { tier: "pro" }), true);
  assert.equal(subscriptionChangeGrants(null, { tier: "free" }), false);
  assert.equal(subscriptionChangeGrants(now, { tier: "enterprise" }), true);
  assert.equal(subscriptionChangeGrants(now, { plan_id: "firm-enterprise" }), true);
  assert.equal(subscriptionChangeGrants(now, { period_months: 1 }), true);
  assert.equal(subscriptionChangeGrants({ ...now, status: "cancelled" }, { status: "active" }), true);
  assert.equal(subscriptionChangeGrants(now, { status: "trialing" }), true);
  // a «free» tier does not hide a paid plan's id
  assert.equal(subscriptionChangeGrants(null, { tier: "free", plan_id: "lawyer-pro" }), true);
  assert.equal(subscriptionChangeGrants(now, { tier: "free", plan_id: "firm-enterprise" }), true);
  // taking away, and what changes nothing, stay with subscriptions.write
  assert.equal(subscriptionChangeGrants(now, { status: "cancelled" }), false);
  assert.equal(subscriptionChangeGrants(now, { tier: "free", plan_id: "lawyer-free" }), false);
  assert.equal(subscriptionChangeGrants(now, { tier: "pro", plan_id: "lawyer-pro", status: "active" }), false);
  assert.equal(subscriptionChangeGrants(now, { auto_renew: false }), false);

  for (const [p, first] of [["admin/subscriptions", ".update("], ["admin/subscriptions/[id]", ".update(updateData)"]] as const) {
    const route = api(p);
    const asked = route.indexOf("subscriptionChangeGrants(");
    assert.ok(asked > 0 && asked < route.indexOf(first), p);
    assert.match(route.slice(asked, asked + 260), /staffCan\(gate\.access, "entitlements\.grant"\)/, p);
  }
});

test("M5: a permission taken from a member closes its list and its files, not only its buttons", () => {
  const member = (revoked: string[]) => ({ isAdmin: true, role: "operations", tableMissing: false, extra: [], revoked });
  assert.equal(staffDecision(member([]), "read", { view: "orders.manage" }).allowed, true);
  const off = staffDecision(member(["orders.manage"]), "read", { view: "orders.manage" });
  assert.equal(off.allowed, false);
  assert.equal(off.allowed === false && off.status, 403);
  // a role that never held it (the auditor) keeps reading, as before
  assert.equal(staffDecision({ ...member([]), role: "auditor" }, "read", { view: "orders.manage" }).allowed, true);

  assert.match(api("admin/service-orders"), /requireStaff\("read", \{ view: "orders\.manage" \}\)/);
  assert.match(api("admin/tickets"), /requireStaff\("read", \{ view: "tickets\.manage" \}\)/);
  assert.match(api("admin/verifications"), /requireStaff\("read", \{ view: "verifications\.decide" \}\)/);
  assert.match(api("admin/revenue"), /requireStaff\("payments\.read"\)/);
  for (const p of ["attachments/zip", "service-requests/[id]/attachments/[attachmentId]", "service-requests/[id]/deliverable"]) {
    assert.match(api(p), /requestFilesStandingOf\(user\.id, /, p);
    assert.doesNotMatch(api(p), /platformStaffStandingOf\(/, p);
  }
});

test("M6: marking a real account as a demo account is the super admin's alone", () => {
  const route = api("admin/users/[id]/demo");
  assert.match(route, /if \(isDemo && gate\.role !== "super_admin"\)/);
});

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
const jwt = (payload: unknown) => `${b64({ alg: "HS256" })}.${b64(payload)}.sig`;
const sessionCookie = (token: string) => `base64-${b64({ access_token: token, refresh_token: "r" })}`;
const TEAM_AAL1 = jwt({ aal: "aal1", app_metadata: { nezamy_team: true } });
const TEAM_AAL2 = jwt({ aal: "aal2", app_metadata: { nezamy_team: true } });
const LAWYER_AAL1 = jwt({ aal: "aal1", app_metadata: { provider: "email" } });

test("M2: a team account on a password-only session is refused every API but sign-in", () => {
  for (const p of ["/api/v1/documents", "/api/v1/cases", "/api/v1/chat/rooms", "/api/v1/ai/history", "/api/library/search", "/api/ai/x"]) {
    assert.equal(teamApiHeld(p, [TEAM_AAL1]), true, p);
    assert.equal(teamApiHeld(p, [TEAM_AAL2]), false, p);
    assert.equal(teamApiHeld(p, [LAWYER_AAL1]), false, p);
    assert.equal(teamApiHeld(p, []), false, p);
    assert.equal(teamApiHeld(p, ["not a token"]), false, p);
  }
  // signing in, enrolling and signing out stay open; so do pages (their own rule)
  for (const p of ["/api/v1/auth/mfa/status", "/api/v1/auth/mfa/recover", "/api/v1/library/devices/sign-out", "/auth/mfa", "/laws"]) {
    assert.equal(teamApiHeld(p, [TEAM_AAL1]), false, p);
  }
});

test("M2: the access token is read from the session cookie, whole or in chunks", () => {
  const value = sessionCookie(TEAM_AAL1);
  assert.deepEqual(accessTokensFromCookies([{ name: "sb-auth-auth-token", value }]), [TEAM_AAL1]);
  const cut = Math.floor(value.length / 2);
  // chunks arrive in any order
  assert.deepEqual(
    accessTokensFromCookies([
      { name: "sb-auth-auth-token.1", value: value.slice(cut) },
      { name: "theme", value: "dark" },
      { name: "sb-auth-auth-token.0", value: value.slice(0, cut) },
    ]),
    [TEAM_AAL1],
  );
  const plain = JSON.stringify({ access_token: TEAM_AAL1 });
  assert.deepEqual(accessTokensFromCookies([{ name: "sb-x-auth-token", value: plain }]), [TEAM_AAL1]);
  assert.deepEqual(accessTokensFromCookies([{ name: "sb-x-auth-token", value: encodeURIComponent(plain) }]), [TEAM_AAL1]);
  assert.deepEqual(accessTokensFromCookies([{ name: "sb-x-auth-token", value: "base64-%%%" }]), []);
  assert.deepEqual(accessTokensFromCookies([{ name: "sb-x-auth-token-code-verifier", value: "x" }]), []);

  const proxy = read("../../proxy.ts");
  // the prefixes of branch 1b answer with the live user (enrol or challenge)
  assert.match(proxy, /pathname\.startsWith\("\/api\/"\) && !isProtectedApiPath\(pathname\)\) \{/);
  const asked = proxy.indexOf("teamApiHeld(pathname,");
  assert.ok(asked > 0 && asked < proxy.indexOf("const quotaResponse = await applyLibraryReadQuota(req, pathname);"));
});

test("M8 / L7: the team can always be disabled, and the new function is announced to the API", () => {
  const sql = read("../../../supabase/migrations/20270118_20_team_two_step.sql");
  assert.match(sql, /staff_role=case when m='ashraf' then 'super_admin' else 'operations' end/);
  assert.match(sql, /if m in \('ashraf','rami'\) then\n(?:\s*--[^\n]*\n)*\s*if \(m='ashraf' and not enabled_now\) or \(enabled_now and \(/);
  assert.match(read("../../../supabase/migrations/20270118_10_staff_permissions.sql"), /notify pgrst, 'reload schema';/);
});
