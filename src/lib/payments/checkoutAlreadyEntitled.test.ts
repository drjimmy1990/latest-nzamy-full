/**
 * checkoutAlreadyEntitled.test.ts — D2 (owner emergency package 2026-12-07):
 * POST /api/v1/payments/checkout must not sell what a FREE activation already
 * gave the account. Live case: DRASHRAF99 granted lib-q2 at 0 SAR (receipt
 * NZ-2026-000006, library grant linked from coupon_redemptions.library_grant_id),
 * and 3.2 s later the same item got a real Moyasar order (7b98d78b, initiated).
 *
 * Refused (409 {code: already_entitled, already_entitled: true}, nothing
 * written, no intent): a library pass while a coupon-granted library grant
 * (free_plan / 100 % code / library_days / bundle — linked from a granted
 * coupon_redemptions row) or the LAWYER30 free month (source campaign_trial)
 * runs more than RENEWAL_WINDOW_DAYS; a plan while a coupon-granted row of
 * the same rank (metadata.method 'coupon') runs more than that.
 *
 * Kept: a renewal inside the last 7 days (the library card's renew window,
 * grantNeedsRenewal), a PAID early renewal (stacking is deliberate —
 * libraryAccessServer.ts, controller ruling 2026-10-18), an upgrade to a
 * higher plan, top-ups.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { fakeDb, has, RANKS, type FakeHandler, type FakeQuery } from "./fakeDb.test-helper.ts";
import { startCheckoutWith, CHECKOUT_FAILED_AR, type CheckoutDeps, type CheckoutInput } from "./checkoutCore.ts";
import {
  ALREADY_ENTITLED_CODE,
  RENEWAL_WINDOW_DAYS,
  couponPlanHeld,
  freeLibraryHeld,
} from "./alreadyEntitled.ts";

const NOW = new Date("2026-12-07T10:00:00.000Z");
const DAY = 86_400_000;
const USER = "00000000-0000-0000-0000-00000000u001";
const NEW_ORDER = "00000000-0000-0000-0000-0000000b0001";
const GRANT = "00000000-0000-0000-0000-0000000a0001";
const REDEMPTION = "00000000-0000-0000-0000-0000000d0001";

const at = (days: number) => new Date(NOW.getTime() + days * DAY).toISOString();

function moyasar() {
  const intents: unknown[] = [];
  const client = {
    async listPaymentsByOrder() {
      return { ok: true as const, data: [] };
    },
    async createIntent(i: unknown) {
      intents.push(i);
      return { ok: true as const, data: { id: "pi_new", clientSecret: "cs", expiresAt: null } };
    },
    async cancelIntent(id: string) {
      return { ok: true as const, data: { id, status: "canceled" } };
    },
  } as unknown as CheckoutDeps["client"];
  return { client, intents };
}

type Grant = { id: string; plan_ref: string; source: string; starts_at: string; ends_at: string; revoked_at?: string | null };

function db(
  opts: {
    userType?: string;
    grants?: Grant[] | { code: string };
    redemptions?: Array<{ library_grant_id: string }> | { code: string };
    subs?: unknown[];
  } = {},
  over?: FakeHandler,
) {
  return fakeDb((q) => {
    const r = over?.(q);
    if (r) return r;
    if (q.table === "profiles") return { data: { user_type: opts.userType ?? "lawyer" } };
    if (q.table === "library_access_grants") {
      return Array.isArray(opts.grants) || opts.grants === undefined ? { data: opts.grants ?? [] } : { error: opts.grants };
    }
    if (q.table === "coupon_redemptions") {
      return Array.isArray(opts.redemptions) || opts.redemptions === undefined ? { data: opts.redemptions ?? [] } : { error: opts.redemptions };
    }
    if (q.table === "subscriptions") return { data: opts.subs ?? [] };
    if (q.table === "payment_orders" && q.op === "select") return { data: [] };
    if (q.table === "payment_orders" && q.op === "insert") return { data: { id: NEW_ORDER } };
    if (q.table === "payment_orders" && q.op === "update") return { data: [{ id: NEW_ORDER }] };
    return { data: null };
  });
}

const input = (over: Partial<CheckoutInput> = {}): CheckoutInput => ({
  vatPercent: 15,
  user: { id: USER, email: "buyer@example.test" },
  itemId: "lib-q2",
  billing: "once",
  origin: "https://nezamy.sa",
  publishableKey: "pk_test_x",
  ...over,
});

const inserts = (log: FakeQuery[]) => log.filter((q) => q.table === "payment_orders" && q.op === "insert");

/** The live DRASHRAF99 grant: lib-q2, source admin (coupon_redeem_grant_library), 180 days from now. */
const couponGrant = (over: Partial<Grant> = {}): Grant => ({
  id: GRANT,
  plan_ref: "lib-q2",
  source: "admin",
  starts_at: at(0),
  ends_at: at(180),
  revoked_at: null,
  ...over,
});

