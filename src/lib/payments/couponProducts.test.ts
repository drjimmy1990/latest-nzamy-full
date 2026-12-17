import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { couponProducts, couponScopeState, PICK_PRODUCTS_AR, previewProducts, productScopeWrite, scopeLabelAr, SERVICES_SCOPE, storedScope, invalidServiceCap } from "./couponProducts.ts";
import { couponPatchRequest } from "./couponAdminDiff.ts";
import { COUPON_NOT_FOR_ITEM_AR, evaluateCoupon, grantCodeOpen, type CouponRow } from "./couponRules.ts";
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
    assert.equal(productScopeWrite("fixed", { allowedItems }, null).ok, false);
  }
  for (const type of ["points_grant", "plan_upgrade", "library_days", "bundle_grant"]) {
    assert.equal(productScopeWrite(type, {}, null).ok, true);
    assert.equal(productScopeWrite(type, { allowedItems: ["lib-m1"] }, null).ok, false);
  }
  assert.equal(productScopeWrite("fixed", { allowedItems: ["lib-m1"], excludedItems: [] }, null).ok, false);
  // release 30: no switch is left — a new discount code always names its products
  assert.deepEqual(productScopeWrite("fixed", {}, null), { ok: false, error: PICK_PRODUCTS_AR });
  assert.deepEqual(productScopeWrite("percentage", { excludedKinds: ["topup", "plan"] }, null), { ok: false, error: PICK_PRODUCTS_AR });
  assert.equal(productScopeWrite("fixed", { allowedItems: ["lib-m1"] }, null).ok, true);
});

