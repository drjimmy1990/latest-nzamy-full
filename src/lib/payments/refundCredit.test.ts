/**
 * refundCredit.test.ts — release 32 (owner v10, 19 Dec 2026): a refund never pays back
 * days a later order already took off its price.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDb, has, type FakeQuery } from "./fakeDb.test-helper.ts";
import { formatHalalas } from "./catalog.ts";
import { prorationMetadata } from "./upgradeProration.ts";
import { readRefundCreditWith } from "./refundCredit.ts";
import { refundOrderWith } from "./refundCore.ts";

const WHY = { reason: "طلب العميل بعد مراجعة الإدارة" };
// 1,000 SAR before VAT, 1,150 with it
const OLD = { id: "old", user_id: "u", kind: "plan", item_id: "lawyer-pro", net_halalas: 100_000, total_halalas: 115_000, refunded_halalas: 0 };
const part = (orderId: string, creditHalalas: number) => ({ subscriptionId: `s-${orderId}`, orderId, paidNetHalalas: 100_000, periodDays: 30, remainingDays: 12, creditHalalas });
/** A later order, its metadata written by the checkout's own function. */
const later = (credits: Array<[string, number]>, over: Record<string, unknown> = {}) => ({
  id: "new", item_id: "lawyer-max", receipt_number: "NZ-2026-000300", status: "paid",
  metadata: { proration: prorationMetadata({ kind: "credit", creditHalalas: credits.reduce((n, [, c]) => n + c, 0), parts: credits.map(([o, c]) => part(o, c)), key: "k" }, 300_000) },
  ...over,
});
const NOW = new Date("2026-12-12T10:00:00Z");
/** Answers the containment read the way the database does: status, owner, and from[].order_id. */
const orders = (rows: Array<ReturnType<typeof later>>) => (q: FakeQuery) => {
  const wanted = (q.filters.find(([k]) => k === "contains")?.[2] as { proration: { from: Array<{ order_id: string }> } }).proration.from[0].order_id;
  const statuses = q.filters.find(([k, c]) => k === "in" && c === "status")?.[2] as string[];
  return rows.filter((r) => statuses.includes(r.status) && r.metadata.proration.from.some((f) => f.order_id === wanted));
};

test("the credit is compared like with like: before VAT on the new order, with VAT on the refund", async () => {
  const db = fakeDb((q) => ({ data: orders([later([["old", 40_000]])])(q) }));
  const r = await readRefundCreditWith(db.client, OLD);
  // 400 SAR before VAT is 460 SAR of the 1,150 paid: 690 left
  assert.deepEqual(r, { ok: true, credit: { creditHalalas: 46_000, maxRefundHalalas: 69_000, takenBy: [{ id: "new", item_id: "lawyer-max", receipt_number: "NZ-2026-000300" }] } });
  assert.ok(has(db.log[0], "eq", "user_id", "u"));
});

test("an old order that held no VAT gives back no VAT; a fraction is rounded against the refund; what was refunded comes off too", async () => {
  const one = fakeDb((q) => ({ data: orders([later([["old", 40_000]])])(q) }));
  const noVat = await readRefundCreditWith(one.client, { ...OLD, total_halalas: 100_000 });
  assert.equal(noVat.ok && noVat.credit?.maxRefundHalalas, 60_000);
  const odd = fakeDb((q) => ({ data: orders([later([["old", 33_333]])])(q) }));
  const rounded = await readRefundCreditWith(odd.client, OLD);
  assert.equal(rounded.ok && rounded.credit?.creditHalalas, 38_333, "38,332.95 rounds up");
  const before = fakeDb((q) => ({ data: orders([later([["old", 40_000]])])(q) }));
  const part1 = await readRefundCreditWith(before.client, { ...OLD, refunded_halalas: 60_000 });
  assert.equal(part1.ok && part1.credit?.maxRefundHalalas, 9_000);
  const all = fakeDb((q) => ({ data: orders([later([["old", 100_000]])])(q) }));
  const none = await readRefundCreditWith(all.client, { ...OLD, refunded_halalas: 60_000 });
  assert.equal(none.ok && none.credit?.maxRefundHalalas, 0, "never below zero");
});

test("only this order's share counts, over every later order that took one; nobody took any: no limit", async () => {
  const db = fakeDb((q) => ({ data: orders([later([["old", 10_000], ["another", 55_000]]), later([["old", 20_000]], { id: "new2", receipt_number: null })])(q) }));
  const r = await readRefundCreditWith(db.client, OLD);
  assert.equal(r.ok && r.credit?.creditHalalas, 34_500);
  assert.deepEqual(r.ok && r.credit?.takenBy.map((o) => o.id), ["new", "new2"]);
  const other = fakeDb((q) => ({ data: orders([later([["another", 55_000]])])(q) }));
  assert.deepEqual(await readRefundCreditWith(other.client, OLD), { ok: true, credit: null });
  const refunded = fakeDb((q) => ({ data: orders([later([["old", 40_000]], { status: "refunded" })])(q) }));
  assert.deepEqual(await readRefundCreditWith(refunded.client, OLD), { ok: true, credit: null }, "the later order was itself refunded: the days came back");
});

