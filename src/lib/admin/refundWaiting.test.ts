/**
 * refundWaiting.test.ts — release 30, M7 (owner v9 ح٢١): a licence decision by any
 * member but the super admin never sends money back; the order waits for him.
 * RUN: node --test src/lib/admin/refundWaiting.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  HELD_REFUND_MARKS,
  REJECTION_MONEY_WAITS_AR,
  REFUND_WAITS_REPLY,
  REVIEWER_REFUND_UNRECORDED_AR,
  WAITING_REFUND_REASON_AR,
  automaticRefundReasonAr,
  ordersUnmarked,
  ordersWaiting,
  refundWaitsForSuperAdmin,
  waitingRefundReason,
  waitingRefundRow,
} from "./refundWaiting.ts";

const src = (rel: string) => readFileSync(join(import.meta.dirname, "..", "..", rel), "utf8").replace(/\r\n/g, "\n");

test("only the super admin's own decision refunds at once; an unknown role waits", () => {
  assert.equal(refundWaitsForSuperAdmin("super_admin"), false);
  for (const role of ["partner_ops", "operations", "auditor", "marketing", null, undefined, "Super_Admin"]) {
    assert.equal(refundWaitsForSuperAdmin(role), true, String(role));
  }
  assert.equal(REFUND_WAITS_REPLY.status, 409);
  assert.equal((REFUND_WAITS_REPLY.body as { refunded?: unknown }).refunded, undefined);
});

test("the waiting reasons: every paid order owed back, the licence ones named; nothing else is offered as one", () => {
  const paid = (metadata: unknown) => waitingRefundReason({ status: "paid", metadata });
  assert.equal(paid({ already_entitled: true, licence_rejected: true }), "licence_rejected");
  assert.equal(paid({ already_entitled: true, founder: "not_verified" }), "founder_not_verified");
  assert.equal(paid({ already_entitled: true, licence_superseded: true }), "licence_superseded");
  // review L-1: a higher plan running at the approval, a plan paid on a refused licence, and any other order owed back
  assert.equal(paid({ already_entitled: true, licence_higher_plan: true }), "licence_higher_plan");
  assert.equal(paid({ already_entitled: true, licence_review: true, licence_pending: true }), "licence_review");
  assert.equal(paid({ already_entitled: true }), "owed");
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

test("review L-2: a refund whose answer was unclear stays in the list as «being settled», without a button", () => {
  const row = (state: unknown) => waitingRefundRow({ status: "paid", metadata: { already_entitled: true, licence_rejected: true, refund_job: { state } } });
  for (const state of ["processing", undefined, "claimed"]) assert.deepEqual(row(state), { reason: "licence_rejected", settling: true }, String(state));
  assert.deepEqual(row("retryable"), { reason: "licence_rejected", settling: false });
  assert.equal(row("done"), null);
  assert.equal(waitingRefundRow({ status: "paid", metadata: { licence_rejected: true } }), null);
  assert.equal(waitingRefundRow({ status: "refunded", metadata: { already_entitled: true } }), null);
});

test("review M-2: what a decision left behind — orders waiting, and orders whose mark was never written", () => {
  assert.deepEqual(ordersWaiting({ review: ["a", "b", "c", "d"], unmarked: ["b"], notGranted: ["c"] }), ["a", "d"]);
  assert.deepEqual(ordersWaiting({ review: ["a"] }), ["a"]);
  assert.deepEqual(ordersUnmarked({ review: ["a", "b"], unmarked: ["b"] }), ["b"]);
  assert.deepEqual(ordersUnmarked({ review: ["a"] }), []);
  assert.equal(REVIEWER_REFUND_UNRECORDED_AR(["o-1"]), "ولم يُسجَّل الاسترداد المنتظر على الطلب o-1؛ أبلغ المشرف الرئيسي برقم الطلب.");
  assert.match(REVIEWER_REFUND_UNRECORDED_AR(["o-1", "o-2"]), /على الطلبات o-1، o-2؛/);
  // the marks a held order gets before its refund: the same as the settlements write
  assert.deepEqual(HELD_REFUND_MARKS.plan, { licence_pending: false, licence_rejected: true, already_entitled: true });
  assert.deepEqual(HELD_REFUND_MARKS.membership, { founder: "not_verified", already_entitled: true });
  assert.equal(waitingRefundReason({ status: "paid", metadata: Object.assign({ licence_pending: true }, HELD_REFUND_MARKS.plan) }), "licence_rejected");
  assert.equal(waitingRefundReason({ status: "paid", metadata: Object.assign({ founder: "pending_verification" }, HELD_REFUND_MARKS.membership) }), "founder_not_verified");
  assert.match(REJECTION_MONEY_WAITS_AR, /بانتظار رده كاملاً/);
});

test("owner v10: a refund the system runs carries a written reason the refund accepts, with the reviewer's words when there are any", async () => {
  const { cleanOverrideReason } = await import("../payments/refundEligibility.ts");
  assert.equal(automaticRefundReasonAr("reject", " الترخيص منتهٍ منذ سنة "), "رد تلقائي: رُفض توثيق الرخصة. السبب المكتوب: الترخيص منتهٍ منذ سنة");
  for (const text of [automaticRefundReasonAr("approve"), automaticRefundReasonAr("approve", "x"), automaticRefundReasonAr("reject"), automaticRefundReasonAr("reject", "  "), automaticRefundReasonAr("reject", "س".repeat(300))]) {
    assert.equal(cleanOverrideReason(text), text, "kept whole");
  }
});

test("the staff texts hold no role code or internal word", () => {
  for (const text of [automaticRefundReasonAr("approve"), automaticRefundReasonAr("reject"), ...Object.values(WAITING_REFUND_REASON_AR), REFUND_WAITS_REPLY.body.error, REJECTION_MONEY_WAITS_AR]) {
    assert.doesNotMatch(text, /[a-z_]/i, text);
  }
});

test("wiring: the licence decision hands its role to every settlement, and the settlement never reaches the gateway", () => {
  const route = src("app/api/v1/admin/verifications/[id]/route.ts");
  assert.ok(route.includes("const refundWaits = refundWaitsForSuperAdmin(gate.role);"));
  // owner v10: with the reviewer's words, the written reason of the refund it runs
  assert.match(route, /settleFounderSeatAfterDecision\([^;]*, refundWaits, reason \?\? null\)/);
  assert.match(route, /settleHeldPlansAfterDecision\([^;]*true, "own", refundWaits, reason \?\? null\)/);
  assert.match(route, /settleFirmMembersHeldPlansAfterApproval\([^;]*, refundWaits\)/);
  for (const rel of ["lib/membership/founderVerificationServer.ts", "lib/payments/heldPlanActivationServer.ts"]) {
    const s = src(rel);
    const waits = s.indexOf("if (refundWaits) return Promise.resolve(REFUND_WAITS_REPLY);");
    assert.ok(waits > 0 && waits < s.indexOf("return refundOrderWith("), rel);
    assert.ok(s.includes("{ reason: automaticRefundReasonAr(decision, rejectionReason) }"), rel);
  }
});

test("review M-2 and L-1: the reviewer is told what waits and what was not recorded; a rejected buyer is told his money waits", () => {
  const route = src("app/api/v1/admin/verifications/[id]/route.ts");
  assert.ok(route.includes("ordersWaiting(heldPlans)"));
  assert.ok(route.includes('founder?.outcome === "refund_unrecorded"'));
  assert.ok(route.includes("REVIEWER_REFUND_UNRECORDED_AR(unrecorded)"));
  assert.ok(route.includes("...(unrecorded.length > 0 ? { refundUnrecorded: unrecorded } : {})"));
  // the rejection notice is sent after the settlements, and names the money when it was not refunded
  const notice = route.indexOf('title: "لم يُقبل طلب التحقق"');
  assert.ok(notice > route.indexOf("const memberHeldPlans ="), "after the settlement");
  assert.ok(route.includes("${moneyOwed ? ` ${REJECTION_MONEY_WAITS_AR}` : \"\"}"));
  assert.ok(route.indexOf('title: "تم اعتماد حسابك"') < route.indexOf("const refundWaits ="), "the approval notice keeps its place");
  // moved later, it must still be reached: nothing returns between the status update and it
  const between = route.slice(route.lastIndexOf("if (!updated) {", notice), notice);
  assert.equal(between.slice(between.indexOf("\n  }\n")).match(/\breturn\b/g), null, "no early return before the rejection notice");
});

test("the orders page: what waits is read on its own, oldest first, and executed by the super admin in one click", () => {
  const route = src("app/api/v1/admin/payments/orders/route.ts");
  assert.match(route, /\.eq\("status", "paid"\)\.eq\("metadata->>already_entitled", "true"\)\.order\("paid_at", \{ ascending: true \}\)/);
  assert.ok(route.includes("waitingRefunds"));
  // review M-2: held orders whose licence was rejected without the mark are listed too; a failed read is «unreadable»
  assert.ok(route.includes("rejectedHeldOrders(admin)"));
  assert.ok(route.includes("owed.error || held === null"));
  assert.ok(route.includes("waitingRefundRow("));
  const refund = src("app/api/v1/admin/payments/orders/[id]/refund/route.ts");
  const waits = refund.slice(refund.indexOf("if ((body as { waiting?: unknown }).waiting === true)"), refund.indexOf("const result = await refundOrderWith("));
  assert.ok(waits.includes("isRejectedHeldOrder(admin, data)"), "a held order is checked again on the server");
  assert.ok(waits.indexOf("isRejectedHeldOrder(") < waits.indexOf("markHeldForRefund("), "checked, then marked, then refunded");
  assert.ok(waits.includes("waitingRefundRow(data)?.settling"), "one being settled is refused");
  const page = src("app/dashboard/admin/subscriptions/orders/page.tsx");
  assert.ok(page.includes("<WaitingRefunds"));
  assert.ok(page.includes("onRefund={(id, why) => void refund(id, true, why)}"));
  const list = src("app/dashboard/admin/subscriptions/orders/_components/WaitingRefunds.tsx");
  assert.match(list, /disabled=\{busy \|\| why\.trim\(\)\.length < MIN_OVERRIDE_REASON_CHARS\}/, "owner v10: not before its reason is written");
  assert.ok(list.includes("canRefund && !r.settling ?"), "the button is the super admin's only, and never on a refund being settled");
  assert.ok(list.includes("قيد التسوية"));
  assert.match(list, /بانتظار تنفيذ المشرف الرئيسي/);
});
