/**
 * upgradeChains.test.ts — release 32 fix round (19 Dec 2026): a firm that moves
 * up more than once keeps, at each move, every unused day it has paid for —
 * and never one halala more. Each story goes through the real checkout and the
 * real grant (firmWorld.test-helper.ts), at the prices quote() gives that day.
 *
 * Run: node --test src/lib/payments/upgradeChains.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { at, DAY, firmWorld, USER, type Bought } from "./firmWorld.test-helper.ts";
import { RANKS } from "./fakeDb.test-helper.ts";
import { bookEntry } from "../pricing/priceBook.ts";
import {
  creditableNetHalalas,
  orderValueHalalas,
  readUpgrade,
  upgradeDecision,
  UPGRADE_CREDIT_TOO_BIG_AR,
  UPGRADE_FAILED_AR,
  UPGRADE_PENDING_AR,
  type HeldPlanRow,
  type SourceOrderRow,
} from "./upgradeProration.ts";

type Step = [itemId: string, day: number, over?: { billing?: "quarterly" | "semiannual" | "yearly" }];
const Q = { billing: "quarterly" } as const;

async function story(steps: Step[]) {
  const w = firmWorld();
  const bought: Bought[] = [];
  for (const [itemId, day, over] of steps) {
    const b = await w.buy(itemId, day, over);
    assert.equal(b.status, 200, `${itemId} on day ${day}: ${b.error}`);
    assert.deepEqual(b.grant, { ok: true, alreadyEntitled: false }, itemId);
    bought.push(b);
  }
  return { w, bought, total: bought.reduce((sum, b) => sum + b.net, 0) };
}

// ── H1: the credit an order carried is part of what it is worth ─────────────

test("basic → enterprise → its bundle: the second move still carries what the first one paid", async () => {
  const { bought, total } = await story([["firm-basic", 0], ["firm-enterprise", 1], ["firm-bundle-15", 2]]);
  // 8,415 × 364 / 365 = 8,391.94; enterprise 12,665 → 4,273.06 paid, worth 12,665
  assert.deepEqual([bought[1].credit, bought[1].net], [839194, 427306]);
  // 12,665 × 364 / 365 = 12,630.30 — not 4,273.06 × 364 / 365
  assert.deepEqual([bought[2].credit, bought[2].net], [1263030, 1023470]);
  const direct = await story([["firm-basic", 0], ["firm-bundle-15", 2]]);
  // two days used: the enterprise day costs more than the basic one, and nothing else differs
  assert.equal(direct.total, 2291111);
  assert.equal(total, 2292276);
});

test("basic → its bundle → the larger bundle: the office part keeps its carry, the first named seat stays with the firm", async () => {
  const { w, bought, total } = await story([["firm-basic", 0], ["firm-bundle-5", 1], ["firm-bundle-15", 2]]);
  // worth 12,495; its office part at the list share (9,900 of 12,495) → 9,900; × 364 / 365 = 9,872.87
  assert.deepEqual([bought[2].credit, bought[2].net], [987287, 1299213]);
  assert.equal(total, 2551019);
  // 2,599.08 more than going straight to it: the seat part of the first bundle (12,495 − 9,900 = 2,595) and a day.
  // For it the firm holds THREE named seats for the year: the first bundle's one, and the larger bundle's two
  assert.deepEqual(w.seats.map((s) => [s.seats, s.starts, s.ends]), [
    [1, at(1).toISOString(), "2027-12-22T08:00:00.000Z"],
    [2, at(2).toISOString(), "2027-12-23T08:00:00.000Z"],
  ]);
});

/**
 * The invariant, from an independent ledger: what is credited at a move is what
 * was really paid so far, less the days used (at the price each plan was sold
 * for), less the named seats the firm keeps. Never above it; below it only by
 * the halalas the rounding drops. A renewal (no credit) waits for its turn, so
 * its days are used only once its own period has begun.
 */
