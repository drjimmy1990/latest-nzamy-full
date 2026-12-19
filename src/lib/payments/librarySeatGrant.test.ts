/**
 * librarySeatGrant.test.ts — release 30 track B: what a paid firm bundle and
 * a paid extra-seat order make (grantPurchase). The bundle grants its office
 * plan first (firm-basic / firm-enterprise) and then its named seats for the
 * plan's own period; extra seats run 12 months from the fulfilment. Each seat
 * carries the matching library pass's assistant points, credited to its holder
 * when one is named (library_seat_assign, 20270119_60).
 *
 * Run: node --test src/lib/payments/librarySeatGrant.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { grantPurchase, type GrantLibraryFn } from "./grantPurchase.ts";
import { fakeDb, has, RANKS, type FakeQuery } from "./fakeDb.test-helper.ts";

const NOW = new Date("2027-01-05T08:00:00.000Z");
const USER = "00000000-0000-0000-0000-00000000b0b1";
const ORDER = "00000000-0000-0000-0000-00000000b0c1";
const noLibrary: GrantLibraryFn = async () => ({ ok: false, error: "a seat order grants no personal library pass" });

function db(opts: { fulfil?: string; fulfilErr?: string; subRead?: "none" | "error"; points?: Record<string, number> } = {}) {
  let granted = false;
  return fakeDb((q) => {
    if (q.table === "subscriptions" && q.op === "select" && has(q, "eq", "metadata->>order_id")) {
      if (granted && opts.subRead === "error") return { error: { code: "57014" } };
      if (!granted || opts.subRead === "none") return { data: [] };
      return { data: [{ id: "sub-1", current_period_start: "2027-01-05T08:00:00.000Z", current_period_end: "2027-04-05T08:00:00.000Z" }] };
    }
    if (q.table === "subscriptions" && q.op === "select") return { data: [] };
    if (q.table === "grant_plan_subscription") {
      granted = true;
      return { data: { inserted: true, current_period_end: (q.payload as { p_period_end: string }).p_period_end } };
    }
    if (q.table === "platform_settings") return { data: opts.points ? { value: opts.points } : null };
    if (q.table === "library_seat_fulfil") return opts.fulfilErr ? { error: { code: opts.fulfilErr } } : { data: opts.fulfil ?? "created" };
    return { data: null };
  });
}

const seatsOrder = (count: number) => ({
  id: ORDER, user_id: USER, kind: "seats", item_id: "library-seats", billing: "yearly",
  metadata: { library_seats: { entity_kind: "business", entity_id: "e1", count, first_position: 1, last_position: count } },
});
const bundleOrder = (item: string, billing: string) => ({ id: ORDER, user_id: USER, kind: "plan", item_id: item, billing, metadata: {} });
const fulfils = (log: FakeQuery[]) => log.filter((q) => q.table === "library_seat_fulfil");

test("extra seats: one call, the frozen count, 12 months from now, the yearly pass's points per seat", async () => {
  const { client, log } = db();
  const r = await grantPurchase({ admin: client, grantLibrary: noLibrary, ranks: RANKS }, seatsOrder(3), { now: NOW });
  assert.deepEqual(r, { ok: true, alreadyEntitled: false });
  assert.equal(fulfils(log).length, 1);
  assert.deepEqual(fulfils(log)[0].payload, {
    p_order: ORDER, p_seats: 3, p_plan_ref: "lib-annual",
    p_starts: NOW.toISOString(), p_ends: "2028-01-05T08:00:00.000Z", p_points_per_seat: 300,
  });
  // no personal library pass, no plan, no points lot of the buyer
  assert.equal(log.some((q) => q.table === "grant_plan_subscription" || q.table === "credit_wallet_points" || q.table === "credit_points"), false);
});

test("extra seats: a retry is done ('already'); an admin's points setting is read; failures stay pending", async () => {
  assert.deepEqual(await grantPurchase({ admin: db({ fulfil: "already" }).client, grantLibrary: noLibrary, ranks: RANKS }, seatsOrder(1), { now: NOW }), { ok: true, alreadyEntitled: false });
  const custom = db({ points: { "lib-q1": 40, "lib-q2": 100, "lib-annual": 250 } });
  await grantPurchase({ admin: custom.client, grantLibrary: noLibrary, ranks: RANKS }, seatsOrder(1), { now: NOW });
  assert.equal((fulfils(custom.log)[0].payload as { p_points_per_seat: number }).p_points_per_seat, 250);
  for (const answer of ["no_entity", "invalid", "not_paid"]) {
    const r = await grantPurchase({ admin: db({ fulfil: answer }).client, grantLibrary: noLibrary, ranks: RANKS }, seatsOrder(1), { now: NOW });
    assert.equal(r.ok, false, answer);
  }
  const missing = await grantPurchase({ admin: db({ fulfilErr: "PGRST202" }).client, grantLibrary: noLibrary, ranks: RANKS }, seatsOrder(1), { now: NOW });
  assert.equal(missing.ok, false);
  assert.equal(!missing.ok && missing.missing, true);
  // a count that is not frozen in the order is never guessed
  const bad = await grantPurchase({ admin: db().client, grantLibrary: noLibrary, ranks: RANKS }, { ...seatsOrder(1), metadata: {} }, { now: NOW });
  assert.equal(bad.ok, false);
});

test("firm bundle: the office plan is firm-basic, then ONE named seat for the plan's own quarter (50 points)", async () => {
  const { client, log } = db();
  const r = await grantPurchase({ admin: client, grantLibrary: noLibrary, ranks: RANKS }, bundleOrder("firm-bundle-5", "quarterly"), { now: NOW });
  assert.deepEqual(r, { ok: true, alreadyEntitled: false });
  const plan = log.find((q) => q.table === "grant_plan_subscription")?.payload as Record<string, unknown>;
  assert.equal(plan.p_plan_id, "firm-basic");
  assert.equal(plan.p_tier, "corp");
  assert.deepEqual(fulfils(log)[0].payload, {
    p_order: ORDER, p_seats: 1, p_plan_ref: "lib-q1",
    p_starts: "2027-01-05T08:00:00.000Z", p_ends: "2027-04-05T08:00:00.000Z", p_points_per_seat: 50,
  });
  // the seat is the bundle's library: no personal library pass for the firm account
  assert.equal(log.some((q) => q.table === "library_grant_access"), false);
});

test("firm bundle 15: firm-enterprise and TWO named seats; half-yearly → lib-q2 points, yearly → lib-annual", async () => {
  for (const [billing, ref, pts] of [["semiannual", "lib-q2", 120], ["yearly", "lib-annual", 300]] as const) {
    const { client, log } = db();
    const r = await grantPurchase({ admin: client, grantLibrary: noLibrary, ranks: RANKS }, bundleOrder("firm-bundle-15", billing), { now: NOW });
    assert.deepEqual(r, { ok: true, alreadyEntitled: false });
    assert.equal((log.find((q) => q.table === "grant_plan_subscription")?.payload as Record<string, unknown>).p_plan_id, "firm-enterprise");
    const p = fulfils(log)[0].payload as Record<string, unknown>;
    assert.equal(p.p_seats, 2);
    assert.equal(p.p_plan_ref, ref);
    assert.equal(p.p_points_per_seat, pts);
  }
});

test("firm bundle: no seats before the plan row is readable; a failed seat step leaves the order pending (the plan is kept)", async () => {
  for (const subRead of ["none", "error"] as const) {
    const { client, log } = db({ subRead });
    const r = await grantPurchase({ admin: client, grantLibrary: noLibrary, ranks: RANKS }, bundleOrder("firm-bundle-5", "yearly"), { now: NOW });
    assert.equal(r.ok, false, subRead);
    assert.equal(fulfils(log).length, 0, subRead);
  }
  const r = await grantPurchase({ admin: db({ fulfil: "no_entity" }).client, grantLibrary: noLibrary, ranks: RANKS }, bundleOrder("firm-bundle-5", "yearly"), { now: NOW });
  assert.equal(r.ok, false);
});

test("an ordinary firm plan makes no seat", async () => {
  const { client, log } = db();
  const r = await grantPurchase({ admin: client, grantLibrary: noLibrary, ranks: RANKS }, bundleOrder("firm-basic", "yearly"), { now: NOW });
  assert.deepEqual(r, { ok: true, alreadyEntitled: false });
  assert.equal(fulfils(log).length, 0);
});

/** A stateful fake: the grant's own period is what the order's row then reads; fulfil answers in turn. */
function statefulDb(active: Array<{ id: string; tier: string; current_period_end: string }>, fulfilAnswers: string[]) {
  let row: { current_period_start: string; current_period_end: string } | null = null;
  let turn = 0;
  return fakeDb((q) => {
    if (q.table === "subscriptions" && q.op === "select" && has(q, "eq", "metadata->>order_id")) {
      return { data: row ? [{ id: "sub-1", ...row }] : [] };
    }
    if (q.table === "subscriptions" && q.op === "select") return { data: active.map((a) => ({ ...a, status: "active" })) };
    if (q.table === "grant_plan_subscription") {
      const p = q.payload as { p_period_start: string; p_period_end: string };
      row = { current_period_start: p.p_period_start, current_period_end: p.p_period_end };
      return { data: { inserted: true, current_period_end: p.p_period_end } };
    }
    if (q.table === "library_seat_fulfil") return { data: fulfilAnswers[Math.min(turn++, fulfilAnswers.length - 1)] };
    return { data: null };
  });
}