function assertRefused(r: Awaited<ReturnType<typeof startCheckoutWith>>, log: FakeQuery[], intents: unknown[], label: string) {
  assert.equal(r.status, 409, label);
  const body = r.body as { error: string; code?: string; already_entitled?: boolean };
  assert.equal(body.code, ALREADY_ENTITLED_CODE, label);
  assert.equal(body.already_entitled, true, label);
  assert.match(body.error, /مفعّل/, `${label}: a clear Arabic message`);
  assert.equal(inserts(log).length, 0, `${label}: no order`);
  assert.equal(intents.length, 0, `${label}: no intent`);
}

test("D2 live case: lib-q2 while the DRASHRAF99 grant (coupon-linked) runs 180 days → 409 already_entitled, no order, no intent", async () => {
  const { client: admin, log } = db({ grants: [couponGrant()], redemptions: [{ library_grant_id: GRANT }] });
  const m = moyasar();
  const r = await startCheckoutWith({ admin, client: m.client, now: () => NOW }, input());
  assertRefused(r, log, m.intents, "lib-q2");
  // the redemption read is this user's granted rows only
  const red = log.find((q) => q.table === "coupon_redemptions");
  assert.ok(red && has(red, "eq", "user_id", USER) && has(red, "eq", "status", "granted"));
});

test("D2: any library pass is refused while a free library grant runs (library_days code → lib-admin; another length)", async () => {
  for (const itemId of ["lib-m1", "lib-q1", "lib-q2", "lib-annual"]) {
    const { client: admin, log } = db({ grants: [couponGrant({ plan_ref: "lib-admin", ends_at: at(60) })], redemptions: [{ library_grant_id: GRANT }] });
    const m = moyasar();
    const r = await startCheckoutWith({ admin, client: m.client, now: () => NOW }, input({ itemId }));
    assertRefused(r, log, m.intents, itemId);
  }
});

test("D2: the LAWYER30 free month (source campaign_trial) counts as a free activation", async () => {
  const { client: admin, log } = db({ grants: [couponGrant({ plan_ref: "lib-m1", source: "campaign_trial", ends_at: at(25) })] });
  const m = moyasar();
  const r = await startCheckoutWith({ admin, client: m.client, now: () => NOW }, input({ itemId: "lib-m1" }));
  assertRefused(r, log, m.intents, "trial");
});

test("D2 kept: inside the last 7 days the free grant may be renewed (stacked after it) — as the library card's renew button", async () => {
  for (const daysLeft of [RENEWAL_WINDOW_DAYS, 3, 0.5]) {
    const { client: admin, log } = db({ grants: [couponGrant({ ends_at: at(daysLeft) })], redemptions: [{ library_grant_id: GRANT }] });
    const m = moyasar();
    const r = await startCheckoutWith({ admin, client: m.client, now: () => NOW }, input());
    assert.equal(r.status, 200, `${daysLeft} days left`);
    assert.equal(inserts(log).length, 1);
  }
  // the LAWYER30 month on its day-23 follow-up (7 days left): the paid month may be bought
  const { client: admin } = db({ grants: [couponGrant({ plan_ref: "lib-m1", source: "campaign_trial", ends_at: at(7) })] });
  const r = await startCheckoutWith({ admin, client: moyasar().client, now: () => NOW }, input({ itemId: "lib-m1" }));
  assert.equal(r.status, 200);
});

