/**
 * couponAlreadyRedeemed.test.ts — D3 (owner emergency package 2026-12-07): a
 * signed-in user who enters a code he already used is told so, with a link to
 * the receipt — in the account code box (redeemCouponWith), the checkout's
 * code preview (validateCouponWith) and checkout itself (startCheckoutWith
 * step 3b). Someone who never used the code gets exactly the old answers
 * (the code's existence never leaks).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { fakeDb, type FakeHandler, type FakeQuery } from "./fakeDb.test-helper.ts";
import { createCouponAttemptBudget } from "./couponAttempts.ts";
import { COUPON_INVALID_AR, GRANT_CODE_AT_CHECKOUT_CODE } from "./couponRules.ts";
import { redeemCouponWith } from "./couponRedeemCore.ts";
import { validateCouponWith } from "./couponServer.ts";
import { startCheckoutWith, type CheckoutDeps } from "./checkoutCore.ts";
import {
  ALREADY_REDEEMED_CODE,
  BILLING_HREF,
  REDEEMED_ACTIVE_AR,
  REDEEMED_BEFORE_AR,
  USED_IN_ORDER_AR,
  alreadyRedeemedBody,
} from "./ownRedemption.ts";

const USER = "00000000-0000-0000-0000-0000000016b1";
const RED = "00000000-0000-0000-0000-0000000016c1";
const GRANT = "00000000-0000-0000-0000-0000000016d1";
const NOW = new Date("2026-12-07T10:00:00Z");
const RANKS = { free: 0, ai: 1, pro: 2, max: 3, corp: 4, shield: 5, enterprise: 6 } as never;
const RECEIPT_HREF = `/dashboard/billing/activation/${RED}`;

// DRASHRAF99's shape: a free-plan code granting the half-year library pass
const LIB_CODE = {
  id: "c-lib", code: "DRASHRAF99", discount_type: "plan_upgrade", plan_granted: "lib-q2", points_granted: 0,
  active: true, valid_from: "2026-11-01T00:00:00Z", valid_until: "2026-12-31T20:59:59Z", metadata: { grant_billing: "once" },
  eligible_user_types: [],
};
const DISCOUNT_CODE = {
  id: "c-disc", code: "PLAN50", discount_type: "fixed", discount_value: 50, min_order_amount: 0, plan_granted: null, points_granted: 0,
  active: true, valid_from: null, valid_until: null, metadata: {}, eligible_user_types: [], max_uses: null, used_count: 0,
  max_discount_pct: 25, excluded_kinds: [],
};

interface Opts {
  coupon?: object | null;
  /** his granted redemption of the code, or an error */
  redemption?: { id: string; library_grant_id?: string | null; subscription_id?: string | null } | null | { code: string };
  grantLive?: boolean;
  paidUse?: boolean;
}

function db(o: Opts = {}, over?: FakeHandler) {
  return fakeDb((q) => {
    const r = over?.(q);
    if (r) return r;
    if (q.table === "profiles") return { data: { user_type: "lawyer" } };
    if (q.table === "coupons") return { data: o.coupon === undefined ? LIB_CODE : o.coupon };
    if (q.table === "coupon_redemptions" && q.op === "select") {
      const red = o.redemption;
      if (red && "code" in red) return { error: red };
      return { data: red ? [red] : [] };
    }
    if (q.table === "library_access_grants") return { data: o.grantLive === false ? [] : [{ id: GRANT }] };
    if (q.table === "coupon_usage") return { data: o.paidUse ? [{ id: 1 }] : [] };
    if (q.table === "payment_orders" && q.op === "select") return { data: [] };
    if (q.table === "payment_orders" && q.op === "insert") return { data: { id: "ord-new" } };
    if (q.table === "payment_orders" && q.op === "update") return { data: [{ id: "ord-new" }] };
    if (q.op === "rpc" && q.table === "coupon_redeem_open") return { data: { status: "already_used" } };
    return { data: null };
  });
}

const redeemDeps = (client: ReturnType<typeof db>["client"], failures = createCouponAttemptBudget({ max: 1_000 })) => ({
  admin: client,
  ranks: RANKS,
  giftValidDays: async () => 90,
  attempts: createCouponAttemptBudget(),
  failures,
  now: () => NOW,
});
const rpcs = (log: FakeQuery[], fn: string) => log.filter((q) => q.op === "rpc" && q.table === fn);