function assertLedger(name: string, steps: Step[], bought: Bought[]) {
  let paid = 0;
  let used = 0;
  let kept = 0;
  let open: Array<{ office: number; startMs: number; days: number }> = [];
  bought.forEach((b, i) => {
    const nowMs = at(steps[i][1]).getTime();
    if (b.credit > 0) {
      for (const o of open) used += (o.office * Math.min(o.days, Math.max(0, (nowMs - o.startMs) / DAY))) / o.days;
      open = [];
      const unused = paid - used - kept;
      assert.ok(b.credit <= unused + 1e-6, `${name} step ${i}: credited ${b.credit}, unused ${unused}`);
      assert.ok(unused - b.credit < 3 * i, `${name} step ${i}: lost ${unused - b.credit}`);
    }
    paid += b.net;
    const sold = b.net + b.credit;
    const entry = bookEntry(steps[i][0])!;
    const billing = steps[i][2]?.billing ?? "yearly";
    const plain = entry.grantsPlan ? bookEntry(entry.grantsPlan)! : entry;
    const office = sold * ((plain.prices[billing]?.sar ?? 0) / (entry.prices[billing]?.sar ?? 1));
    const startMs = Date.parse(b.row!.current_period_start!);
    open.push({ office, startMs, days: Math.round((Date.parse(b.row!.current_period_end!) - startMs) / DAY) });
    kept += sold - office;
  });
}

test("no chain credits more than was really paid for days not used, and none loses more than the rounding", async () => {
  const chains: Step[][] = [
    [["firm-basic", 0], ["firm-enterprise", 1], ["firm-bundle-15", 2]],
    [["firm-basic", 0], ["firm-bundle-5", 1], ["firm-bundle-15", 2]],
    [["firm-basic", 0], ["firm-bundle-5", 60], ["firm-enterprise", 120]],
    [["firm-basic", 0], ["firm-enterprise", 30], ["firm-bundle-15", 200]],
    // three moves in a row
    [["firm-basic", 0], ["firm-bundle-5", 1], ["firm-enterprise", 2], ["firm-bundle-15", 3]],
    [["firm-basic", 0], ["firm-bundle-5", 45], ["firm-enterprise", 100], ["firm-bundle-15", 250]],
    // moves between lengths: the credit is larger than what the next order itself was paid
    [["firm-basic", 0, { billing: "semiannual" }], ["firm-enterprise", 10], ["firm-bundle-15", 12]],
    [["firm-basic", 0], ["firm-enterprise", 200], ["firm-bundle-15", 380]],
    // renewed early once, twice, and after a move: every period still ahead, each once
    [["firm-basic", 0], ["firm-basic", 1], ["firm-bundle-15", 2]],
    [["firm-basic", 0], ["firm-basic", 300], ["firm-enterprise", 340], ["firm-bundle-15", 341]],
    [["firm-basic", 0, Q], ["firm-basic", 1, Q], ["firm-basic", 2, Q], ["firm-enterprise", 100]],
    [["firm-basic", 0, Q], ["firm-basic", 1, Q], ["firm-basic", 2, Q], ["firm-enterprise", 200]],
    [["firm-basic", 0], ["firm-bundle-5", 1], ["firm-bundle-5", 200], ["firm-bundle-15", 210]],
    [["firm-basic", 0], ["firm-enterprise", 1], ["firm-enterprise", 290], ["firm-bundle-15", 300]],
    // a quarter of the bundle the plain year covered (it waits, no credit), then up: the year and the quarter's office part
    [["firm-basic", 0], ["firm-bundle-5", 2, Q], ["firm-bundle-15", 10]],
  ];
  for (const steps of chains) {
    const { bought } = await story(steps);
    assertLedger(steps.map(([id, d]) => `${id}@${d}`).join(" → "), steps, bought);
  }
});

// ── M1: a plan renewed early, then a move to a higher tier ──────────────────

const fromOf = (b: Bought) => (b.order!.metadata!.proration as { key: string; from: Array<{ subscription_id: string; order_id: string; remaining_days: number; credit_halalas: number }> });