test("D2 kept: a PAID library grant may still be renewed early (stacking is deliberate); revoked or ended free grants do not count", async () => {
  const cases: Array<[string, Grant[], Array<{ library_grant_id: string }>]> = [
    ["paid purchase, 170 days left", [couponGrant({ source: "purchase", ends_at: at(170) })], []],
    ["an admin grant that no coupon redemption links", [couponGrant({ source: "admin", ends_at: at(170) })], []],
    ["revoked free grant", [couponGrant({ revoked_at: at(-1) })], [{ library_grant_id: GRANT }]],
    ["ended free grant", [couponGrant({ starts_at: at(-200), ends_at: at(-20) })], [{ library_grant_id: GRANT }]],
  ];
  for (const [label, grants, redemptions] of cases) {
    const { client: admin, log } = db({ grants, redemptions });
    const r = await startCheckoutWith({ admin, client: moyasar().client, now: () => NOW }, input());
    assert.equal(r.status, 200, label);
    assert.equal(inserts(log).length, 1, label);
  }
});

test("D2: a failed grant read is 503 (never a guess), nothing written; a missing table reads as no grant", async () => {
  {
    const { client: admin, log } = db({ grants: { code: "57014" } });
    const m = moyasar();
    const r = await startCheckoutWith({ admin, client: m.client, now: () => NOW }, input());
    assert.deepEqual(r, { status: 503, body: { error: CHECKOUT_FAILED_AR } });
    assert.equal(inserts(log).length, 0);
    assert.equal(m.intents.length, 0);
  }
  {
    const { client: admin, log } = db({ grants: [couponGrant()], redemptions: { code: "57014" } });
    const r = await startCheckoutWith({ admin, client: moyasar().client, now: () => NOW }, input());
    assert.deepEqual(r, { status: 503, body: { error: CHECKOUT_FAILED_AR } });
    assert.equal(inserts(log).length, 0);
  }
  {
    const { client: admin } = db({ grants: { code: "42P01" } });
    const r = await startCheckoutWith({ admin, client: moyasar().client, now: () => NOW }, input());
    assert.equal(r.status, 200);
  }
});

// review m3: a real top-up, and a plan that reaches step 3a (ranks given), while a free library grant runs
test("D2: a top-up is sold while a free library grant runs — the grants are never read", async () => {
  const { client: admin, log } = db({ userType: "individual", grants: [couponGrant()], redemptions: [{ library_grant_id: GRANT }] });
  const m = moyasar();
  const r = await startCheckoutWith({ admin, client: m.client, now: () => NOW, ranks: RANKS }, input({ itemId: "topup-100", billing: "once" }));
  assert.equal(r.status, 200);
  assert.equal(inserts(log).length, 1);
  assert.equal((inserts(log)[0].payload as { item_id: string }).item_id, "topup-100");
  assert.equal(m.intents.length, 1);
  assert.equal(log.filter((q) => q.table === "library_access_grants").length, 0);
});

test("D2: a plan passes 3a (its held plans read) while a free library grant runs — the grants are never read", async () => {
  const { client: admin, log } = db({ grants: [couponGrant()], redemptions: [{ library_grant_id: GRANT }] });
  const r = await startCheckoutWith({ admin, client: moyasar().client, now: () => NOW, ranks: RANKS }, input({ itemId: "lawyer-pro", billing: "yearly" }));
  assert.equal(r.status, 200);
  assert.equal(inserts(log).length, 1);
  assert.ok(log.some((q) => q.table === "subscriptions" && q.op === "select"), "step 3a ran");
  assert.equal(log.filter((q) => q.table === "library_access_grants").length, 0);
});

