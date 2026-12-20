import { test } from "node:test";
import assert from "node:assert/strict";
import { refundDecision, canOfferRefund } from "./refundDecision.ts";
const now = new Date("2026-10-22T12:00:00Z");
const base = { status: "paid", kind: "plan", paid_at: "2026-10-22T10:01:00Z" };
test("refund selects void only under 90 minutes after payment, refund from 90 minutes on", () => {
  const usage = { pointsUsedFromOrderLot: 0, planPointsUsedPct: 0 };
  // now = 12:00Z
  assert.equal(refundDecision({ ...base, paid_at: "2026-10-22T10:31:00Z" }, now, usage)?.method, "void"); // 89 min
  assert.equal(refundDecision({ ...base, paid_at: "2026-10-22T11:59:00Z" }, now, usage)?.method, "void"); // 1 min
  assert.equal(refundDecision({ ...base, paid_at: "2026-10-22T10:30:00Z" }, now, usage)?.method, "refund"); // exactly 90 min
  assert.equal(refundDecision({ ...base, paid_at: "2026-10-22T10:29:00Z" }, now, usage)?.method, "refund"); // 91 min
  assert.equal(refundDecision({ ...base, paid_at: "2026-10-22T10:01:00Z" }, now, usage)?.method, "refund"); // 1 h 59 min: was void under the 2 h rule
});
test("closed orders and invalid dates cannot be refunded", () => {
  for (const change of [{ status: "refunded" }, { status: "failed" }, { paid_at: null }, { paid_at: "bad" }]) assert.equal(refundDecision({ ...base, ...change }, now, { pointsUsedFromOrderLot: 0, planPointsUsedPct: 0 }), null);
});
test("used points warn and reverse unspent points with plan or topup", () => {
  const plan = refundDecision(base, now, { pointsUsedFromOrderLot: 100, planPointsUsedPct: 6 });
  assert.ok(plan?.warnings.length);
  assert.deepEqual(plan?.reverse, ["cancel_plan", "revoke_lot"]);
  const topup = refundDecision({ ...base, kind: "topup" }, now, { pointsUsedFromOrderLot: 1, planPointsUsedPct: 0 });
  assert.deepEqual(topup?.reverse, ["revoke_lot"]);
  assert.ok(topup?.warnings.length);
});
test("the admin list offers a refund only for paid platform orders with a known mode", () => {
  assert.equal(canOfferRefund({ status: "paid", merchant: "platform", live: false }), true);
  assert.equal(canOfferRefund({ status: "paid", merchant: "platform", live: true }), true);
  for (const change of [{ merchant: "office" }, { live: null }, { status: "refunded" }, { status: "voided" }]) {
    assert.equal(canOfferRefund({ status: "paid", merchant: "platform", live: false, ...change }), false);
  }
});
test("P3: a paid membership can be refunded — the founder seat is revoked, no points lot, and the admin is warned", () => {
  const d = refundDecision({ ...base, kind: "membership" }, now, { pointsUsedFromOrderLot: 0, planPointsUsedPct: 0 });
  assert.ok(d, "the super_admin refund button has a decision to act on");
  assert.deepEqual(d?.reverse, ["revoke_founder"]);
  assert.equal(d?.method, "refund");
  assert.ok(d?.warnings.some((w) => w.includes("المؤسس")));
  assert.equal(refundDecision({ ...base, kind: "membership", status: "refunded" }, now, { pointsUsedFromOrderLot: 0, planPointsUsedPct: 0 }), null);
  assert.equal(refundDecision({ ...base, kind: "membership", paid_at: "2026-10-22T11:30:00Z" }, now, { pointsUsedFromOrderLot: 0, planPointsUsedPct: 0 })?.method, "void");
});

// Release 33 fix round (MONEY-review I2 and I3)
const none = { pointsUsedFromOrderLot: 0, planPointsUsedPct: 0 };
const seats = (library_seats: unknown, more: object = {}) => refundDecision({ ...base, kind: "seats", item_id: "library-seats", metadata: { library_seats, ...more } }, now, none);
test("an extra-seat order can be refunded or voided; the warning names the seats and their holders' access", () => {
  const one = seats({ count: 1, first_position: 2 });
  assert.deepEqual(one?.reverse, ["close_seats"]);
  assert.equal(one?.method, "refund");
  assert.equal(one?.warnings.length, 1);
  assert.match(one!.warnings[0], /مقعد المكتبة رقم ٢ .*ينتهي معه وصول حامله إلى المكتبة.*نقاطه غير المستخدمة/);
  const three = seats({ count: 3, first_position: 2 });
  assert.match(three!.warnings[0], /مقاعد المكتبة من رقم ٢ إلى رقم ٤ .*وصول حامليها إلى المكتبة/);
  // an order that does not say which: the sentence still says what ends
  assert.match(seats(null)!.warnings[0], /مقاعد المكتبة التي أضافتها هذه العملية.*وصول حامليها/);
  assert.equal(refundDecision({ ...base, kind: "seats", paid_at: "2026-10-22T11:30:00Z" }, now, none)?.method, "void");
  assert.equal(refundDecision({ ...base, kind: "seats", status: "refunded" }, now, none), null);
});
test("a renewal's refund ends the next year, not the running one; one that made no seat ends nothing", () => {
  const renewal = seats({ count: 1, first_position: 2, renews_seat_id: "s" });
  assert.deepEqual(renewal?.reverse, ["close_seats"]);
  assert.match(renewal!.warnings[0], /تجديد مقعد المكتبة رقم ٢.*السنة التي أضافها التجديد.*وصول حامله إلى المكتبة.*سنته السابقة/);
  const twice = seats({ count: 1, first_position: 2, renews_seat_id: "s" }, { already_entitled: true });
  assert.deepEqual(twice?.reverse, []);
  assert.equal(twice?.warnings.length, 1);
  assert.match(twice!.warnings[0], /لم تُضف هذه العملية مقعداً/);
});
test("a bank transfer has no refund button: the bank returns it, not the card gateway", () => {
  assert.equal(canOfferRefund({ status: "paid", merchant: "platform", live: true, source: "bank_transfer" }), false);
  for (const source of ["checkout", "renewal", null, undefined]) assert.equal(canOfferRefund({ status: "paid", merchant: "platform", live: true, source }), true);
});