test("retry: a seat step that failed after the plan was granted makes the seats on the sweep's next try (never a refund review)", async () => {
  const { client, log } = statefulDb([], ["no_entity", "created"]);
  const deps = { admin: client, grantLibrary: noLibrary, ranks: RANKS };
  const first = await grantPurchase(deps, bundleOrder("firm-bundle-5", "yearly"), { now: NOW });
  assert.equal(first.ok, false);
  const second = await grantPurchase(deps, bundleOrder("firm-bundle-5", "yearly"), { now: new Date(NOW.getTime() + 600_000) });
  assert.deepEqual(second, { ok: true, alreadyEntitled: false });
  assert.equal(log.filter((q) => q.table === "grant_plan_subscription").length, 1, "the plan is granted once");
  const calls = fulfils(log);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].payload, calls[0].payload, "the same seats for the same period");
});

test("a firm already on firm-basic that its checkout credited nothing for (credited: firmBundleUpgrade.test.ts): the bundle follows its plan (stacked after it) and the seat takes the bundle's own period", async () => {
  const runningEnd = "2027-03-05T08:00:00.000Z";
  const { client, log } = statefulDb([{ id: "old", tier: "corp", current_period_end: runningEnd }], ["created"]);
  const r = await grantPurchase({ admin: client, grantLibrary: noLibrary, ranks: RANKS }, bundleOrder("firm-bundle-5", "quarterly"), { now: NOW });
  assert.deepEqual(r, { ok: true, alreadyEntitled: false });
  const p = fulfils(log)[0].payload as { p_starts: string; p_ends: string };
  assert.equal(p.p_starts, runningEnd, "the seat starts when the bundle's quarter starts");
  assert.equal(p.p_ends, "2027-06-05T08:00:00.000Z");
});

test("a firm on firm-enterprise buying the 5-seat bundle: nothing granted, no seat, the order goes to refund review", async () => {
  const { client, log } = statefulDb([{ id: "big", tier: "enterprise", current_period_end: "2027-12-01T00:00:00.000Z" }], ["created"]);
  const r = await grantPurchase({ admin: client, grantLibrary: noLibrary, ranks: RANKS }, bundleOrder("firm-bundle-5", "yearly"), { now: NOW });
  assert.deepEqual(r, { ok: true, alreadyEntitled: true });
  assert.equal(fulfils(log).length, 0);
});