// ── plans ────────────────────────────────────────────────────────────────────

const couponRow = (over: Record<string, unknown> = {}) => ({
  id: "sub-coupon",
  plan_id: "lawyer-pro",
  tier: "pro",
  status: "active",
  started_at: at(0),
  current_period_start: at(0),
  current_period_end: at(365),
  metadata: { order_id: REDEMPTION, method: "coupon", coupon_redemption_id: REDEMPTION },
  ...over,
});

test("D2: the plan a free-plan code just granted (same plan, coupon row) → 409 already_entitled, no order, no intent", async () => {
  for (const billing of ["quarterly", "yearly"] as const) {
    const { client: admin, log } = db({ subs: [couponRow()] });
    const m = moyasar();
    const r = await startCheckoutWith({ admin, client: m.client, now: () => NOW, ranks: RANKS }, input({ itemId: "lawyer-pro", billing }));
    assertRefused(r, log, m.intents, `lawyer-pro ${billing}`);
  }
});

test("D2 kept: the coupon plan inside its last 7 days is a renewal; a paid same-rank row renews as before; a higher plan is an upgrade", async () => {
  {
    const { client: admin } = db({ subs: [couponRow({ current_period_end: at(5) })] });
    const r = await startCheckoutWith({ admin, client: moyasar().client, now: () => NOW, ranks: RANKS }, input({ itemId: "lawyer-pro", billing: "yearly" }));
    assert.equal(r.status, 200, "renewal window");
  }
  {
    const paid = couponRow({ metadata: { order_id: "ord-paid" } });
    const { client: admin } = db({ subs: [paid] });
    const r = await startCheckoutWith({ admin, client: moyasar().client, now: () => NOW, ranks: RANKS }, input({ itemId: "lawyer-pro", billing: "yearly" }));
    assert.equal(r.status, 200, "paid renewal");
  }
  {
    const lower = couponRow({ plan_id: "ind-ai", tier: "ai" });
    const { client: admin } = db({ subs: [lower] });
    const r = await startCheckoutWith({ admin, client: moyasar().client, now: () => NOW, ranks: RANKS }, input({ itemId: "lawyer-pro", billing: "yearly" }));
    assert.equal(r.status, 200, "upgrade from a coupon plan (no credit: nothing was paid)");
  }
});

// ── the pure rules ───────────────────────────────────────────────────────────

test("freeLibraryHeld: the latest end among live free grants past the window; null otherwise", () => {
  const linked = new Set([GRANT]);
  assert.equal(freeLibraryHeld([couponGrant()], linked, NOW)?.endsAt, at(180));
  assert.equal(freeLibraryHeld([couponGrant({ ends_at: at(7) })], linked, NOW), null, "exactly 7 days left: renewable");
  assert.equal(freeLibraryHeld([couponGrant({ ends_at: at(7.01) })], linked, NOW)?.endsAt, at(7.01));
  assert.equal(freeLibraryHeld([couponGrant()], new Set(), NOW), null, "not linked, not a trial");
  assert.equal(freeLibraryHeld([couponGrant({ source: "campaign_trial" })], new Set(), NOW)?.endsAt, at(180));
  assert.equal(freeLibraryHeld([couponGrant({ ends_at: "garbage" })], linked, NOW), null);
  // review I1: a free grant stacked after a paid one (library_grant_access starts it at the
  // latest end) is not running yet — it never blocks the paid renewal before it
  assert.equal(freeLibraryHeld([couponGrant({ starts_at: at(20), ends_at: at(200) })], linked, NOW), null);
  assert.equal(freeLibraryHeld([couponGrant({ starts_at: "garbage", ends_at: at(200) })], linked, NOW), null);
  // «until» is the end of the grant running now, not of a later stacked one
  const later = { ...couponGrant({ starts_at: at(30), ends_at: at(60) }), id: "g-later" };
  assert.equal(freeLibraryHeld([couponGrant({ ends_at: at(30) }), later], new Set([GRANT, "g-later"]), NOW)?.endsAt, at(30));
});

