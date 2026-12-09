/**
 * redeemSupersedesOrders.test.ts — review I2 (fix pass on the D1–D5 branch):
 * an order opened BEFORE a free activation could still be paid. Tab A holds
 * the Moyasar form for lib-q2; in tab B he activates DRASHRAF99 from the code
 * box (POST /api/v1/coupons/redeem); back in tab A «ادفع» charged him.
 * coupon_redeem_open has no open-order guard and the box never closed his
 * open orders — only checkout's own free paths did (step 2t / 3f,
 * supersedeEarlierOrders). D2 refuses a NEW checkout only.
 *
 * Now a successful activation from the box (a plan / library pass, library
 * days, the bundle, the LAWYER30 month) closes this user's open, unpaid
 * orders for what D2 now refuses — a library pass not longer than the free
 * library grant (owner reply 2026-12-08 decision 1: a longer pass is an
 * upgrade and stays payable); the same plan id while its granted row runs —
 * the way checkout
 * does: the Moyasar intent is cancelled FIRST, and the order is closed only
 * when there was no intent or Moyasar confirmed the cancel (a fulfilled intent
 * keeps its order open for the callback / webhook / sweep). A payment that
 * still names a closed order is never granted (fulfillDecision →
 * already_done). Best effort: the activation's answer never changes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fakeDb, has, type FakeQuery } from "./fakeDb.test-helper.ts";
import { createCouponAttemptBudget } from "./couponAttempts.ts";
import { redeemCouponWith } from "./couponRedeemCore.ts";
import { fulfillDecision } from "./fulfillDecision.ts";

const USER = "00000000-0000-0000-0000-0000000017a1";
const RED = "00000000-0000-0000-0000-0000000017b1";
const GRANT = "00000000-0000-0000-0000-0000000017c1";
const NOW = new Date("2026-12-07T18:58:22Z");
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW.getTime() + days * DAY).toISOString();
const RANKS = { free: 0, ai: 1, pro: 2, max: 3, corp: 4, shield: 5, enterprise: 6 } as never;

// DRASHRAF99's shape: a free-plan code granting the half-year library pass
const LIB_CODE = {
  id: "c-lib", code: "DRASHRAF99", discount_type: "plan_upgrade", plan_granted: "lib-q2", points_granted: 0,
  active: true, valid_from: "2026-11-01T00:00:00Z", valid_until: "2026-12-31T20:59:59Z", metadata: { grant_billing: "once" },
  eligible_user_types: [],
};
const PLAN_CODE = { ...LIB_CODE, id: "c-plan", code: "PROFREE", plan_granted: "lawyer-pro", metadata: { grant_billing: "yearly" } };
const POINTS_CODE = { ...LIB_CODE, id: "c-pts", code: "PTS500", discount_type: "points_grant", plan_granted: null, points_granted: 500, metadata: {} };

type Order = { id: string; item_id: string; status: string; moyasar_intent_id: string | null; moyasar_payment_id: string | null };
const tabA: Order = { id: "ord-a", item_id: "lib-q2", status: "initiated", moyasar_intent_id: "pi_a", moyasar_payment_id: null };
const annual: Order = { id: "ord-b", item_id: "lib-annual", status: "created", moyasar_intent_id: null, moyasar_payment_id: null };
const lawsOffer: Order = { id: "ord-c", item_id: "laws-offer", status: "initiated", moyasar_intent_id: "pi_c", moyasar_payment_id: null };
const topup: Order = { id: "ord-d", item_id: "topup-100", status: "initiated", moyasar_intent_id: "pi_d", moyasar_payment_id: null };

function db(o: { coupon?: object; orders?: Order[]; ordersErr?: boolean; subs?: object[]; open?: object } = {}) {
  let granted = false;
  return fakeDb((q) => {
    if (q.table === "profiles") return { data: { user_type: "lawyer" } };
    if (q.table === "coupons") return { data: o.coupon ?? LIB_CODE };
    if (q.table === "lawyer_profiles") return { data: { practice_kind: "advocate" } };
    if (q.table === "firm_members") return { data: null };
    // D3's own-redemption read (by coupon) finds nothing before; D2's link read (by grant id) finds the new one
    if (q.table === "coupon_redemptions" && q.op === "select") {
      return { data: granted && q.filters.some(([, c]) => c === "library_grant_id") ? [{ library_grant_id: GRANT }] : [] };
    }
    if (q.table === "library_access_grants" && q.op === "select") {
      return { data: granted ? [{ id: GRANT, source: "admin", plan_ref: "lib-q2", starts_at: at(0), ends_at: at(180), revoked_at: null }] : [] };
    }
    if (q.table === "subscriptions" && q.op === "select") {
      if (q.filters.some(([, c]) => c === "metadata->>order_id")) return { data: granted ? [{ id: "sub-new", metadata: { order_id: RED } }] : [] };
      return { data: granted ? (o.subs ?? []) : [] };
    }
    if (q.op === "rpc" && q.table === "coupon_redeem_open") return { data: o.open ?? { status: "opened", id: RED, kind: "plan", receipt_number: "NZ-2026-000006" } };
    if (q.op === "rpc" && (q.table === "coupon_redeem_grant_library" || q.table === "grant_plan_subscription")) {
      granted = true;
      return { data: q.table === "grant_plan_subscription" ? { inserted: true, current_period_end: at(365) } : { status: "granted" } };
    }
    if (q.op === "rpc" && q.table === "coupon_redeem_finish") return { data: "granted" };
    if (q.table === "payment_orders" && q.op === "select") return o.ordersErr ? { error: { code: "57014", message: "x" } } : { data: o.orders ?? [] };
    if (q.table === "payment_orders" && q.op === "update") return { data: [{ id: "x" }] };
    return { data: null };
  });
}

function moyasar(cancelOk: (id: string) => boolean = () => true) {
  const cancelled: string[] = [];
  return {
    cancelled,
    client: {
      async cancelIntent(id: string) {
        cancelled.push(id);
        return cancelOk(id)
          ? { ok: true as const, data: { id, status: "canceled" } }
          : { ok: false as const, status: 400, error: "intent_not_cancelable" };
      },
    },
  };
}

const deps = (admin: ReturnType<typeof db>["client"], client: unknown) => ({
  admin,
  ranks: RANKS,
  giftValidDays: async () => 90,
  attempts: createCouponAttemptBudget(),
  failures: createCouponAttemptBudget({ max: 1_000 }),
  now: () => NOW,
  client: client as never,
});

const closes = (log: FakeQuery[]) => log.filter((q) => q.table === "payment_orders" && q.op === "update");
const closedIds = (log: FakeQuery[]) => closes(log).map((q) => q.filters.find(([op, c]) => op === "eq" && c === "id")?.[2]);

test("review I2: DRASHRAF99 from the box closes tab A's lib-q2 order — intent cancelled first, then the order", async () => {
  const { client: admin, log } = db({ orders: [tabA, annual, lawsOffer, topup] });
  const m = moyasar();
  const r = await redeemCouponWith(deps(admin, m.client), { userId: USER, code: "DRASHRAF99" });
  assert.equal(r.status, 200);
  assert.equal((r.body as { kind: string }).kind, "plan");
  // what D2 now refuses: a library pass not longer than the 180-day grant (not
  // lib-annual — decision 1 of 2026-12-08 sells it as an upgrade —, not the laws
  // offer, not a top-up)
  assert.deepEqual(m.cancelled, ["pi_a"]);
  assert.deepEqual(closedIds(log).sort(), ["ord-a"]);
  for (const q of closes(log)) {
    assert.deepEqual(q.payload, { status: "cancelled" });
    assert.ok(has(q, "eq", "user_id", USER), "his orders only");
    assert.ok(q.filters.some(([k, c, v]) => k === "in" && c === "status" && JSON.stringify(v) === JSON.stringify(["created", "initiated"])), "still open");
    assert.ok(has(q, "is", "moyasar_payment_id", null), "no payment reached it");
  }
  const read = log.find((q) => q.table === "payment_orders" && q.op === "select")!;
  assert.ok(has(read, "eq", "user_id", USER));
  assert.ok(has(read, "is", "moyasar_payment_id", null));
});

test("review I2: an intent Moyasar will not cancel (already paid with) keeps its order open for the callback / webhook / sweep", async () => {
  const { client: admin, log } = db({ orders: [tabA] });
  const m = moyasar(() => false);
  const r = await redeemCouponWith(deps(admin, m.client), { userId: USER, code: "DRASHRAF99" });
  assert.equal(r.status, 200, "the activation's answer never changes");
  assert.deepEqual(m.cancelled, ["pi_a"]);
  assert.equal(closes(log).length, 0);
});

test("review I2: the gateway off (no client) — an order with an intent stays open, one without is closed", async () => {
  const quarter: Order = { ...annual, id: "ord-q1", item_id: "lib-q1" };
  const { client: admin, log } = db({ orders: [tabA, quarter, annual] });
  const r = await redeemCouponWith(deps(admin, null), { userId: USER, code: "DRASHRAF99" });
  assert.equal(r.status, 200);
  // lib-q1 (shorter than the 180-day grant, no intent) is closed; lib-annual (longer) stays payable
  assert.deepEqual(closedIds(log), ["ord-q1"]);
});

test("review I2: a closed order can no longer be paid into a grant — fulfilment answers already_done", () => {
  const order = { id: "ord-a", status: "cancelled", total_halalas: 435850, currency: "SAR", moyasar_payment_id: null };
  const payment = { id: "pay-1", status: "paid", amount: 435850, currency: "SAR", metadata: { order_id: "ord-a" } };
  assert.equal(fulfillDecision(order, payment, "live"), "already_done");
});

test("review I2: a free-plan code closes the same plan's open orders only", async () => {
  const coupon = { ...PLAN_CODE };
  const proRow = { id: "sub-new", plan_id: "lawyer-pro", tier: "pro", status: "active", started_at: at(0), current_period_start: at(0), current_period_end: at(365), metadata: { order_id: RED, method: "coupon", coupon_redemption_id: RED } };
  const pro: Order = { ...tabA, id: "ord-pro", item_id: "lawyer-pro", moyasar_intent_id: "pi_pro" };
  const { client: admin, log } = db({ coupon, subs: [proRow], orders: [pro, tabA] });
  const m = moyasar();
  const r = await redeemCouponWith(deps(admin, m.client), { userId: USER, code: "PROFREE" });
  assert.equal(r.status, 200);
  assert.deepEqual(m.cancelled, ["pi_pro"]);
  assert.deepEqual(closedIds(log), ["ord-pro"]);
});

test("review I2: a points code (the item is still to be bought) and a failed order read close nothing; the answer stands", async () => {
  {
    const { client: admin, log } = db({ coupon: POINTS_CODE, open: { status: "granted", id: RED, kind: "points", points: 500, receipt_number: "NZ-2026-000100" }, orders: [tabA] });
    const m = moyasar();
    const r = await redeemCouponWith(deps(admin, m.client), { userId: USER, code: "PTS500" });
    assert.equal(r.status, 200);
    assert.equal(m.cancelled.length, 0);
    assert.equal(log.filter((q) => q.table === "payment_orders").length, 0);
  }
  {
    const { client: admin, log } = db({ orders: [tabA], ordersErr: true });
    const m = moyasar();
    const r = await redeemCouponWith(deps(admin, m.client), { userId: USER, code: "DRASHRAF99" });
    assert.equal(r.status, 200);
    assert.equal(closes(log).length, 0);
  }
});

test("review I2 wiring: the redeem route hands the Moyasar client to the box", () => {
  const route = readFileSync(join(import.meta.dirname, "..", "..", "app", "api", "v1", "coupons", "redeem", "route.ts"), "utf8");
  assert.match(route, /client = createMoyasarClient\(cfg\)/);
  assert.match(route, /redeemCouponWith\(\s*\{[\s\S]*?\bclient,/);
});