test("D3 box: DRASHRAF99 entered again while its library runs → «…اشتراكك نشط الآن» + the receipt link, nothing re-opened", async () => {
  const { client, log } = db({ redemption: { id: RED, library_grant_id: GRANT } });
  const r = await redeemCouponWith(redeemDeps(client), { userId: USER, code: "drashraf99" });
  assert.deepEqual(r, {
    status: 409,
    body: { error: REDEEMED_ACTIVE_AR, code: ALREADY_REDEEMED_CODE, href: RECEIPT_HREF, hrefLabel: "عرض الإيصال" },
  });
  assert.equal(REDEEMED_ACTIVE_AR, "لقد فعّلت هذا الكود من قبل — اشتراكك نشط الآن", "the owner's sentence");
  assert.equal(rpcs(log, "coupon_redeem_open").length, 0);
  // only HIS rows are read
  const read = log.find((q) => q.table === "coupon_redemptions")!;
  assert.deepEqual(
    read.filters.filter(([op]) => op === "eq"),
    [["eq", "user_id", USER], ["eq", "coupon_id", "c-lib"], ["eq", "status", "granted"]],
  );
});

test("D3 box: the grant has ended → «لقد فعّلت هذا الكود من قبل» with the receipt; a plan code reads its plan row", async () => {
  const ended = db({ redemption: { id: RED, library_grant_id: GRANT }, grantLive: false });
  assert.deepEqual((await redeemCouponWith(redeemDeps(ended.client), { userId: USER, code: "DRASHRAF99" })).body, {
    error: REDEEMED_BEFORE_AR, code: ALREADY_REDEEMED_CODE, href: RECEIPT_HREF, hrefLabel: "عرض الإيصال",
  });
  const plan = db({ redemption: { id: RED, subscription_id: "sub-1" } }, (q) =>
    q.table === "subscriptions" ? { data: [{ id: "sub-1", current_period_end: "2027-12-01T00:00:00Z" }] } : undefined,
  );
  assert.equal(((await redeemCouponWith(redeemDeps(plan.client), { userId: USER, code: "DRASHRAF99" })).body as { error: string }).error, REDEEMED_ACTIVE_AR);
  // a points code: nothing that "runs" — the plain sentence, still the receipt
  const points = db({ coupon: { ...LIB_CODE, discount_type: "points_grant", plan_granted: null, points_granted: 500 }, redemption: { id: RED } });
  assert.equal(((await redeemCouponWith(redeemDeps(points.client), { userId: USER, code: "DRASHRAF99" })).body as { error: string }).error, REDEEMED_BEFORE_AR);
});

test("D3 box: re-entering his own code does not spend the failure budget (it is not a guess)", async () => {
  const failures = createCouponAttemptBudget({ max: 2 });
  const { client } = db({ redemption: { id: RED, library_grant_id: GRANT } });
  for (let i = 0; i < 3; i += 1) await redeemCouponWith(redeemDeps(client, failures), { userId: USER, code: "DRASHRAF99" });
  assert.equal(failures.check(USER).ok, true);
});

test("D3 box: a user who never used the code — and an unknown code — get the old answers", async () => {
  // never used: the normal path (here the RPC's own refusal), the generic sentence
  const fresh = db({ redemption: null });
  assert.deepEqual(await redeemCouponWith(redeemDeps(fresh.client), { userId: USER, code: "DRASHRAF99" }), { status: 400, body: { error: COUPON_INVALID_AR } });
  // unknown: no redemption read at all
  const unknown = db({ coupon: null });
  assert.deepEqual(await redeemCouponWith(redeemDeps(unknown.client), { userId: USER, code: "NOPE" }), { status: 400, body: { error: COUPON_INVALID_AR } });
  assert.equal(unknown.log.filter((q) => q.table === "coupon_redemptions").length, 0);
  // a failed read of his redemption: 503, never a guess
  const broken = db({ redemption: { code: "57014" } });
  assert.equal((await redeemCouponWith(redeemDeps(broken.client), { userId: USER, code: "DRASHRAF99" })).status, 503);
});

