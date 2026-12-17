import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fakeDb } from "../payments/fakeDb.test-helper.ts";
import { createCouponAttemptBudget } from "../payments/couponAttempts.ts";
import { COUPON_INVALID_AR } from "../payments/couponRules.ts";
import { redeemCouponWith } from "../payments/couponRedeemCore.ts";
import { priceWithCoupon } from "../payments/couponServer.ts";
import { couponForAccount } from "./couponForAccount.ts";

const MINE = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-12-17T09:00:00Z");
const DISCOUNT = {
  id: "c1", code: "NZ-ONE", discount_type: "percentage", discount_value: 20, min_order_amount: 0, eligible_user_types: [], max_uses: 1, used_count: 0,
  valid_from: null, valid_until: null, active: true, max_discount_pct: 25, excluded_kinds: ["topup"], metadata: { only_accounts: [MINE], allowed_items: ["ind-ai"] },
};
const POINTS = { ...DISCOUNT, id: "c2", discount_type: "points_grant", points_granted: 50, valid_until: "2026-12-31T20:59:59Z" };

test("a code bound to accounts exists for them alone; an ordinary code is untouched", () => {
  assert.equal(couponForAccount(DISCOUNT, MINE), DISCOUNT);
  assert.equal(couponForAccount(DISCOUNT, MINE.toUpperCase()), DISCOUNT);
  assert.equal(couponForAccount(DISCOUNT, OTHER), null);
  for (const only_accounts of [[], null, MINE, {}, [null]]) assert.equal(couponForAccount({ metadata: { only_accounts } }, MINE), null, JSON.stringify(only_accounts));
  for (const row of [{ metadata: {} }, { metadata: null }, {}]) assert.equal(couponForAccount(row, OTHER), row);
  assert.equal(couponForAccount(null, MINE), null);
});

test("checkout: the code prices its own account's order and is unknown to another's", async () => {
  const price = (userId: string) => {
    const { client } = fakeDb((q) => (q.table === "coupons" ? { data: DISCOUNT } : { data: q.op === "select" ? [] : null }));
    return priceWithCoupon(client, { code: "NZ-ONE", userId, userType: "individual", item: { id: "ind-ai", kind: "plan" }, billing: "monthly", netHalalas: 10_000, now: NOW, vatPercent: 15 });
  };
  assert.deepEqual(await price(OTHER), { ok: false, status: 400, error: COUPON_INVALID_AR });
  const mine = await price(MINE);
  assert.equal(mine.ok, true, JSON.stringify(mine));
});

test("the code box: another account's bound code is answered like an unknown one, and nothing is opened", async () => {
  const redeem = async (userId: string) => {
    const { client, log } = fakeDb((q) => {
      if (q.table === "profiles") return { data: { user_type: "individual" } };
      if (q.table === "coupons") return { data: POINTS };
      if (q.op === "rpc" && q.table === "coupon_redeem_open") return { data: { status: "granted", id: "r1", kind: "points", points: 50, receipt_number: "NZ-1" } };
      return { data: null };
    });
    const reply = await redeemCouponWith(
      { admin: client, ranks: {} as never, giftValidDays: async () => 90, attempts: createCouponAttemptBudget(), failures: createCouponAttemptBudget({ max: 1_000 }), now: () => NOW },
      { userId, code: "NZ-ONE" },
    );
    return { reply, opened: log.some((q) => q.op === "rpc" && q.table === "coupon_redeem_open") };
  };
  assert.deepEqual(await redeem(OTHER), { reply: { status: 400, body: { error: COUPON_INVALID_AR } }, opened: false });
  const mine = await redeem(MINE);
  assert.equal(mine.reply.status, 200, JSON.stringify(mine.reply));
  assert.equal(mine.opened, true);
});

test("/redeem, and every other read of a coupon by its code, asks whose code it is", () => {
  const read = (p: string) => readFileSync(join(import.meta.dirname, "..", "..", p), "utf8");
  for (const p of ["app/redeem/page.tsx", "lib/payments/couponServer.ts", "lib/payments/couponRedeemCore.ts"]) {
    const src = read(p);
    const reads = (src.match(/\.eq\("code", /g) ?? []).length;
    assert.ok(reads >= 1 && src.includes("couponForAccount("), p);
  }
});