test("review I1: a 30-day gift stacked after a paid annual pass does not block renewing it for months", async () => {
  // paid lib-annual until ~2027-11, then a library_days / bundle code: its grant runs after the paid end
  const paid: Grant = { ...couponGrant({ source: "purchase", starts_at: at(-30), ends_at: at(335) }), id: "g-paid" };
  const gift = couponGrant({ plan_ref: "lib-admin", starts_at: at(335), ends_at: at(365) });
  for (const itemId of ["lib-annual", "lib-q2"]) {
    const { client: admin, log } = db({ grants: [paid, gift], redemptions: [{ library_grant_id: GRANT }] });
    const m = moyasar();
    const r = await startCheckoutWith({ admin, client: m.client, now: () => NOW }, input({ itemId }));
    assert.equal(r.status, 200, itemId);
    assert.equal(inserts(log).length, 1, itemId);
  }
  // the same gift once it runs (the paid pass over): refused, «until» its end
  const { client: admin, log } = db({ grants: [couponGrant({ plan_ref: "lib-admin", starts_at: at(-1), ends_at: at(29) })], redemptions: [{ library_grant_id: GRANT }] });
  const m = moyasar();
  const r = await startCheckoutWith({ admin, client: m.client, now: () => NOW }, input({ itemId: "lib-annual" }));
  assertRefused(r, log, m.intents, "running gift");
});

test("couponPlanHeld: a running coupon row of the same plan past the window", () => {
  const pro = { id: "lawyer-pro", tier: "pro" };
  assert.equal(couponPlanHeld([couponRow()], pro, RANKS, NOW)?.endsAt, at(365));
  assert.equal(couponPlanHeld([couponRow({ metadata: { coupon_redemption_id: REDEMPTION } })], pro, RANKS, NOW)?.endsAt, at(365));
  assert.equal(couponPlanHeld([couponRow({ current_period_end: at(7) })], pro, RANKS, NOW), null);
  assert.equal(couponPlanHeld([couponRow({ plan_id: "ind-ai", tier: "ai" })], pro, RANKS, NOW), null, "a lower rank is an upgrade");
  assert.equal(couponPlanHeld([couponRow({ metadata: { order_id: "ord" } })], pro, RANKS, NOW), null, "paid");
  assert.equal(couponPlanHeld([couponRow({ status: "cancelled" })], pro, RANKS, NOW), null);
  // the bundle adds the library: a coupon lawyer-pro does not cover it
  assert.equal(couponPlanHeld([couponRow()], { id: "lawyer-bundle", tier: "pro" }, RANKS, NOW), null);
  // review I1 (the plan side): a coupon row stacked after a paid one (planWindow starts it at the
  // latest same-rank end) is not running yet
  assert.equal(couponPlanHeld([couponRow({ started_at: at(200), current_period_start: at(200), current_period_end: at(290) })], pro, RANKS, NOW), null);
});

test("review I1 (plans): a free-plan code stacked after a paid plan does not block renewing the paid plan", async () => {
  const paid = couponRow({ id: "sub-paid", started_at: at(-100), current_period_start: at(-100), current_period_end: at(200), metadata: { order_id: "ord-paid" } });
  const gift = couponRow({ started_at: at(200), current_period_start: at(200), current_period_end: at(290) });
  const { client: admin, log } = db({ subs: [paid, gift] });
  const r = await startCheckoutWith({ admin, client: moyasar().client, now: () => NOW, ranks: RANKS }, input({ itemId: "lawyer-pro", billing: "yearly" }));
  assert.equal(r.status, 200);
  assert.equal(inserts(log).length, 1);
});
