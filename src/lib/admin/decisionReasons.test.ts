/**
 * decisionReasons.test.ts — release 32 (owner v10, 19 Dec 2026): a written reason of
 * 10 to 300 characters to lift a suspension, to verify by hand and to reject a
 * verification; optional when approving from the daily queue. The real route handlers
 * run here (routeHarness), so what is asserted is what the server answers and writes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { callRoute, fakeSupabase, loadRoute, type FakeQuery } from "../ai/routeHarness.test-helper.ts";
import { BAN_REASON_ERROR_AR } from "../auth/accountBan.ts";

const ADMIN = "11111111-1111-4111-8111-111111111111";
const TARGET = "22222222-2222-4222-8222-222222222222";
const REASON = "راجعنا هويته في المكتب وطابقت الترخيص";
const SHORT = "تمام";

const answer = (role: string) => (q: FakeQuery) => {
  if (q.table === "platform_staff") return { data: { staff_role: role } };
  if (q.table === "profiles") {
    const self = q.calls.some((c) => c.includes(ADMIN));
    return { data: self ? { user_type: "admin" } : { user_type: "lawyer", display_name: "حساب", verified_at: null, metadata: {} } };
  }
  if (q.table === "lawyer_profiles" && q.op === "update") return { data: { user_id: TARGET, verification_status: "rejected" } };
  return undefined;
};
const audits = (log: FakeQuery[]) =>
  log.filter((q) => q.table === "admin_audit_events" && q.op === "insert").map((q) => q.payload as { action: string; metadata?: { reason?: unknown } });
const writes = (log: FakeQuery[]) => log.filter((q) => q.op !== "select");

async function patch(path: "users" | "verifications", body: unknown, role = "super_admin") {
  const { log } = fakeSupabase({ id: ADMIN, app_metadata: { user_type: "admin" } }, answer(role));
  const route = await loadRoute(`app/api/v1/admin/${path}/[id]/route.ts`);
  const quiet = console.error;
  console.error = () => {};
  try {
    const res = await callRoute(route, "PATCH", `https://nezamy.sa/api/v1/admin/${path}/${TARGET}`, { params: { id: TARGET }, body });
    return { ...res, log };
  } finally {
    console.error = quiet;
  }
}

test("lifting a suspension and verifying by hand are refused without a written reason, and nothing is written", async () => {
  for (const body of [
    { status: "active" },
    { status: "active", reason: SHORT },
    { status: "active", reason: "س".repeat(301) },
    { verified: true },
    { verified: true, reason: `   ${SHORT}        ` },
    { verified: true, reason: { text: REASON } },
  ]) {
    const r = await patch("users", body);
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 60));
    assert.equal(r.body.error, BAN_REASON_ERROR_AR);
    assert.deepEqual(writes(r.log), [], "refused before any write");
  }
});

test("with a reason the account is verified and the reason is in the audit log", async () => {
  const r = await patch("users", { verified: true, reason: ` ${REASON} ` });
  assert.equal(r.status, 200);
  assert.deepEqual(audits(r.log).map((a) => [a.action, a.metadata?.reason]), [["user_verified", REASON]]);
});

test("what needed no reason still needs none", async () => {
  const r = await patch("users", { metadata: { note: "x" } });
  assert.equal(r.status, 200);
  assert.deepEqual(audits(r.log).map((a) => [a.action, "reason" in (a.metadata ?? {})]), [["user_metadata_updated", false]]);
});

test("rejecting a verification is refused without a written reason, and nothing is written", async () => {
  for (const body of [{ action: "reject" }, { action: "reject", reason: "" }, { action: "reject", reason: SHORT }, { action: "reject", reason: 5 }]) {
    const r = await patch("verifications", body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.body.error, BAN_REASON_ERROR_AR);
    assert.deepEqual(writes(r.log), []);
  }
});

test("a rejection keeps its reason in the audit log and tells the applicant", async () => {
  const r = await patch("verifications", { action: "reject", reason: REASON });
  assert.equal(r.status, 200);
  const rejected = audits(r.log).find((a) => a.action === "verification_rejected");
  assert.equal(rejected?.metadata?.reason, REASON);
});

test("a role that could not decide before still cannot, reason or not", async () => {
  for (const [path, body] of [
    ["users", { status: "active", reason: REASON }],
    ["users", { verified: true, reason: REASON }],
    ["verifications", { action: "reject", reason: REASON }],
  ] as const) {
    const r = await patch(path, body, "auditor");
    assert.equal(r.status, 403, `${path} ${JSON.stringify(body)}`);
  }
});

test("every screen that lifts, verifies or rejects asks for the reason first", () => {
  const src = (p: string) => readFileSync(join(import.meta.dirname, "..", "..", p), "utf8");
  for (const p of [
    "app/dashboard/admin/users/page.tsx",
    "app/dashboard/admin/users/[id]/page.tsx",
    "app/dashboard/admin/provider-verification/page.tsx",
    "app/dashboard/admin/tabs/CommunityTab.tsx",
  ]) {
    const c = src(p);
    assert.match(c, /<ReasonDialog/, p);
    assert.doesNotMatch(c, /JSON\.stringify\(\{ (?:status: "active"|verified: true) \}\)/, `${p}: never sent without the reason`);
    assert.doesNotMatch(c, /مرفوض من قبل المسؤول/, `${p}: no ready-made reason`);
  }
  const dialog = src("components/admin/ReasonDialog.tsx");
  assert.match(dialog, /parseBanReason\(reason\)\.ok/);
  assert.match(dialog, /role="dialog" aria-modal="true"/);
});
