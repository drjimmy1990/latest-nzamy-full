/**
 * authenticatorReset.test.ts — release 30, M3: the super admin resets a team
 * member's lost authenticator and the password alone never becomes enough.
 * RUN: node --test src/lib/auth/authenticatorReset.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  RESET_ANSWER,
  RESET_NOT_READY,
  RESET_PARTIAL,
  parseResetReason,
  resetAuthenticatorWith,
  type AuthenticatorResetDeps,
} from "./authenticatorReset.ts";
import { staffMfaDecision, teamApiHeld, twoStepModeFor } from "./staffMfa.ts";

function deps(over: Partial<AuthenticatorResetDeps> = {}) {
  const calls: string[] = [];
  const d: AuthenticatorResetDeps = {
    mark: async () => (calls.push("mark"), { data: "ok", errorCode: null }),
    readMember: async () => (calls.push("read"), { email: "m@x.test", factorIds: ["f1", "f2"] }),
    removeFactor: async (id) => (calls.push(`remove ${id}`), true),
    tellMember: async () => void calls.push("tell"),
    ...over,
  };
  return { d, calls };
}

test("the account is locked behind the app BEFORE its old authenticator is removed", async () => {
  const { d, calls } = deps();
  const r = await resetAuthenticatorWith(d);
  assert.equal(r.status, 200);
  assert.deepEqual(calls, ["mark", "read", "remove f1", "remove f2", "tell"]);
});

test("a refusal or a failed first step removes nothing", async () => {
  for (const answer of ["self", "not_authorized", "not_staff", "invalid"]) {
    const { d, calls } = deps({ mark: async () => ({ data: answer, errorCode: null }) });
    assert.equal(await resetAuthenticatorWith(d), RESET_ANSWER[answer]);
    assert.deepEqual(calls, [], answer);
  }
  for (const [code, want] of [["PGRST202", RESET_NOT_READY], ["42883", RESET_NOT_READY]] as const) {
    const { d, calls } = deps({ mark: async () => ({ data: null, errorCode: code }) });
    assert.equal(await resetAuthenticatorWith(d), want);
    assert.deepEqual(calls, []);
  }
  const { d, calls } = deps({ mark: async () => ({ data: null, errorCode: "57014" }) });
  assert.equal((await resetAuthenticatorWith(d)).status, 503);
  assert.deepEqual(calls, []);
  assert.equal((await resetAuthenticatorWith(deps({ mark: async () => ({ data: "other", errorCode: null }) }).d)).status, 503);
});

test("an authenticator that could not be removed is said, not called done", async () => {
  const one = deps({ removeFactor: async () => false });
  assert.equal(await resetAuthenticatorWith(one.d), RESET_PARTIAL);
  assert.ok(!one.calls.includes("tell"));
  assert.equal(await resetAuthenticatorWith(deps({ readMember: async () => null }).d), RESET_PARTIAL);
});

test("a failed notice does not undo the answer", async () => {
  const { d } = deps({ tellMember: async () => { throw new Error("mail"); } });
  assert.equal((await resetAuthenticatorWith(d)).status, 200);
});

test("the reason is required, 10 to 300 characters", () => {
  assert.equal(parseResetReason({ reason: "  فقد هاتفه اليوم  " }), "فقد هاتفه اليوم");
  for (const bad of [null, {}, { reason: 5 }, { reason: "   قصير   " }, { reason: "س".repeat(301) }]) {
    assert.equal(parseResetReason(bad), null);
  }
});

test("after the reset: the next sign-in must register an app, and can reach the page that does it", () => {
  const member = { app_metadata: { nezamy_team: true } };
  // whatever the global switch says, a marked account without an app is held…
  assert.equal(twoStepModeFor(member, {}), "required");
  const held = staffMfaDecision({ hasVerifiedFactor: false, aal: "aal1", mode: twoStepModeFor(member, {}) });
  assert.equal(held.ok, false);
  assert.equal(!held.ok && held.need, "enroll");
  // …every API but the sign-in ones refuses him; those stay open, so it is never a lockout
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const token = `${b64({ alg: "none" })}.${b64({ aal: "aal1", app_metadata: { nezamy_team: true } })}.x`;
  assert.equal(teamApiHeld("/api/v1/admin/users", [token]), true);
  assert.equal(teamApiHeld("/api/v1/auth/mfa/status", [token]), false);
});

// ── the route and the screen ────────────────────────────────────────────────
const route = readFileSync(new URL("../../app/api/v1/admin/users/[id]/authenticator/route.ts", import.meta.url), "utf8");
const card = readFileSync(new URL("../../components/admin/StaffAuthenticatorReset.tsx", import.meta.url), "utf8");
const page = readFileSync(new URL("../../app/dashboard/admin/users/[id]/page.tsx", import.meta.url), "utf8");

test("the route: super admin by role, his own session opened with the app, never himself", () => {
  const post = route.slice(route.indexOf("export async function POST"));
  assert.match(post, /await requireStaff\("staff\.manage"\)/);
  assert.match(post, /gate\.role !== "super_admin"/);
  assert.match(post, /await ownerTotpRefusal\(gate\.userId\)/);
  assert.match(post, /RESET_ANSWER\.self/);
  assert.ok(post.indexOf("ownerTotpRefusal(gate.userId)") < post.indexOf("staff_authenticator_reset"));
  assert.match(route, /admin\.auth\.admin\.mfa\.deleteFactor\(/);
});

test("the page carries one line for it, shown to the super admin only", () => {
  assert.equal(page.match(/StaffAuthenticatorReset/g)?.length, 3); // the import (name + path) and the line
  assert.match(page, /\{staffRole === "super_admin" && <StaffAuthenticatorReset key=\{`app-\$\{U\.id\}`\} id=\{U\.id\} \/>\}/);
  assert.match(card, /minLength=\{10\}/);
  assert.match(card, /role="alert"/);
});