test("a failed read, or a credit that cannot be read, is never «no credit»", async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(await readRefundCreditWith(fakeDb(() => ({ error: { code: "57014" } })).client, OLD), { ok: false, reason: "unread" });
    const bad = later([["old", 40_000]]);
    (bad.metadata.proration.from[0] as { credit_halalas: unknown }).credit_halalas = "40000";
    assert.deepEqual(await readRefundCreditWith(fakeDb(() => ({ data: [bad] })).client, OLD), { ok: false, reason: "unread" });
    assert.deepEqual(await readRefundCreditWith(fakeDb((q) => ({ data: orders([later([["old", 40_000]])])(q) })).client, { ...OLD, net_halalas: 0 }), { ok: false, reason: "unread" });
  } finally {
    console.error = quiet;
  }
});

test("an upgrade still being paid holds the refund; one whose hour has passed does not", async () => {
  const open = (minutesAgo: number, status = "initiated") =>
    fakeDb((q) => ({ data: orders([later([["old", 40_000]], { status, created_at: new Date(NOW.getTime() - minutesAgo * 60_000).toISOString() })])(q) })).client;
  for (const status of ["created", "initiated"]) assert.deepEqual(await readRefundCreditWith(open(5, status), OLD, NOW), { ok: false, reason: "open_upgrade" });
  assert.deepEqual(await readRefundCreditWith(open(24 * 60), OLD, NOW), { ok: true, credit: null });
  const undated = fakeDb((q) => ({ data: orders([later([["old", 40_000]], { status: "created", created_at: null })])(q) }));
  assert.deepEqual(await readRefundCreditWith(undated.client, OLD, NOW), { ok: false, reason: "open_upgrade" }, "an unreadable date is treated as fresh");
});

// ── through the refund itself ───────────────────────────────────────────────
const PAID = "2026-12-10T10:00:00Z";
function world(taken: { data?: unknown; error?: { code: string } }, subscription: "active" | "cancelled" = "active", over: Record<string, unknown> = {}) {
  const events: string[] = [];
  const db = fakeDb((q) => {
    events.push(q.table);
    if (q.table === "payment_orders") {
      if (q.filters.some(([k]) => k === "contains")) return taken;
      return { data: { ...OLD, merchant: "platform", status: "paid", paid_at: PAID, fulfilled_at: PAID, moyasar_payment_id: "p", live: true, metadata: {}, ...over } };
    }
    if (q.table === "subscriptions") return { data: { id: "s-old", status: subscription } };
    if (q.table === "claim_payment_refund") return { data: { token: "t", state: "processing", method: "refund", actor_id: "admin" } };
    if (q.table === "finish_payment_refund") return { data: { done: true, tier: "free" } };
    return {};
  });
  const payment = { id: "p", status: "paid" as const, amount: 115_000, currency: "SAR", metadata: { order_id: "old" }, source: { type: "creditcard" }, invoice_id: null, refunded: 0, captured: 115_000, createdAt: null };
  const deps = {
    admin: db.client,
    now: () => new Date("2026-12-12T10:00:00Z"),
    gateway: async () => ({
      mode: "live" as const,
      fetchPayment: async () => ({ ok: true as const, data: payment }),
      refund: async () => { events.push("gateway-refund"); return { ok: true as const, data: { ...payment, status: "refunded" as const, refunded: 115_000 } }; },
      void: async () => { throw new Error("not here"); },
    }),
    syncTier: async () => {},
    notify: async () => {},
  };
  return { deps, events };
}
const MONEY = ["admin_audit_events", "claim_payment_refund", "gateway-refund", "finish_payment_refund"];

test("the refund of a credited order is refused, in review and on confirm, with the credit, who took it and what is left", async () => {
  for (const status of ["active", "cancelled"] as const) {
    for (const confirm of [false, true]) {
      const { deps, events } = world({ data: [later([["old", 40_000]])] }, status);
      const r = await refundOrderWith(deps, "old", "admin", confirm, WHY);
      assert.equal(r.status, 409);
      const error = (r.body as { error: string }).error;
      for (const part of [formatHalalas(46_000), formatHalalas(69_000), "NZ-2026-000300", "شاملة الضريبة"]) assert.ok(error.includes(part), `${status} ${confirm}: ${part}`);
      for (const e of MONEY) assert.ok(!events.includes(e), e);
    }
  }
});

