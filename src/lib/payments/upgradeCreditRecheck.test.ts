/**
 * upgradeCreditRecheck.test.ts — release 32 fix round (19 Dec 2026): a price is
 * frozen at the checkout and paid up to an hour later. The grant reads the
 * credited orders once more: one that is no longer paid, or is being refunded,
 * or a paid plan bought meanwhile that the grant would cancel, and nothing is
 * granted — the order waits for a refund review. Real checkout, real grant.
 *
 * Run: node --test src/lib/payments/upgradeCreditRecheck.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { at, firmWorld, type Bought } from "./firmWorld.test-helper.ts";
import { fakeDb } from "./fakeDb.test-helper.ts";
import { paymentResultView } from "./resultView.ts";
import { refundOrderWith } from "./refundCore.ts";
import { REFUND_OPEN_UPGRADE_AR } from "./refundCredit.ts";

const REVIEW = { ok: true, alreadyEntitled: true, creditChanged: true } as const;
const GRANTED = { ok: true, alreadyEntitled: false } as const;

/** A plain plan (renewed early or not), and the form of the next plan open in another tab. */
async function opened(itemId: string, renewed = false) {
  const w = firmWorld();
  await w.buy("firm-basic", 0);
  if (renewed) await w.buy("firm-basic", 1);
  const b = await w.checkout(itemId, 2);
  assert.equal(b.status, 200, b.error);
  assert.ok(b.credit > 0);
  return { w, b, before: w.subs.map((s) => ({ ...s })) };
}
type Opened = Awaited<ReturnType<typeof opened>>;

/** Nothing granted, nothing cancelled, no seat made; the order is in the refund review. */
async function assertReview({ w, b, before }: Opened, name: string) {
  assert.deepEqual(await w.fulfil(b.order!, 2), REVIEW, name);
  assert.deepEqual(w.subs, before, name);
  assert.equal(w.seats.length, 0, name);
  assert.equal(w.log.some((q) => q.table === "grant_plan_subscription" && (q.payload as { p_order: string }).p_order === b.order!.id), false, name);
}

test("a credited order refunded, voided, gone or being refunded while the form was open: nothing is granted", async () => {
  for (const itemId of ["firm-bundle-5", "firm-bundle-15", "firm-enterprise"]) {
    for (const spoil of [
      { status: "refunded" }, { status: "voided" }, { id: "another-order" },
      { metadata: { refund_job: { state: "processing" } } }, { metadata: { refund_job: { state: "done" } } },
    ]) {
      const o = await opened(itemId);
      Object.assign(o.w.orders[0], spoil);
      await assertReview(o, `${itemId} ${JSON.stringify(spoil)}`);
    }
    // a refund that was released before any money moved holds nothing
    const o = await opened(itemId);
    Object.assign(o.w.orders[0], { metadata: { refund_job: { state: "retryable" } } });
    assert.deepEqual(await o.w.fulfil(o.b.order!, 2), GRANTED, itemId);
  }
});

test("a renewed plan, both years credited: one of the two refunded before the payment is enough to stop the grant", async () => {
  for (const i of [0, 1]) {
    const o = await opened("firm-bundle-15", true);
    Object.assign(o.w.orders[i], { status: "refunded" });
    await assertReview(o, `period ${i + 1}`);
  }
  const fine = await opened("firm-bundle-15", true);
  assert.deepEqual(await fine.w.fulfil(fine.b.order!, 2), GRANTED);
});

test("the plan renewed and paid in another tab: the higher plan is not granted over a year nobody credited, and can be bought again", async () => {
  const o = await opened("firm-bundle-15");
  await o.w.buy("firm-basic", 2);
  const before = o.w.subs.map((s) => ({ ...s }));
  await assertReview({ ...o, before }, "renewal meanwhile");
  const again = await o.w.buy("firm-bundle-15", 2);
  assert.deepEqual([again.status, again.grant], [200, GRANTED]);
  assert.equal(again.credit, 836889 + 841500, "both years this time");
});

test("what was not paid, or is not cancelled by the grant, changes nothing", async () => {
  // the team granted a lower plan meanwhile: no order behind it, replaced as before
  const gift = await opened("firm-enterprise");
  gift.w.subs.push({ ...gift.w.subs[0], id: "gift", metadata: {} });
  assert.deepEqual(await gift.w.fulfil(gift.b.order!, 2), GRANTED);
  // the credited plan simply ended before a held order was released
  const ended = await opened("firm-enterprise");
  ended.w.subs[0].current_period_end = at(1).toISOString();
  assert.deepEqual(await ended.w.fulfil(ended.b.order!, 2), GRANTED);
});

test("the orders cannot be read: a failure the sweep retries, never a grant; the retry grants once", async () => {
  const o = await opened("firm-enterprise");
  o.w.state.first = (q) => (q.table === "payment_orders" && q.op === "select" ? { error: { code: "57014", message: "timeout" } } : undefined);
  const r = await o.w.fulfil(o.b.order!, 2);
  assert.equal(r.ok, false);
  assert.deepEqual(o.w.subs, o.before);
  o.w.state.first = null;
  assert.deepEqual(await o.w.fulfil(o.b.order!, 2), GRANTED);
  // granted: a later refund of the credited order, or a repeated webhook, does not undo it
  Object.assign(o.w.orders[0], { status: "refunded" });
  assert.deepEqual(await o.w.fulfil(o.b.order!, 3), GRANTED);
  assert.equal(o.w.subs.length, 2);
});

