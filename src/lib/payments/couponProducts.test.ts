import assert from "node:assert/strict";
import test from "node:test";
import { couponProducts, previewProducts, productScopeWrite, SERVICES_SCOPE, storedScope, invalidServiceCap } from "./couponProducts.ts";
import { evaluateCoupon, type CouponRow } from "./couponRules.ts";
import { discountNotForItemReply, discountCodePlace } from "./couponWrongPlace.ts";
import { couponCodeDestination } from "./couponDestination.ts";
import { libraryTrialNoteFor } from "./freeActivationNote.ts";
import { LIBRARY_TRIAL_VERIFY_AR, LIBRARY_TRIAL_VERIFY_HREF, LIBRARY_TRIAL_VERIFY_PENDING_AR } from "../library/libraryTrialCore.ts";
import { LAWS_OFFER_ALREADY_AR } from "../campaigns/lawsOfferCheckout.ts";

const row: CouponRow = { id: "test", code: "ABC1", active: true, discount_type: "percentage", discount_value: 10,
  eligible_user_types: null, min_order_amount: 0, valid_from: null, valid_until: null,
  max_discount_pct: 25, excluded_kinds: ["topup"], max_uses: null, used_count: 0, metadata: { allowed_items: ["lib-m1"] } };
const facts = { userType: "lawyer", now: new Date("2031-03-01T00:00:00Z"), alreadyUsed: false, hasEarlierPaidOrder: false };
const ctx = { ...facts, netHalalas: 50000, itemDiscounted: false, kind: "library" as const, itemId: "lib-m1" };

test("L28 require explicit sellable products and reject conflicting or non-discount writes", () => {
  for (const allowedItems of [undefined, null, [], ["made-up"], ["lib-m1", 2], ["topup"], ["laws-offer"]]) {
    assert.equal(productScopeWrite("fixed", { allowedItems }, null, true).ok, false);
  }
  for (const type of ["points_grant", "plan_upgrade", "library_days", "bundle_grant"]) {
    assert.equal(productScopeWrite(type, {}, null, true).ok, true);
    assert.equal(productScopeWrite(type, { allowedItems: ["lib-m1"] }, null, true).ok, false);
  }
  assert.equal(productScopeWrite("fixed", { allowedItems: ["lib-m1"], excludedItems: [] }, null, true).ok, false);
  assert.equal(productScopeWrite("fixed", {}, null, false).ok, true);
  assert.equal(productScopeWrite("fixed", {allowedItems:["lib-m1"]}, null, false).ok, false);
});