test("a plan renewed early, then a higher one: what is left of the running year AND the paid next one, each once", async () => {
  const { w, bought } = await story([["firm-basic", 0], ["firm-basic", 1], ["firm-bundle-15", 2]]);
  // 8,415 × 363 / 365 = 8,368.89 of the running year, and the whole next one: 16,783.89 off 22,865
  assert.deepEqual([bought[2].credit, bought[2].net], [836889 + 841500, 608111]);
  const frozen = fromOf(bought[2]);
  assert.deepEqual(frozen.from.map((p) => [p.order_id, p.remaining_days, p.credit_halalas]), [[w.orders[0].id, 363, 836889], [w.orders[1].id, 366, 841500]], "2028 is a leap year");
  assert.equal(frozen.key, w.subs[1].id, "the running row alone is the key: one upgrade at a time may credit it");
  assert.equal(bought[2].row!.current_period_start, at(2).toISOString(), "and it starts the day it is paid");
});

test("a period that was not paid live is skipped, the others are still credited, and the key still names the running row", async () => {
  for (const [i, left] of [[0, 841500], [1, 836889]] as const) {
    for (const spoil of [{ live: false }, { status: "refunded" }, { metadata: { already_entitled: true } }]) {
      const w = firmWorld();
      await w.buy("firm-basic", 0);
      await w.buy("firm-basic", 1);
      Object.assign(w.orders[i], spoil);
      const b = await w.checkout("firm-bundle-15", 2);
      assert.deepEqual([b.status, b.credit], [200, left], JSON.stringify(spoil));
      assert.deepEqual([fromOf(b).from.length, fromOf(b).key], [1, w.subs[1].id]);
    }
  }
  // the first period cannot be found: what is known is credited, nothing is guessed
  const w = firmWorld();
  await w.buy("firm-basic", 0);
  await w.buy("firm-basic", 1);
  w.subs[1].metadata = { order_id: w.orders[1].id };
  assert.equal((await w.checkout("firm-bundle-15", 2)).credit, 841500);
});

test("the periods behind a renewed plan cannot be read: no price is guessed, nothing is written", async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    const w = firmWorld();
    await w.buy("firm-basic", 0);
    await w.buy("firm-basic", 1);
    w.state.first = (q) => (q.table === "subscriptions" && q.filters.some(([op, c]) => op === "in" && c === "id") ? { error: { code: "57014" } } : undefined);
    const b = await w.checkout("firm-bundle-15", 2);
    assert.deepEqual([b.status, b.error], [503, UPGRADE_FAILED_AR]);
    assert.equal(w.orders.length, 2);
  } finally {
    console.error = quiet;
  }
});

test("two upgrades from one renewed plan: the second waits, whether the first was opened before or after the renewal", async () => {
  const after = firmWorld();
  await after.buy("firm-basic", 0);
  await after.buy("firm-basic", 1);
  assert.equal((await after.checkout("firm-bundle-15", 2)).status, 200);
  assert.deepEqual([(await after.checkout("firm-enterprise", 2, { billing: "yearly" })).status], [409]);
  const before = firmWorld();
  await before.buy("firm-basic", 0);
  const open = await before.checkout("firm-enterprise", 1);
  assert.equal(open.status, 200);
  await before.buy("firm-basic", 1);
  open.order!.created_at = new Date(at(2).getTime() - 60_000).toISOString();
  const second = await before.checkout("firm-bundle-15", 2);
  assert.deepEqual([second.status, second.error], [409, UPGRADE_PENDING_AR], "the first year's days are already on an open order");
  open.order!.created_at = at(1).toISOString();
  const later = await before.checkout("firm-bundle-15", 41);
  assert.equal(later.status, 200, "an abandoned one is closed and its days come back");
  assert.equal(open.order!.status, "cancelled");
});