test("a credit without the orders it came from is never granted on trust", async () => {
  for (const proration of ["odd", {}, { from: "odd" }, { from: [] }, { from: [null] }, { from: [{ subscription_id: "x" }] }, { from: [{ order_id: "x" }] }]) {
    const o = await opened("firm-enterprise");
    o.b.order!.metadata = { proration };
    await assertReview(o, JSON.stringify(proration));
  }
});

test("an order with no credit is granted exactly as before: no order is read, whatever runs or was refunded", async () => {
  const stories: Array<[string, Array<[string, number]>, string]> = [
    ["no plan", [], "firm-enterprise"],
    ["a renewal", [["firm-basic", 0]], "firm-basic"],
    ["the same bundle again", [["firm-bundle-5", 0]], "firm-bundle-5"],
  ];
  for (const [name, earlier, itemId] of stories) {
    const w = firmWorld();
    for (const [id, day] of earlier) await w.buy(id, day);
    const b = await w.checkout(itemId, 2);
    assert.equal("proration" in b.order!.metadata!, false, name);
    for (const o of w.orders.slice(0, -1)) o.status = "refunded";
    const from = w.log.length;
    assert.deepEqual(await w.fulfil(b.order!, 2), GRANTED, name);
    assert.equal(w.log.slice(from).some((q) => q.table === "payment_orders"), false, name);
    const row = w.subs.at(-1)!;
    assert.equal(row.current_period_start, earlier.length ? w.subs[0].current_period_end : at(2).toISOString(), name);
  }
  // a form opened before the firm held any plan: the plan bought meanwhile is replaced, as before
  const w = firmWorld();
  const b = await w.checkout("firm-enterprise", 0);
  await w.buy("firm-basic", 0);
  assert.deepEqual(await w.fulfil(b.order!, 0), GRANTED);
  assert.equal(w.subs.at(-1)!.current_period_start, at(0).toISOString());
});

test("the checkout: an order being refunded is not credited, one whose refund was released is", async () => {
  for (const [state, credit] of [["processing", 0], ["done", 0], ["retryable", 836889]] as const) {
    const w = firmWorld();
    await w.buy("firm-basic", 0);
    w.orders[0].metadata = { refund_job: { state } };
    const b = await w.checkout("firm-enterprise", 2);
    assert.deepEqual([b.status, b.credit], [200, credit], state);
  }
});

test("the other side: while the upgrade's form is open, neither credited year can be refunded; after its hour it can", async () => {
  const { w } = await opened("firm-bundle-15", true);
  const refund = (orderId: string, minutes: number) => {
    const events: string[] = [];
    const order = w.orders.find((o) => o.id === orderId)!;
    const client = fakeDb((q) => {
      events.push(q.table);
      const wanted = (q.filters.find(([op]) => op === "contains")?.[2] as { proration: { from: Array<{ order_id: string }> } } | undefined)?.proration.from[0].order_id;
      if (q.table === "payment_orders" && wanted) {
        return { data: w.orders.filter((o) => (o.metadata?.proration as { from?: Array<{ order_id: string }> } | undefined)?.from?.some((f) => f.order_id === wanted)) };
      }
      if (q.table === "payment_orders") return { data: { ...order, merchant: "platform", paid_at: order.created_at, fulfilled_at: order.created_at, refunded_halalas: 0 } };
      if (q.table === "subscriptions") return { data: { id: "s", status: "active" } };
      return {};
    }).client;
    return refundOrderWith({
      admin: client, now: () => new Date(at(2).getTime() + minutes * 60_000),
      gateway: async () => { throw new Error("no gateway in a review"); },
      syncTier: async () => {}, notify: async () => {},
    } as unknown as Parameters<typeof refundOrderWith>[0], orderId, "admin", false);
  };
  for (const id of [w.orders[0].id, w.orders[1].id]) {
    assert.deepEqual(await refund(id, 64), { status: 409, body: { error: REFUND_OPEN_UPGRADE_AR } });
    assert.equal((await refund(id, 66)).status, 200);
  }
});

test("the notice of such an order never says the running plan covers what was bought", async () => {
  const { w, b }: { w: ReturnType<typeof firmWorld>; b: Bought } = await opened("firm-enterprise");
  Object.assign(w.orders[0], { status: "refunded" });
  await w.fulfil(b.order!, 2);
  const result = { outcome: "already_done" as const, reason: "already_entitled", receiptNumber: "NZ-2026-000009" };
  const order = { id: b.order!.id, kind: "plan", item_id: "firm-enterprise", billing: "yearly", status: "paid", receipt_number: null };
  const v = paymentResultView(result, { ...order, credited_key: "sub-1" });
  assert.equal(v.tone, "review");
  assert.match(v.body, /ولم نغيّر اشتراكك الحالي\. رقم الإيصال: NZ-2026-000009\. ستراجع الإدارة الدفعة لاسترداد المبلغ\.$/);
  // an order that credited nothing keeps its sentence: a better plan runs
  assert.match(paymentResultView(result, order).body, /لأنه يشمل ما اشتريته/);
  const { readFileSync } = await import("node:fs");
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.match(src("./fulfillCore.ts"), /creditedPlan: !!order\.metadata\?\.proration,/);
  assert.match(src("../../app/payments/result/page.tsx"), /credited_key:metadata->proration->>key/);
});
