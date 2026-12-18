/**
 * Release 30 track A (owner v9, 16 Dec 2026, file 10 §2–3): the client and the
 * company founder plans in the price book, and every generic plan path that
 * must NOT reach them (a coupon that grants a plan, the coupon product picker,
 * a tier grant by an admin): they are sold only with a seat.
 *
 * Run: node --test src/lib/pricing/founderPlansBook.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";

import { PRICE_BOOK, isFounderPlan, isOnSale, offeredBillings, offeredSar } from "./priceBook.ts";
import { PAYABLE_ITEMS, buyerAllowed, quote } from "../payments/catalog.ts";
import { grantablePlan, grantablePlans } from "../payments/couponGrantRules.ts";
import { couponProducts } from "../payments/couponProducts.ts";
import { couponCodeDestination } from "../payments/couponDestination.ts";
import { itemIsDiscounted } from "../payments/couponServer.ts";
import { pickPlanRow } from "../payments/pickPlanRow.ts";
import { proPlanOnSaleFor } from "../ai/libraryToolRefusal.ts";

const CLIENT = "client-founder-2026";
const BUSINESS = "business-founder-2026";
const NOW = new Date("2026-12-20T09:00:00Z");

test("the client founder plan: 296 a year before VAT (340.40 incl.), individuals only, grants ind-ai", () => {
  const e = PRICE_BOOK[CLIENT];
  assert.ok(e, "in the book");
  assert.equal(e.kind, "plan");
  assert.equal(e.labelAr, "باقة العميل المؤسس — نظامي");
  assert.equal(e.tier, "ai");
  assert.deepEqual(e.buyers, ["individual"]);
  assert.deepEqual(offeredBillings(e), ["yearly"]);
  assert.equal(offeredSar(e, "yearly"), 296);
  assert.equal(e.grantsPlan, "ind-ai");
  assert.equal(e.founderCampaign, CLIENT);
  const q = quote(CLIENT, "yearly", PAYABLE_ITEMS, NOW);
  assert.ok(q.ok);
  assert.deepEqual([q.netHalalas, q.vatHalalas, q.totalHalalas], [29600, 4440, 34040]);
});

test("the company founder plan: 21,096 a year before VAT (24,260.40 incl.), company accounts only, grants biz-sm-pro", () => {
  const e = PRICE_BOOK[BUSINESS];
  assert.ok(e, "in the book");
  assert.equal(e.kind, "plan");
  assert.equal(e.labelAr, "باقة الشركة المؤسسة — نظامي");
  assert.equal(e.tier, "pro");
  assert.deepEqual(e.buyers, ["corporate"]);
  assert.deepEqual(offeredBillings(e), ["yearly"]);
  assert.equal(offeredSar(e, "yearly"), 21096);
  assert.equal(e.grantsPlan, "biz-sm-pro");
  assert.equal(e.founderCampaign, BUSINESS);
  const q = quote(BUSINESS, "yearly", PAYABLE_ITEMS, NOW);
  assert.ok(q.ok);
  assert.deepEqual([q.netHalalas, q.vatHalalas, q.totalHalalas], [2109600, 316440, 2426040]);
});

test("the founder plans are exactly these two; the lawyer membership is not one of them", () => {
  assert.deepEqual(Object.values(PRICE_BOOK).filter(isFounderPlan).map((e) => e.id).sort(), [BUSINESS, CLIENT].sort());
  assert.equal(isFounderPlan(PRICE_BOOK["lawyer-founder-2026"]), false);
  assert.equal(isFounderPlan(undefined), false);
  for (const id of [CLIENT, BUSINESS]) {
    const item = PAYABLE_ITEMS[id];
    assert.ok(isOnSale(PRICE_BOOK[id]), id);
    assert.equal(item.grantsPlan, PRICE_BOOK[id].grantsPlan, id);
    assert.equal(item.founderCampaign, id);
    assert.equal(item.saveCard, false, `${id}: the founder price is never charged again by itself`);
    assert.equal(PRICE_BOOK[id].launchPrices, undefined);
  }
  for (const t of ["lawyer", "firm", "corporate", "provider", "micro", "government", "ngo", "admin"]) {
    assert.equal(buyerAllowed(PAYABLE_ITEMS[CLIENT], t), false, t);
  }
  for (const t of ["lawyer", "firm", "individual", "provider", "micro", "government", "ngo", "admin"]) {
    assert.equal(buyerAllowed(PAYABLE_ITEMS[BUSINESS], t), false, t);
  }
});

test("no generic plan path reaches a founder plan: it is sold only with a seat", () => {
  const ids = [CLIENT, BUSINESS];
  for (const id of ids) {
    assert.ok(!grantablePlans().some((p) => p.id === id), `${id}: a free-plan code cannot grant it`);
    assert.equal(grantablePlan(id, "yearly"), null, id);
    assert.ok(!couponProducts.some((p) => p.id === id), `${id}: not in the coupon product picker`);
    assert.equal(itemIsDiscounted(id, "yearly", NOW), true, `${id}: its price is already the discount`);
  }
  // a tier grant by an admin keeps choosing the row it chose before 20270119_10
  assert.equal(pickPlanRow([{ id: "biz-sm-pro" }, { id: "corporate-pro" }]), "corporate-pro");
  assert.equal(pickPlanRow([{ id: "biz-sm-pro" }]), "biz-sm-pro", "the only row still answers");
  // the library assistant does not send a company to buy a founder seat
  assert.equal(proPlanOnSaleFor("corporate"), false);
  assert.equal(proPlanOnSaleFor("lawyer"), true);
});

test("an open 25% code offers no founder plan to the account that could buy one", () => {
  const row = {
    id: "c", code: "OPEN25", active: true, discount_type: "percentage", discount_value: 25, max_discount_pct: 25,
    min_order_amount: 0, used_count: 0, excluded_kinds: [],
  } as never;
  for (const userType of ["individual", "corporate"]) {
    const d = couponCodeDestination(row, { userType, now: NOW, alreadyUsed: false, hasEarlierPaidOrder: false } as never);
    const options = "options" in d ? d.options.map((o) => o.itemId) : [];
    assert.ok(!options.includes(CLIENT) && !options.includes(BUSINESS), userType);
    if ("href" in d) assert.doesNotMatch(d.href ?? "", /founder/, userType);
  }
});