test("D3 box: a discount code a paid order of his consumed → «…في عملية دفع سابقة» + the billing link", async () => {
  const { client } = db({ coupon: DISCOUNT_CODE, paidUse: true });
  assert.deepEqual(await redeemCouponWith(redeemDeps(client), { userId: USER, code: "PLAN50" }), {
    status: 409,
    body: { error: USED_IN_ORDER_AR, code: ALREADY_REDEEMED_CODE, href: BILLING_HREF, hrefLabel: "عرض الفواتير" },
  });
});

// ── the checkout's code preview and checkout ────────────────────────────────

const vDeps = (client: ReturnType<typeof db>["client"]) => ({ admin: client, attempts: createCouponAttemptBudget(), now: () => NOW });

test("D3 preview: his own grant code at /checkout → 409 already_redeemed with the receipt (not «فعّل الكود»)", async () => {
  const { client } = db({ redemption: { id: RED, library_grant_id: GRANT } });
  const r = await validateCouponWith(vDeps(client), { userId: USER, code: "DRASHRAF99", itemId: "lib-q2", billing: "once", vatPercent: 15 });
  assert.deepEqual(r, { status: 409, body: alreadyRedeemedBody({ redemptionId: RED, active: true }) });
  // someone who never used it: still offered the code box's activation
  const fresh = db({ redemption: null });
  const f = await validateCouponWith(vDeps(fresh.client), { userId: USER, code: "DRASHRAF99", itemId: "lib-q2", billing: "once", vatPercent: 15 });
  assert.equal(f.status, 409);
  assert.equal((f.body as { code?: string }).code, GRANT_CODE_AT_CHECKOUT_CODE);
});

test("D3 preview: a 100 % discount code he activated, and a discount code he paid with", async () => {
  const full = db({ coupon: { ...DISCOUNT_CODE, discount_type: "percentage", discount_value: 100, max_discount_pct: 100 }, redemption: { id: RED, library_grant_id: GRANT } });
  const r = await validateCouponWith(vDeps(full.client), { userId: USER, code: "PLAN50", itemId: "lib-q2", billing: "once", vatPercent: 15 });
  assert.deepEqual(r, { status: 409, body: alreadyRedeemedBody({ redemptionId: RED, active: true }) });
  const paid = db({ coupon: DISCOUNT_CODE, paidUse: true });
  const p = await validateCouponWith(vDeps(paid.client), { userId: USER, code: "PLAN50", itemId: "lib-q2", billing: "once", vatPercent: 15 });
  assert.equal(p.status, 409);
  assert.equal((p.body as { error: string }).error, USED_IN_ORDER_AR);
});

test("D3 checkout 3b: the same answer and nothing written", async () => {
  const { client, log } = db({ redemption: { id: RED, library_grant_id: GRANT } }, (q) =>
    // no free library grant runs for 2e (only the redemption read above)
    q.table === "library_access_grants" && q.filters.some(([, c]) => c === "user_id") && !q.filters.some(([, c]) => c === "id") ? { data: [] } : undefined,
  );
  const intents: unknown[] = [];
  const m = {
    async listPaymentsByOrder() { return { ok: true as const, data: [] }; },
    async createIntent(i: unknown) { intents.push(i); return { ok: true as const, data: { id: "pi", clientSecret: "cs", expiresAt: null } }; },
    async cancelIntent(id: string) { return { ok: true as const, data: { id, status: "canceled" } }; },
  } as unknown as CheckoutDeps["client"];
  const r = await startCheckoutWith(
    { admin: client, client: m, now: () => NOW, attempts: createCouponAttemptBudget() },
    { vatPercent: 15, user: { id: USER }, itemId: "lib-q2", billing: "once", origin: "https://nezamy.sa", publishableKey: "pk_test_x", couponCode: "DRASHRAF99" },
  );
  assert.deepEqual(r, { status: 409, body: alreadyRedeemedBody({ redemptionId: RED, active: true }) });
  assert.equal(log.filter((q) => q.table === "payment_orders" && q.op === "insert").length, 0);
  assert.equal(intents.length, 0);
});
