/**
 * couponCapAgreement.test.ts — D5 (owner emergency package 2026-12-07),
 * investigated first:
 *
 * 1. «Is everything capped by a hard MAX_PCT = 25?» No. couponRules.MAX_PCT is
 *    100 (batch l14, 20261204_60) and evaluateCoupon caps each code at ITS
 *    max_discount_pct (25 only when the column is unreadable). A staff
 *    member's typed cap is stored as typed. The one disagreement: a code the
 *    SUPER ADMIN saves takes its cap from the code itself (superAdminCap, owner
 *    ق٢٦-١١ — fixed → 100, percentage → its own value, at least 25), so the cap
 *    he types is replaced. The rule is the owner's; the defect was the form
 *    offering him a cap field the server then ignores. The form now shows him
 *    the cap the server will store (adminCapField = the server's own function),
 *    read-only; staff keep the editable field. No business cap was raised.
 * 2. Rounding: discount floored to a halala (never more than the code), VAT
 *    15 % on the discounted net rounded half up, total = net + VAT, and the
 *    Moyasar intent amount = the order's total_halalas. Verified below.
 * 3. A discount that leaves less than 1 SAR takes the free-activation path —
 *    already pinned by freeActivation.test.ts (100 % code and fixed ≥ price →
 *    201 freeActivation, no intent, no order). Re-checked below for a
 *    percentage code whose cap allows 100 %.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { adminCapField, adminDiscountFields, OWNER_MAX_DISCOUNT_PCT, SUPER_ADMIN_ROLE } from "./couponAdminRules.ts";
import { applyDiscount, evaluateCoupon } from "./couponRules.ts";
import { fakeDb } from "./fakeDb.test-helper.ts";
import { startCheckoutWith, type CheckoutDeps } from "./checkoutCore.ts";
import { quote } from "./catalog.ts";

test("D5.1: the super admin's cap field shows what the server stores — the form and adminDiscountFields agree", () => {
  for (const [dbType, value] of [["fixed", 100], ["fixed", 5000], ["percentage", 10], ["percentage", 40], ["percentage", 100]] as const) {
    const field = adminCapField(SUPER_ADMIN_ROLE, dbType, value);
    assert.equal(field.editable, false, `${dbType} ${value}`);
    for (const typed of [5, 25, 60, 100]) {
      const saved = adminDiscountFields(dbType, { value, maxDiscountPct: typed, minOrderAmount: 0 }, { withNewColumns: true, writerRole: SUPER_ADMIN_ROLE });
      if (!saved.ok) continue; // (a percentage above its own cap is refused for everyone)
      assert.equal(saved.fields.max_discount_pct, field.editable ? typed : field.pct, `${dbType} ${value} typed ${typed}`);
    }
  }
  assert.deepEqual(adminCapField(SUPER_ADMIN_ROLE, "fixed", 100), { editable: false, pct: 100 });
  assert.deepEqual(adminCapField(SUPER_ADMIN_ROLE, "percentage", 10), { editable: false, pct: OWNER_MAX_DISCOUNT_PCT });
  assert.deepEqual(adminCapField(SUPER_ADMIN_ROLE, "percentage", 40), { editable: false, pct: 40 });
});

test("D5.1: editing his code — the value unchanged keeps the stored cap (adminDiscountPatch); a new value moves it", () => {
  const stored = { value: 10, pct: 30 };
  // the patch sends only changed keys: value and cap absent → the cap stays as stored
  assert.deepEqual(adminCapField(SUPER_ADMIN_ROLE, "percentage", 10, stored), { editable: false, pct: 30 });
  // a new value → superAdminCap of that value (what adminDiscountPatch stores)
  assert.deepEqual(adminCapField(SUPER_ADMIN_ROLE, "percentage", 40, stored), { editable: false, pct: 40 });
  assert.deepEqual(adminCapField(SUPER_ADMIN_ROLE, "percentage", 12, stored), { editable: false, pct: OWNER_MAX_DISCOUNT_PCT });
  assert.deepEqual(adminCapField(SUPER_ADMIN_ROLE, "fixed", 50, { value: 50, pct: 25 }), { editable: false, pct: 25 });
  assert.deepEqual(adminCapField("operations", "percentage", 10, stored), { editable: true });
});

test("D5.1: a staff member's typed cap is stored as typed (editable field), up to 100", () => {
  for (const role of ["operations", "marketing", null, undefined]) {
    assert.deepEqual(adminCapField(role, "percentage", 10), { editable: true }, String(role));
  }
  for (const typed of [10, 25, 40, 100]) {
    const saved = adminDiscountFields("fixed", { value: 50, maxDiscountPct: typed, minOrderAmount: 0 }, { withNewColumns: true, writerRole: "operations" });
    assert.ok(saved.ok);
    assert.equal(saved.fields.max_discount_pct, typed);
  }
});

const row = (over: Record<string, unknown>) => ({
  code: "X", discount_type: "percentage", discount_value: 40, min_order_amount: 0, eligible_user_types: [], max_uses: null, used_count: 0,
  valid_from: null, valid_until: null, active: true, max_discount_pct: 40, excluded_kinds: ["topup", "service"], ...over,
});
const ctx = { netHalalas: 100_000, kind: "plan", userType: "lawyer", alreadyUsed: false, itemDiscounted: false, hasEarlierPaidOrder: false, itemId: "lawyer-pro", now: new Date("2026-12-07T10:00:00Z") };

test("D5.1: evaluateCoupon honours max_discount_pct above 25 (no hidden 25 % ceiling); 25 only for an unreadable cap", () => {
  assert.deepEqual(evaluateCoupon(row({}) as never, ctx as never), { ok: true, discountHalalas: 40_000 });
  assert.deepEqual(evaluateCoupon(row({ discount_value: 100, max_discount_pct: 100 }) as never, ctx as never), { ok: true, discountHalalas: 100_000 });
  assert.deepEqual(evaluateCoupon(row({ max_discount_pct: 30 }) as never, ctx as never), { ok: true, discountHalalas: 30_000 }, "the code's own cap");
  assert.deepEqual(evaluateCoupon(row({ max_discount_pct: "x" }) as never, ctx as never), { ok: true, discountHalalas: 25_000 }, "unreadable → 25");
  // fixed 600 SAR under a 40 % cap of 1,000 SAR → 400 SAR
  assert.deepEqual(evaluateCoupon(row({ discount_type: "fixed", discount_value: 600 }) as never, ctx as never), { ok: true, discountHalalas: 40_000 });
});

test("D5.2: rounding — discount floored, VAT 15 % half-up on the discounted net, total = net + VAT", () => {
  for (let net = 101; net < 400_000; net += 7919) {
    for (const pct of [7, 12.5, 25, 33, 40]) {
      const d = evaluateCoupon(row({ discount_value: pct, max_discount_pct: 40 }) as never, { ...ctx, netHalalas: net } as never);
      assert.ok(d.ok);
      assert.equal(d.discountHalalas, Math.floor((net * Math.min(pct, 40)) / 100), `${net} ${pct}`);
      const q = applyDiscount(net, d.discountHalalas, 15);
      assert.equal(q.netHalalas, net - d.discountHalalas);
      assert.equal(q.vatHalalas, Math.round((q.netHalalas * 15) / 100));
      assert.equal(q.totalHalalas, q.netHalalas + q.vatHalalas);
      assert.ok(Number.isSafeInteger(q.totalHalalas));
    }
  }
});

function checkoutDb(coupon: Record<string, unknown>) {
  return fakeDb((q) => {
    if (q.table === "profiles") return { data: { user_type: "lawyer" } };
    if (q.table === "coupons") return { data: { id: "c-40", ...coupon } };
    if (q.table === "coupon_usage" || q.table === "coupon_redemptions") return { data: [] };
    if (q.table === "payment_orders" && q.op === "select") return { data: [] };
    if (q.table === "payment_orders" && q.op === "insert") return { data: { id: "ord-1" } };
    if (q.table === "payment_orders" && q.op === "update") return { data: [{ id: "ord-1" }] };
    return { data: null };
  });
}
function moyasar() {
  const intents: Array<{ amountHalalas: number }> = [];
  const client = {
    async listPaymentsByOrder() { return { ok: true as const, data: [] }; },
    async createIntent(i: { amountHalalas: number }) { intents.push(i); return { ok: true as const, data: { id: "pi", clientSecret: "cs", expiresAt: null } }; },
    async cancelIntent(id: string) { return { ok: true as const, data: { id, status: "canceled" } }; },
  } as unknown as CheckoutDeps["client"];
  return { client, intents };
}
const checkoutInput = { vatPercent: 15, user: { id: "00000000-0000-0000-0000-0000000000d5" }, itemId: "lawyer-pro", billing: "yearly" as const, origin: "https://nezamy.sa", publishableKey: "pk_test_x", couponCode: "X40" };

test("D5.2: a 40 % code at checkout — the order and the Moyasar amount are the same halalas, VAT on the discounted net", async () => {
  const { client: admin, log } = checkoutDb(row({ code: "X40" }));
  const m = moyasar();
  const r = await startCheckoutWith({ admin, client: m.client, now: () => new Date("2026-12-07T10:00:00Z") }, checkoutInput);
  assert.equal(r.status, 200);
  const q = quote("lawyer-pro", "yearly", undefined, new Date("2026-12-07T10:00:00Z"), 15);
  assert.ok(q.ok);
  const discount = Math.floor((q.netHalalas * 40) / 100);
  const net = q.netHalalas - discount;
  const total = net + Math.round((net * 15) / 100);
  const order = log.find((x) => x.table === "payment_orders" && x.op === "insert")!.payload as { net_halalas: number; total_halalas: number };
  assert.equal(order.net_halalas, net);
  assert.equal(order.total_halalas, total);
  assert.equal(m.intents[0].amountHalalas, total, "what Moyasar charges is the order's total");
});

test("D5.3: a percentage code whose cap allows 100 % takes the free-activation path — no intent, no order", async () => {
  const { client: admin, log } = checkoutDb(row({ code: "X40", discount_value: 100, max_discount_pct: 100 }));
  const m = moyasar();
  const r = await startCheckoutWith(
    { admin, client: m.client, now: () => new Date("2026-12-07T10:00:00Z") },
    { ...checkoutInput, itemId: "lib-q1", billing: "once" },
  );
  assert.equal(m.intents.length, 0);
  assert.equal(log.filter((x) => x.table === "payment_orders" && x.op === "insert").length, 0);
  // it reached the 0 SAR activation (coupon_redeem_full_open); this fake answers nothing there, so 503 — never a charge
  assert.ok(log.some((x) => x.op === "rpc" && x.table === "coupon_redeem_full_open"), "the free-activation path");
  assert.notEqual(r.status, 200);
});

test("D5.1 wiring: the page shows the super admin the server's cap instead of an editable field", () => {
  const page = readFileSync(join(import.meta.dirname, "..", "..", "app", "dashboard", "admin", "subscriptions", "coupons", "page.tsx"), "utf8");
  assert.match(page, /const \{ staffRole \} = useUser\(\);/);
  assert.match(page, /adminCapField\(\s*staffRole,\s*adminCouponDbType\(draft\.couponType, draft\.discountType\),\s*draft\.value,\s*editingId && original \? \{ value: original\.value, pct: original\.maxDiscountPct \} : null,?\s*\)/);
  assert.match(page, /capField\.editable \?/);
  // the >25 % warning reads the cap that will be stored, not the hidden typed one
  assert.match(page, /const shownCap = capField\.editable \? draft\??\.maxDiscountPct \?\? 25 : capField\.pct \?\? 25;/);
});