test("L28 legacy preview round trips every combination of exclusions without expanding", () => {
  for (let mask = 0; mask < 8; mask++) {
    const kinds = ["service", "library", "plan"].filter((_, i) => (mask & (1 << i)) !== 0);
    const products = previewProducts(kinds, [" LIB-M1 "]);
    assert.equal(products.includes("lib-m1"), false);
    assert.equal(products.includes(SERVICES_SCOPE), !kinds.includes("service"));
    const mapped = productScopeWrite("percentage", { allowedItems: products }, {});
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
  assert.deepEqual(productScopeWrite("percentage", { status: "disabled" }, { ...row }), {ok:true});
  assert.equal(productScopeWrite("percentage", {excludedKinds:[]}, {...row}).ok, false);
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
  // release 30 (L-28): neither list — refused, never «everything» (it was accepted before)
  assert.equal(evaluateCoupon({...row,metadata:null},{...ctx,itemId:"lib-q1"}).ok,false);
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

// ── release 30: L-28 / L-30 finished (owner v9, 16 Dec 2026) ───────────────

/** Codes saved before the list of products existed. */
const byKind = { ...row, excluded_kinds: ["topup", "plan"], metadata: {} };
const byItem = { ...row, excluded_kinds: ["topup"], metadata: { excluded_items: ["lib-annual"] } };
const unscoped = { ...row, excluded_kinds: ["topup"], metadata: {} };

test("L28 r30: a code is listed, uses the older exclusion rule, or has neither", () => {
  assert.equal(couponScopeState(row), "listed");
  assert.equal(couponScopeState({ ...row, metadata: { allowed_items: null } }), "listed", "a broken list is still a list: it covers nothing");
  assert.equal(couponScopeState(byKind), "exclusions");
  assert.equal(couponScopeState(byItem), "exclusions");
  // «topup» is in every row (the column's own check), so alone it is no rule
  for (const excluded_kinds of [["topup"], [], null, undefined]) {
    assert.equal(couponScopeState({ excluded_kinds, metadata: null }), "none");
    assert.equal(couponScopeState({ excluded_kinds, metadata: { excluded_items: [" "] } }), "none");
  }
});

test("L28 r30: a discount code with neither list is refused on every product; the older rule works as before", () => {
  for (const p of couponProducts) {
    const at = { ...ctx, kind: p.kind as "plan" | "library", itemId: p.id };
    // r30 review L5: its own reason, so checkout answers with /redeem's sentence
    assert.deepEqual(evaluateCoupon(unscoped, at), { ok: false, reason: "no_products" }, p.id);
    assert.equal(evaluateCoupon(byKind, at).ok, p.kind === "library", p.id);
    assert.equal(evaluateCoupon(byItem, at).ok, p.id !== "lib-annual", p.id);
  }
  assert.equal(evaluateCoupon({ ...unscoped, active: false }, ctx).ok, false);
  // a closed code still answers the one «invalid» sentence, so nothing tells that it exists
  assert.deepEqual(evaluateCoupon({ ...unscoped, active: false }, ctx), { ok: false, reason: "invalid" });
});

test("L28 r30: gift codes have no lists and stay exactly as they were", () => {
  for (const discount_type of ["plan_upgrade", "points_grant", "library_days", "bundle_grant"]) {
    const gift = { ...unscoped, discount_type, plan_granted: "lawyer-pro", metadata: { grant_billing: "monthly" } };
    assert.equal(grantCodeOpen(gift, facts), true);
    assert.equal(couponCodeDestination(gift, facts).kind, "activate");
    assert.deepEqual(productScopeWrite(discount_type, { status: "disabled" }, gift), { ok: true });
  }
});

test("L28 r30: an older code can be stopped or re-dated without choosing products; its rule is never emptied", () => {
  for (const prior of [byKind, byItem, unscoped]) {
    for (const body of [{ active: false, status: "disabled" }, { expiresAt: "2031-05-01" }, { purpose: "تمديد" }]) {
      assert.deepEqual(productScopeWrite("percentage", body, { ...prior }), { ok: true });
    }
    // one code at a time, by the admin's own choice
    const mapped = productScopeWrite("percentage", { allowedItems: ["lib-m1"] }, { ...prior });
    assert.ok(mapped.ok && mapped.products?.join() === "lib-m1");
  }
  assert.deepEqual(productScopeWrite("percentage", { excludedKinds: ["topup", "library"] }, { ...byKind }), { ok: true });
  for (const body of [{ excludedKinds: ["topup"] }, { excludedKinds: [] }]) {
    assert.deepEqual(productScopeWrite("percentage", body, { ...byKind }), { ok: false, error: PICK_PRODUCTS_AR });
  }
  assert.deepEqual(productScopeWrite("percentage", { excludedItems: [] }, { ...byItem }), { ok: false, error: PICK_PRODUCTS_AR });
  assert.deepEqual(productScopeWrite("percentage", { excludedKinds: ["topup"] }, { ...byItem }), { ok: true }, "the item rule is still there");
});

test("L28 r30: the save of an untouched older code sends no list", () => {
  const shown = { code: "OLD", couponType: "discount", value: 10, excludedKinds: ["topup", "plan"], excludedItems: [], allowedItems: undefined, updatedAt: "t" };
  assert.deepEqual(couponPatchRequest(shown as never, { ...shown, value: 12 } as never), { value: 12, expectedUpdatedAt: "t" });
});

test("L30 r30: the refusal names every covered product and says the code is not used up", () => {
  const of = (...ids: string[]) => scopeLabelAr(couponProducts.filter((p) => ids.includes(p.id)), false);
  assert.equal(of("lib-m1"), "المكتبة القانونية — شهري");
  const libs = couponProducts.filter((p) => p.kind === "library");
  assert.equal(scopeLabelAr(libs, false), "كل مدد المكتبة القانونية");
  assert.equal(scopeLabelAr(couponProducts, true), "كل الباقات، كل مدد المكتبة القانونية، الخدمات الفردية");
  // four products used to answer «المنتجات المحددة للكود», which names nothing
  const four = ["lawyer-pro", "ind-ai", "lib-m1", "lib-annual"];
  const reply = discountNotForItemReply({ ...row, metadata: { allowed_items: four } }, "plan");
  for (const id of four) assert.ok(reply.error.includes(couponProducts.find((p) => p.id === id)!.labelAr), id);
  assert.match(reply.error, /لم يُستهلك الكود/);
  // an older code, or one with neither list: no list to name, and still «not used up»
  for (const old of [byItem, unscoped]) {
    const r = discountNotForItemReply(old, "library");
    assert.equal(r.error, COUPON_NOT_FOR_ITEM_AR);
    assert.match(r.error, /لم يُستهلك/);
  }
});

test("L28 r30: the admin page has no switch, marks the older codes, and converts one code at a time", () => {
  const page = readFileSync(new URL("../../app/dashboard/admin/subscriptions/coupons/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(readFileSync(new URL("./couponProducts.ts", import.meta.url), "utf8"), /process\.env/);
  assert.doesNotMatch(page, /productPickerEnabled/);
  assert.match(page, /كود قديم بقاعدة الاستثناء/);
  assert.match(page, /لا يُقبل عند الدفع/);
  assert.match(page, /اختيار المنتجات/);
  assert.doesNotMatch(page, /تحويل الكل|حوّل الكل/);
});