test("the two paid years cover the whole price: refused before any order, and the sentence is true for a yearly plan too", async () => {
  const w = firmWorld();
  await w.buy("firm-basic", 0);
  await w.buy("firm-basic", 1);
  const b = await w.checkout("firm-enterprise", 2);
  assert.deepEqual([b.status, b.error], [409, UPGRADE_CREDIT_TOO_BIG_AR]);
  assert.match(UPGRADE_CREDIT_TOO_BIG_AR, /مدة أطول أو باقة أعلى، أو تواصل معنا/);
  assert.equal(w.orders.length, 2);
});

// ── the helper, and an order that cannot be read ────────────────────────────

const ROW: HeldPlanRow = {
  id: "sub-1", plan_id: "firm-enterprise", tier: "enterprise", status: "active",
  current_period_start: at(0).toISOString(), current_period_end: at(365).toISOString(), metadata: { order_id: "ord-1" },
};
const ORDER: SourceOrderRow = {
  id: "ord-1", user_id: USER, kind: "plan", item_id: "firm-enterprise", billing: "yearly", status: "paid", live: true, net_halalas: 427306, metadata: {},
};
const withProration = (proration: unknown): SourceOrderRow => ({ ...ORDER, metadata: { proration } });

test("an order's worth: what was paid plus the credit it carried, never above the price it was sold at", () => {
  assert.equal(orderValueHalalas(ORDER), 427306);
  assert.equal(orderValueHalalas({ ...ORDER, metadata: null }), 427306);
  assert.equal(orderValueHalalas(withProration(null)), 427306);
  assert.equal(orderValueHalalas(withProration({ credit_halalas: 839194, list_net_halalas: 1266500 })), 1266500);
  assert.equal(orderValueHalalas(withProration({ credit_halalas: 839194 })), 1266500, "an order frozen without the price");
  assert.equal(orderValueHalalas(withProration({ credit_halalas: 0, list_net_halalas: 1266500 })), 427306);
  assert.equal(orderValueHalalas(withProration({ credit_halalas: 999999999, list_net_halalas: 1266500 })), 1266500, "capped");
  // the bundle's office part is taken from the worth, not from the payment alone
  const bundle = { ...withProration({ credit_halalas: 839194, list_net_halalas: 1249500 }), item_id: "firm-bundle-5", net_halalas: 410306 };
  assert.equal(creditableNetHalalas(bundle), 990000);
  for (const bad of ["839194", -1, 1.5, null, undefined, Number.NaN, 2 ** 60]) {
    assert.equal(orderValueHalalas(withProration({ credit_halalas: bad, list_net_halalas: 1266500 })), null, String(bad));
  }
  for (const bad of ["1266500", 0, -1, 1.5, null]) {
    assert.equal(orderValueHalalas(withProration({ credit_halalas: 839194, list_net_halalas: bad })), null, String(bad));
  }
  for (const bad of ["odd", 7, true, []]) assert.equal(orderValueHalalas(withProration(bad)), null, String(bad));
});

test("a carried credit that cannot be read stops the sale (503): it is never counted as nothing", async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    for (const proration of [{ credit_halalas: "839194", list_net_halalas: 1266500 }, { list_net_halalas: 1266500 }, "odd"]) {
      const w = firmWorld();
      w.subs.push({ ...ROW });
      w.orders.push({ ...withProration(proration), billing: "yearly", total_halalas: 491402, created_at: at(0).toISOString() });
      assert.equal(await readUpgrade(w.client(2), { userId: USER, tier: "enterprise", itemId: "firm-bundle-15", now: at(2), ranks: RANKS }), null);
      const b = await w.checkout("firm-bundle-15", 2);
      assert.deepEqual([b.status, b.error], [503, UPGRADE_FAILED_AR]);
      assert.equal(w.orders.length, 1, "no order was written");
      assert.throws(() => upgradeDecision({
        userId: USER, tier: "enterprise", itemId: "firm-bundle-15", now: at(2), ranks: RANKS, rows: [ROW], orders: new Map([["ord-1", withProration(proration)]]),
      }), /ord-1/);
    }
  } finally {
    console.error = quiet;
  }
});
