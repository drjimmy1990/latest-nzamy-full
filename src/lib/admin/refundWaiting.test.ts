/**
 * refundWaiting.test.ts — release 30, M7 (owner v9 ح٢١): a licence decision by any
 * member but the super admin never sends money back; the order waits for him.
 * RUN: node --test src/lib/admin/refundWaiting.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REFUND_WAITS_REPLY, WAITING_REFUND_REASON_AR, refundWaitsForSuperAdmin, waitingRefundReason } from "./refundWaiting.ts";

const src = (rel: string) => readFileSync(join(import.meta.dirname, "..", "..", rel), "utf8").replace(/\r\n/g, "\n");

test("only the super admin's own decision refunds at once; an unknown role waits", () => {
  assert.equal(refundWaitsForSuperAdmin("super_admin"), false);
  for (const role of ["partner_ops", "operations", "auditor", "marketing", null, undefined, "Super_Admin"]) {
    assert.equal(refundWaitsForSuperAdmin(role), true, String(role));
  }
  assert.equal(REFUND_WAITS_REPLY.status, 409);
  assert.equal((REFUND_WAITS_REPLY.body as { refunded?: unknown }).refunded, undefined);
});

test("the waiting reasons: a rejected licence, a founder seat, a lower held plan; nothing else is offered as one", () => {
  const paid = (metadata: unknown) => waitingRefundReason({ status: "paid", metadata });
  assert.equal(paid({ already_entitled: true, licence_rejected: true }), "licence_rejected");
  assert.equal(paid({ already_entitled: true, founder: "not_verified" }), "founder_not_verified");
  assert.equal(paid({ already_entitled: true, licence_superseded: true }), "licence_superseded");
  assert.equal(paid({ already_entitled: true }), null);
  assert.equal(paid({ licence_rejected: true }), null, "a plan activated since is not owed back");
  for (const metadata of [null, undefined, "x", 3]) assert.equal(paid(metadata), null);
  for (const status of ["refunded", "voided", "created", undefined]) {
    assert.equal(waitingRefundReason({ status, metadata: { already_entitled: true, licence_rejected: true } }), null, String(status));
  }
});

test("never double: a refund that started is not offered again; one the provider refused is", () => {
  const withJob = (state: unknown) => waitingRefundReason({ status: "paid", metadata: { already_entitled: true, licence_rejected: true, refund_job: { state } } });
  for (const state of ["processing", "done", undefined]) assert.equal(withJob(state), null, String(state));
  assert.equal(withJob("retryable"), "licence_rejected");
});

test("the staff texts hold no role code or internal word", () => {
  for (const text of [...Object.values(WAITING_REFUND_REASON_AR), REFUND_WAITS_REPLY.body.error]) {
    assert.doesNotMatch(text, /[a-z_]/i, text);
  }
});

test("wiring: the licence decision hands its role to every settlement, and the settlement never reaches the gateway", () => {
  const route = src("app/api/v1/admin/verifications/[id]/route.ts");
  assert.ok(route.includes("const refundWaits = refundWaitsForSuperAdmin(gate.role);"));
  assert.match(route, /settleFounderSeatAfterDecision\([^;]*, refundWaits\)/);
  assert.match(route, /settleHeldPlansAfterDecision\([^;]*true, "own", refundWaits\)/);
  assert.match(route, /settleFirmMembersHeldPlansAfterApproval\([^;]*, refundWaits\)/);
  for (const rel of ["lib/membership/founderVerificationServer.ts", "lib/payments/heldPlanActivationServer.ts"]) {
    const s = src(rel);
    const waits = s.indexOf("if (refundWaits) return Promise.resolve(REFUND_WAITS_REPLY);");
    assert.ok(waits > 0 && waits < s.indexOf("return refundOrderWith("), rel);
  }
});

test("the orders page: what waits is read on its own, oldest first, and executed by the super admin in one click", () => {
  const route = src("app/api/v1/admin/payments/orders/route.ts");
  assert.match(route, /\.eq\("status", "paid"\)\.eq\("metadata->>already_entitled", "true"\)\.order\("paid_at", \{ ascending: true \}\)/);
  assert.ok(route.includes("waitingRefunds"));
  const page = src("app/dashboard/admin/subscriptions/orders/page.tsx");
  assert.ok(page.includes("<WaitingRefunds"));
  assert.ok(page.includes("onRefund={id => void refund(id, true, true)}"));
  const list = src("app/dashboard/admin/subscriptions/orders/_components/WaitingRefunds.tsx");
  assert.ok(list.includes("canRefund ?"), "the button is the super admin's only");
  assert.match(list, /بانتظار تنفيذ المشرف الرئيسي/);
});