test("L28 legacy preview round trips every combination of exclusions without expanding", () => {
  for (let mask = 0; mask < 8; mask++) {
    const kinds = ["service", "library", "plan"].filter((_, i) => (mask & (1 << i)) !== 0);
    const products = previewProducts(kinds, [" LIB-M1 "]);
    assert.equal(products.includes("lib-m1"), false);
    assert.equal(products.includes(SERVICES_SCOPE), !kinds.includes("service"));
    const mapped = productScopeWrite("percentage", { allowedItems: products }, {}, true);
    if (!products.length) { assert.equal(mapped.ok, false); continue; }
    assert.ok(mapped.ok && mapped.fields);
    assert.deepEqual(previewProducts(mapped.fields.excludedKinds, mapped.fields.excludedItems), products);
    assert.ok(mapped.fields.excludedKinds.includes("topup"));
  }
  assert.deepEqual(previewProducts(["plan","library","topup"]), [SERVICES_SCOPE]);
  assert.equal(invalidServiceCap([SERVICES_SCOPE], 100), true);
  assert.equal(invalidServiceCap([SERVICES_SCOPE], 25), false);
});
test("L28 existing restrictions survive unrelated edits and cannot be cleared by old clients", () => {
  assert.deepEqual(productScopeWrite("percentage", { status: "disabled" }, { ...row }, false), {ok:true});
  assert.equal(productScopeWrite("percentage", {excludedKinds:[]}, {...row}, true).ok, false);
  assert.deepEqual(storedScope({allowed_items:["lib-m1","lib-m1"]}), ["lib-m1"]);
  assert.equal(storedScope({}), undefined);
});
test("L29 only selected products, no stacking, additional exclusions still apply", () => {
  assert.deepEqual(evaluateCoupon(row, ctx), {ok:true,discountHalalas:5000});
  for (const itemId of [...couponProducts.map(p => p.id), "future-plan"].filter(id => id !== ctx.itemId)) {
    assert.equal(evaluateCoupon(row, {...ctx,itemId}).ok, false);
  }
  for (const allowed_items of [null, false, [], "lib-m1", ["lib-m1", null]]) {
    assert.equal(evaluateCoupon({...row,metadata:{allowed_items}}, ctx).ok, false);
  }
  assert.equal(evaluateCoupon({...row, metadata:{...row.metadata,excluded_items:["lib-m1"]}},ctx).ok,false);
  assert.equal(evaluateCoupon({...row, excluded_kinds:["library"]},ctx).ok,false);
  assert.equal(evaluateCoupon(row,{...ctx,itemDiscounted:true}).ok,false);
  assert.equal(evaluateCoupon({...row,metadata:null},{...ctx,itemId:"lib-q1"}).ok,true);
});
test("L29 keep grants separate and enforce audience, first purchase, prior use, expiry, membership and topup", () => {
  for (const discount_type of ["points_grant","library_days","bundle_grant","plan_upgrade"]) {
    assert.equal(evaluateCoupon({...row,discount_type},ctx).ok,false);
  }
  for (const kind of ["membership","topup","service"] as const) assert.equal(evaluateCoupon(row,{...ctx,kind}).ok,false);
  for (const change of [{active:false},{eligible_user_types:["corporate"]},{valid_until:"2021-01-01"},{max_uses:1,used_count:1}]) {
    assert.equal(evaluateCoupon({...row,...change},ctx).ok,false);
  }
  assert.equal(evaluateCoupon(row,{...ctx,alreadyUsed:true}).ok,false);
  assert.equal(evaluateCoupon({...row,metadata:{...row.metadata,first_paid_order_only:true}},{...ctx,hasEarlierPaidOrder:true}).ok,false);
});
test("L30 scoped refusal points to a filtered selection, preserving the code", () => {
  const mixed = {...row,metadata:{allowed_items:["lib-m1","lawyer-pro",SERVICES_SCOPE]}};
  assert.equal(discountNotForItemReply(mixed,"library").href,"/redeem?code=ABC1");
  assert.equal(discountCodePlace({...row,metadata:{allowed_items:[SERVICES_SCOPE]}})?.href,"/services");
  const result = couponCodeDestination(mixed,facts);
  assert.ok(result.kind === "pick" && result.services);
  assert.deepEqual(new Set(result.options.map(o=>o.itemId)),new Set(["lib-m1","lawyer-pro"]));
  assert.ok(result.options.every(o=>o.href.includes("coupon=ABC1")));
  assert.equal(couponCodeDestination(mixed,{...facts,alreadyUsed:true}).kind,"refused");
  assert.equal(couponCodeDestination(row,facts).kind,"go");
});
test("D4 checkout: a prior claim never hides the licence action for an advocate", () => {
  const claimed = {claimed:true,libraryOpen:true};
  const note = (verification_status:string) => libraryTrialNoteFor("lawyer",{practice_kind:"advocate",verification_status},claimed);
  for (const status of ["rejected","expired","none"]) {
    assert.deepEqual(note(status), {text:LIBRARY_TRIAL_VERIFY_AR,verifyHref:LIBRARY_TRIAL_VERIFY_HREF,now:false});
  }
  assert.equal(note("pending").text,LIBRARY_TRIAL_VERIFY_PENDING_AR);
  assert.equal(note("verified").text,LAWS_OFFER_ALREADY_AR);
});
