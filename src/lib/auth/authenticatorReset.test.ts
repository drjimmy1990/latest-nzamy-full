/**
 * authenticatorReset.test.ts — release 30, M3: the super admin resets a team
 * member's lost authenticator and the password alone never becomes enough.
 * Review M-1 (release 30): the password is replaced too, so a password known to
 * someone else cannot register a new app; the member sets a new one from his e-mail.
 * RUN: node --test src/lib/auth/authenticatorReset.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  RESET_ANSWER,
  RESET_DONE_AR,
  RESET_DONE_MAIL_NOT_SENT_AR,
  RESET_NO_EMAIL,
  RESET_NOT_FINISHED,
  RESET_NOT_READY,
  RESET_PARTIAL,
  parseResetReason,
  resetAuthenticatorWith,
  type AuthenticatorResetDeps,
} from "./authenticatorReset.ts";
import { staffMfaDecision, teamApiHeld, twoStepModeFor } from "./staffMfa.ts";
import { newRandomPassword } from "./randomPassword.ts";

function deps(over: Partial<AuthenticatorResetDeps> = {}) {
  const calls: string[] = [];
  const d: AuthenticatorResetDeps = {
    mark: async () => (calls.push("mark"), { data: "ok", errorCode: null }),
    readMember: async () => (calls.push("read"), { email: "m@x.test", factorIds: ["f1", "f2"] }),
    replacePassword: async () => (calls.push("password"), true),
    endSessions: async () => (calls.push("sessions"), true),
    removeFactor: async (id) => (calls.push(`remove ${id}`), true),
    tellMember: async () => (calls.push("tell"), "sent" as const),
    ...over,
  };
  return { d, calls };
}

test("locked behind the app, a new password nobody knows and every session ended, all BEFORE the old app goes", async () => {
  const { d, calls } = deps();
  const r = await resetAuthenticatorWith(d);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, message: RESET_DONE_AR });
  assert.deepEqual(calls, ["read", "mark", "password", "sessions", "read", "remove f1", "remove f2", "tell"]);
});

test("a refusal or a failed first step changes nothing", async () => {
  for (const answer of ["self", "not_authorized", "not_staff", "invalid"]) {
    const { d, calls } = deps({ mark: async () => (calls.push("mark"), { data: answer, errorCode: null }) });
    assert.equal(await resetAuthenticatorWith(d), RESET_ANSWER[answer]);
    assert.deepEqual(calls, ["read", "mark"], answer);
  }
  for (const [code, want] of [["PGRST202", RESET_NOT_READY], ["42883", RESET_NOT_READY]] as const) {
    const { d, calls } = deps({ mark: async () => ({ data: null, errorCode: code }) });
    assert.equal(await resetAuthenticatorWith(d), want);
    assert.deepEqual(calls, ["read"]);
  }
  const { d, calls } = deps({ mark: async () => ({ data: null, errorCode: "57014" }) });
  assert.equal((await resetAuthenticatorWith(d)).status, 503);
  assert.deepEqual(calls, ["read"]);
  assert.equal((await resetAuthenticatorWith(deps({ mark: async () => ({ data: "other", errorCode: null }) }).d)).status, 503);
});

test("a member with no e-mail of his own could never set a new password: refused before anything changes", async () => {
  for (const member of [{ email: null, factorIds: ["f1"] }, null]) {
    const { d, calls } = deps({ readMember: async () => (calls.push("read"), member) });
    const r = await resetAuthenticatorWith(d);
    assert.equal(r, member ? RESET_NO_EMAIL : RESET_ANSWER.unreadable);
    assert.deepEqual(calls, ["read"], "no mark, no password, no session ended");
  }
  assert.match(String((RESET_NO_EMAIL.body as { error: string }).error), /لم يتغيّر شيء/);
});

test("the old app stays until the password changed and the sessions ended: a failure there opens nothing", async () => {
  for (const failing of ["replacePassword", "endSessions"] as const) {
    const { d, calls } = deps({ [failing]: async () => false });
    assert.equal(await resetAuthenticatorWith(d), RESET_NOT_FINISHED, failing);
    assert.ok(!calls.some((c) => c.startsWith("remove")), `${failing}: the old app is kept`);
    assert.ok(!calls.includes("tell"), failing);
  }
  const threw = deps({ replacePassword: async () => { throw new Error("down"); } });
  assert.equal(await resetAuthenticatorWith(threw.d), RESET_NOT_FINISHED);
});

test("an authenticator that could not be removed is said, not called done", async () => {
  const one = deps({ removeFactor: async () => false });
  assert.equal(await resetAuthenticatorWith(one.d), RESET_PARTIAL);
  assert.ok(!one.calls.includes("tell"));
  let reads = 0;
  assert.equal(await resetAuthenticatorWith(deps({ readMember: async () => (++reads === 1 ? { email: "m@x.test", factorIds: [] } : null) }).d), RESET_PARTIAL);
  // the two messages say what to press, and that an earlier sign-in may still work for a short while
  for (const r of [RESET_PARTIAL, RESET_NOT_FINISHED]) {
    const text = (r.body as { error: string }).error;
    assert.match(text, /اضغط «إعادة تعيين تطبيق المصادقة» مرة أخرى/);
    assert.match(text, /قد يبقى دخولٌ سابق للعضو صالحاً حتى تنتهي مدته القصيرة/);
  }
});

test("a mail that did not leave is said, and the member can ask for the link himself", async () => {
  for (const tell of [async () => "not_sent" as const, async () => { throw new Error("mail"); }]) {
    const r = await resetAuthenticatorWith(deps({ tellMember: tell }).d);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ok: true, message: RESET_DONE_MAIL_NOT_SENT_AR });
  }
  assert.match(RESET_DONE_MAIL_NOT_SENT_AR, /«نسيت كلمة المرور»/);
});

test("the reason is required, 10 to 300 characters", () => {
  assert.equal(parseResetReason({ reason: "  فقد هاتفه اليوم  " }), "فقد هاتفه اليوم");
  for (const bad of [null, {}, { reason: 5 }, { reason: "   قصير   " }, { reason: "س".repeat(301) }]) {
    assert.equal(parseResetReason(bad), null);
  }
});

test("the way back: the member asks for the link in his own browser, sets a password, then registers an app", () => {
  // a link made by the server cannot open the reset form: the callback takes PKCE codes only (ruling R2)
  const recovery = read("../../lib/auth/passwordRecovery.ts");
  assert.match(recovery, /Only a PKCE `code` is\n \* ever exchanged/);
  // the forgot and reset pages are open to every account, the team's included: no two-step rule runs there
  const proxy = read("../../proxy.ts");
  const protectedList = proxy.slice(proxy.indexOf("const PROTECTED = ["), proxy.indexOf("];", proxy.indexOf("const PROTECTED = [")));
  for (const path of ["/forgot-password", "/reset-password", "/auth/"]) assert.ok(!protectedList.includes(`"${path}`), path);
  const forgot = read("../../app/forgot-password/page.tsx");
  assert.match(forgot, /supabase\.auth\.resetPasswordForEmail\(address, \{/);
  assert.doesNotMatch(forgot, /staff|nezamy_team|user_type/, "no account is turned away there");
  // the reset page saves with the sign-in service itself, not through an API the team rule holds
  const reset = read("../../app/reset-password/page.tsx");
  assert.match(reset, /supabase\.auth\.updateUser\(\{ password \}\)/);
  assert.doesNotMatch(reset, /fetch\(/);
  // signing in afterwards: the login sends him on, and the proxy holds every page until an app is registered
  assert.match(read("../../app/login/page.tsx"), /aal\?\.nextLevel === "aal2" && aal\.currentLevel !== "aal2" \? staffMfaUrlFor\(dest\) : dest/);
  assert.match(proxy, /if \(isTeamAccount\(user\)\) \{\n\s+const mfaRedirect = await twoStepRedirect\(\);/);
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
function read(rel: string) {
  return readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
}
const route = read("../../app/api/v1/admin/users/[id]/authenticator/route.ts");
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

test("the route: the new password is random, never returned, shown or logged; the mail points to the recovery page", () => {
  const post = route.slice(route.indexOf("export async function POST"));
  assert.match(post, /const password = newRandomPassword\(\);/);
  assert.match(post, /admin\.auth\.admin\.updateUserById\(id, \{ password \}\)/);
  const code = post.replace(/"[^"\n]*"/g, '""').replace(/`[^`]*`/g, "``");
  assert.equal((code.match(/\bpassword\b/g) ?? []).length, 2, "made, then passed once; never logged or answered");
  assert.match(post, /admin\.rpc\("admin_revoke_user_sessions", \{ p_user: id \}\)/);
  assert.match(post, /siteLink\(FORGOT_PASSWORD_PATH\)/);
  for (const sample of Array.from({ length: 50 }, () => newRandomPassword())) {
    assert.match(sample, /[A-Z]/);
    assert.match(sample, /[a-z]/);
    assert.match(sample, /[0-9]/);
    assert.match(sample, /[^A-Za-z0-9]/);
    assert.ok(sample.length >= 40 && Buffer.byteLength(sample) <= 72, sample.length.toString());
  }
  assert.notEqual(newRandomPassword(), newRandomPassword());
  // the card and the notice say what happens
  assert.match(card, /تُستبدل كلمة مروره/);
  assert.match(post, /واستُبدلت كلمة مرورك/);
});

test("the page carries one line for it, shown to the super admin only", () => {
  assert.equal(page.match(/StaffAuthenticatorReset/g)?.length, 3); // the import (name + path) and the line
  assert.match(page, /\{staffRole === "super_admin" && <StaffAuthenticatorReset key=\{`app-\$\{U\.id\}`\} id=\{U\.id\} \/>\}/);
  assert.match(card, /minLength=\{10\}/);
  assert.match(card, /role="alert"/);
});
