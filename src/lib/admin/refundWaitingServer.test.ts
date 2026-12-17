/**
 * refundWaitingServer.test.ts — release 30, review M-2: paid orders still HELD for
 * a licence that has since been refused, their refund mark never written. Read,
 * listed and marked against a fake service client.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/admin/refundWaitingServer.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { isRejectedHeldOrder, markHeldForRefund, rejectedHeldOrders } from "./refundWaitingServer.ts";
import { HELD_REFUND_MARKS, waitingRefundReason } from "./refundWaiting.ts";
import { fakeDb, has, type FakeHandler, type FakeQuery } from "../payments/fakeDb.test-helper.ts";

const USER = "00000000-0000-0000-0000-0000000r30m2";
const PLAN = "00000000-0000-0000-0000-0000000p30m2";
const SEAT = "00000000-0000-0000-0000-0000000s30m2";

const heldPlan = (metadata: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => ({
  id: PLAN, user_id: USER, kind: "plan", item_id: "lawyer-pro", status: "paid", total_halalas: 458850,
  receipt_number: "NZ-2026-000300", paid_at: "2026-12-01T08:00:00Z", live: true, metadata: { licence_pending: true, ...metadata }, ...over,
});
const heldSeat = (metadata: Record<string, unknown> = {}) => ({
  id: SEAT, user_id: USER, kind: "membership", item_id: "lawyer-founder-2026", status: "paid", total_halalas: 100000,
  receipt_number: "NZ-2026-000301", paid_at: "2026-12-02T08:00:00Z", live: true, metadata: { founder: "pending_verification", ...metadata },
});

/** A lawyer whose licence has this status; `fail` breaks the named read. */
function lawyerDb(status: string | null, fail?: "profiles" | "lawyer_profiles", over?: FakeHandler) {
  return fakeDb((q) => {
    const r = over?.(q);
    if (r) return r;
    if (q.table === fail) return { error: { code: "08006" } };
    if (q.table === "profiles") return { data: { user_type: "lawyer" } };
    if (q.table === "lawyer_profiles") return { data: status ? { verification_status: status, user_id: USER } : null };
    return { data: [] };
  });
}

test("a held plan: refused (rejected or suspended) → true; pending or verified → false; a failed read → null", async () => {
  for (const [status, want] of [["rejected", true], ["suspended", true], ["pending", false], ["verified", false]] as const) {
    assert.equal(await isRejectedHeldOrder(lawyerDb(status).client, heldPlan()), want, status);
  }
  assert.equal(await isRejectedHeldOrder(lawyerDb("rejected", "profiles").client, heldPlan()), null);
});

test("a held founder seat: rejected or suspended → true; pending or verified → false; a failed read → null", async () => {
  for (const [status, want] of [["rejected", true], ["suspended", true], ["pending", false], ["verified", false]] as const) {
    assert.equal(await isRejectedHeldOrder(lawyerDb(status).client, heldSeat()), want, status);
  }
  assert.equal(await isRejectedHeldOrder(lawyerDb("rejected", "lawyer_profiles").client, heldSeat()), null);
});

test("never an order already marked, one whose refund started, an unpaid one, or one not held", async () => {
  const db = lawyerDb("rejected");
  const no = [
    heldPlan({ already_entitled: true }),
    heldPlan({ refund_job: { state: "retryable" } }),
    heldPlan({ refund_job: { state: "processing" } }),
    heldPlan({}, { status: "refunded" }),
    heldPlan({}, { user_id: null }),
    heldPlan({ licence_pending: false }),
    heldPlan({}, { item_id: "no-such-item" }),
    heldSeat({ founder: "activated" }),
    heldSeat({ already_entitled: true }),
  ];
  for (const order of no) assert.equal(await isRejectedHeldOrder(db.client, order), false, JSON.stringify(order.metadata));
  assert.equal(db.log.length, 0, "decided without reading a licence");
});

test("the list: held plans and seats read apart, only the refused ones returned; any failed read → null, never empty", async () => {
  const rows: FakeHandler = (q) =>
    q.table === "payment_orders"
      ? { data: has(q, "eq", "kind", "plan") ? [heldPlan()] : [heldSeat()] }
      : undefined;
  const ok = lawyerDb("rejected", undefined, rows);
  assert.deepEqual((await rejectedHeldOrders(ok.client))?.map((o) => o.id), [PLAN, SEAT]);
  const reads = ok.log.filter((q) => q.table === "payment_orders");
  assert.equal(reads.length, 2);
  assert.ok(reads.every((q) => has(q, "eq", "status", "paid")));
  assert.ok(reads.some((q) => has(q, "eq", "kind", "plan") && has(q, "eq", "metadata->>licence_pending", "true")));
  assert.ok(reads.some((q) => has(q, "eq", "kind", "membership") && has(q, "eq", "metadata->>founder", "pending_verification")));
  assert.deepEqual(await rejectedHeldOrders(lawyerDb("pending", undefined, rows).client), []);
  // the order read fails, or one licence read fails
  const broken = lawyerDb("rejected", undefined, (q) => (q.table === "payment_orders" && has(q, "eq", "kind", "membership") ? { error: { code: "57014" } } : rows(q)));
  assert.equal(await rejectedHeldOrders(broken.client), null);
  assert.equal(await rejectedHeldOrders(lawyerDb("rejected", "lawyer_profiles", rows).client), null);
});

test("the mark: the settlements' own patch, retried once, true only once written", async () => {
  const marks = (log: FakeQuery[]) => log.filter((q) => q.table === "merge_payment_order_metadata").map((q) => q.payload);
  const ok = fakeDb(() => ({ data: null }));
  assert.equal(await markHeldForRefund(ok.client, { id: PLAN, kind: "plan" }), true);
  assert.equal(await markHeldForRefund(ok.client, { id: SEAT, kind: "membership" }), true);
  assert.deepEqual(marks(ok.log), [
    { p_order: PLAN, p_patch: HELD_REFUND_MARKS.plan },
    { p_order: SEAT, p_patch: HELD_REFUND_MARKS.membership },
  ]);
  let n = 0;
  const once = fakeDb(() => (++n === 1 ? { error: { code: "40P01" } } : { data: null }));
  assert.equal(await markHeldForRefund(once.client, { id: PLAN, kind: "plan" }), true);
  assert.equal(marks(once.log).length, 2);
  const never = fakeDb(() => ({ error: { code: "57014" } }));
  assert.equal(await markHeldForRefund(never.client, { id: PLAN, kind: "plan" }), false);
  assert.equal(marks(never.log).length, 2, "one retry, no more");
  // once marked, the order is on the ordinary list, ready for the one click
  assert.equal(waitingRefundReason({ status: "paid", metadata: Object.assign(heldPlan().metadata, HELD_REFUND_MARKS.plan) }), "licence_rejected");
});