test("a failed read of the later orders moves no money and names no amount", async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    for (const confirm of [false, true]) {
      const { deps, events } = world({ error: { code: "57014" } });
      const r = await refundOrderWith(deps, "old", "admin", confirm, WHY);
      assert.equal(r.status, 503);
      assert.doesNotMatch((r.body as { error: string }).error, /[0-9٠-٩]/);
      for (const e of MONEY) assert.ok(!events.includes(e), e);
    }
  } finally {
    console.error = quiet;
  }
});

// basic 8,415 → enterprise 4,273.06 paid (it carried 8,391.94) → bundle-15: 12,630.30 credited of the middle order
const MIDDLE = { item_id: "firm-enterprise", net_halalas: 427_306, total_halalas: 491_402, metadata: { proration: { credit_halalas: 839_194, list_net_halalas: 1_266_500, key: "s-first", from: [{ order_id: "first", credit_halalas: 839_194 }] } } };

test("the middle order of a chain: credited for more than it was paid itself, so nothing of it is left to refund, and the line says so", async () => {
  const row = later([["old", 1_263_030]], { item_id: "firm-bundle-15" });
  const read = await readRefundCreditWith(fakeDb((q) => ({ data: orders([row])(q) })).client, { ...OLD, ...MIDDLE });
  assert.deepEqual(read, { ok: true, credit: { creditHalalas: 491_402, maxRefundHalalas: 0, takenBy: [{ id: "new", item_id: "firm-bundle-15", receipt_number: "NZ-2026-000300" }] } });
  for (const confirm of [false, true]) {
    const { deps, events } = world({ data: [row] }, "cancelled", MIDDLE);
    const r = await refundOrderWith(deps, "old", "admin", confirm, WHY);
    assert.equal(r.status, 409);
    // never more than the payment itself: 4,914.02 paid, 4,914.02 counted, nothing left
    assert.match((r.body as { error: string }).error, new RegExp(`^احتُسب من هذه العملية ${formatHalalas(491_402)} شاملة الضريبة .*فلم يبقَ منها ما يُرد\\.$`));
    for (const e of MONEY) assert.ok(!events.includes(e), e);
  }
  // late in the year the credit is below its own payment again: the rest of the payment, never of the carried credit
  const late = await readRefundCreditWith(fakeDb((q) => ({ data: orders([later([["old", 225_541]])])(q) })).client, { ...OLD, ...MIDDLE });
  assert.equal(late.ok && late.credit?.creditHalalas, 259_373);
  assert.equal(late.ok && late.credit?.maxRefundHalalas, 491_402 - 259_373);
});

test("the newest order of a chain is refunded for what was paid for it, not for what it was worth", async () => {
  const { deps, events } = world({ data: [] }, "active", { item_id: "firm-bundle-15", net_halalas: 100_000, total_halalas: 115_000, metadata: { proration: { credit_halalas: 1_263_030, list_net_halalas: 1_363_030, key: "s", from: [{ order_id: "middle", credit_halalas: 1_263_030 }] } } });
  const asked: unknown[] = [];
  const gateway = await deps.gateway();
  deps.gateway = async () => ({ ...gateway, refund: async (...a: unknown[]) => { asked.push(...a); return (gateway.refund as () => ReturnType<typeof gateway.refund>)(); } });
  assert.equal((await refundOrderWith(deps, "old", "admin", true, WHY)).status, 200);
  assert.ok(events.includes("gateway-refund"));
  assert.equal(asked[1], 115_000, "its own total, whatever credit it carried");
});

test("while an upgrade that credited this order is being paid, its refund waits and nothing moves", async () => {
  const { deps, events } = world({ data: [later([["old", 40_000]], { status: "initiated", created_at: "2026-12-12T09:50:00Z" })] });
  const r = await refundOrderWith(deps, "old", "admin", true, WHY);
  assert.equal(r.status, 409);
  assert.match((r.body as { error: string }).error, /لم يكتمل دفعها/);
  for (const e of MONEY) assert.ok(!events.includes(e), e);
});

test("an order nobody credited is refunded as before; one already at the provider is finished without this read", async () => {
  const free = world({ data: [] });
  assert.equal((await refundOrderWith(free.deps, "old", "admin", true, WHY)).status, 200);
  assert.ok(free.events.includes("gateway-refund"));
  const flight = world({ error: { code: "57014" } }, "active", { metadata: { refund_job: { token: "t", state: "processing", method: "refund", actor_id: "admin" } } });
  const gateway = await flight.deps.gateway();
  flight.deps.gateway = async () => ({ ...gateway, fetchPayment: async () => { const p = await gateway.fetchPayment(); return { ok: true as const, data: { ...p.data, status: "refunded" as never, refunded: 115_000 } }; } });
  assert.equal((await refundOrderWith(flight.deps, "old", "admin", true)).status, 200);
  assert.ok(!flight.events.includes("gateway-refund"));
});
