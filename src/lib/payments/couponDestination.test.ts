/**
 * couponDestination.test.ts — L-31 owner update (11 Dec): where a code given at
 * sign-up with no plan goes once the account exists (/redeem). The decision is
 * the existing rules' (evaluateCoupon, grantCodeOpen, trialWrongPlaceReply);
 * nothing here writes or spends a code.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/payments/couponDestination.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  CODE_FOR_NOTHING_HERE_AR,
  CODE_INVALID_AR,
  campaignCodeDestination,
  couponCodeDestination,
  type CodeDestination,
  type DestinationFacts,
} from "./couponDestination.ts";
import { COUPON_INVALID_AR, type CouponRow } from "./couponRules.ts";
import { PAYABLE_ITEMS, buyerAllowed } from "./catalog.ts";
import { LIBRARY_TRIAL_ACTIVATE_HREF, LIBRARY_TRIAL_COUPON, LIBRARY_TRIAL_PLAN } from "../campaigns/libraryTrialOffer.ts";
import { carriedNext } from "../auth/signupNext.ts";

// Far from any launch price, so the book's listed prices are the charged ones.
const NOW = new Date("2031-03-01T09:00:00Z");

function row(over: Partial<CouponRow> & { plan_granted?: unknown } = {}): CouponRow & { plan_granted?: unknown } {
  return {
    id: "c-1",
    code: "ABC1",
    discount_type: "percentage",
    discount_value: 10,
    min_order_amount: 0,
    eligible_user_types: null,
    max_uses: null,
    used_count: 0,
    valid_from: null,
    valid_until: null,
    active: true,
    max_discount_pct: 25,
    excluded_kinds: ["topup", "service"],
    metadata: null,
    ...over,
  };
}

const lawyer: DestinationFacts = { userType: "lawyer", now: NOW, alreadyUsed: false, hasEarlierPaidOrder: false };

const libraryIds = Object.values(PAYABLE_ITEMS)
  .filter((i) => i.onSale && i.kind === "library" && buyerAllowed(i, "lawyer"))
  .map((i) => i.id);

test("a campaign's code goes to its own activation — LAWYER30's is the offer link exactly", () => {
  const d = campaignCodeDestination({ coupon_code: LIBRARY_TRIAL_COUPON, plan_ref: LIBRARY_TRIAL_PLAN });
  assert.deepEqual(d, { kind: "go", href: LIBRARY_TRIAL_ACTIVATE_HREF });
});

test("a grant code (free plan, points, library days, days + points) goes to its activation — on a click, never on arrival", () => {
  for (const type of ["points_grant", "library_days", "bundle_grant"]) {
    const d = couponCodeDestination(row({ discount_type: type, discount_value: 0 }), lawyer);
    assert.equal(d.kind, "activate", type);
    assert.equal((d as Extract<CodeDestination, { kind: "activate" }>).code, "ABC1");
    assert.ok((d as Extract<CodeDestination, { kind: "activate" }>).whatAr.length > 0);
  }
  const plan = couponCodeDestination(
    row({ discount_type: "plan_upgrade", discount_value: 0, plan_granted: "lawyer-pro", metadata: { grant_billing: "quarterly" } }),
    lawyer,
  );
  assert.equal(plan.kind, "activate");
  assert.match((plan as Extract<CodeDestination, { kind: "activate" }>).whatAr, new RegExp(PAYABLE_ITEMS["lawyer-pro"].labelAr));
  // a closed grant code: the one «invalid» sentence (never which codes exist)
  assert.deepEqual(couponCodeDestination(row({ discount_type: "points_grant", active: false }), lawyer), { kind: "refused", messageAr: CODE_INVALID_AR });
  assert.deepEqual(couponCodeDestination(row({ discount_type: "points_grant", eligible_user_types: ["client"] }), lawyer), {
    kind: "refused",
    messageAr: CODE_INVALID_AR,
  });
});

test("a discount code for several of the buyer's products: what it is, and those products to pick from", () => {
  const d = couponCodeDestination(row({ excluded_kinds: ["plan", "service"] }), lawyer);
  assert.equal(d.kind, "pick");
  const pick = d as Extract<CodeDestination, { kind: "pick" }>;
  assert.equal(pick.code, "ABC1");
  assert.match(pick.whatAr, /كود خصم ١٠٪/);
  assert.match(pick.whatAr, /المكتبة/);
  assert.ok(pick.options.length >= 2);
  for (const o of pick.options) {
    assert.ok(libraryIds.includes(o.itemId), o.itemId);
    assert.equal(o.href, `/checkout?item=${o.itemId}&billing=${o.billing}&coupon=ABC1`, "the code rides on, filled in");
    assert.equal(carriedNext(o.href), o.href);
    assert.match(o.priceAr, /ر\.س/, "the listed price, from the book");
  }
  // the whole (no kind excluded): plans too, never a top-up or the founder membership
  const all = couponCodeDestination(row(), lawyer) as Extract<CodeDestination, { kind: "pick" }>;
  assert.equal(all.kind, "pick");
  for (const o of all.options) {
    const item = PAYABLE_ITEMS[o.itemId];
    assert.ok(item.kind === "plan" || item.kind === "library", o.itemId);
    assert.ok(buyerAllowed(item, "lawyer"), o.itemId);
  }
  // a fixed amount is named as the row gives it
  assert.match((couponCodeDestination(row({ discount_type: "fixed", discount_value: 50 }), lawyer) as Extract<CodeDestination, { kind: "pick" }>).whatAr, /بقيمة ٥٠ ر\.س/);
});

test("a discount code that leaves one product: its checkout, with the code", () => {
  const only = "lib-q1";
  const d = couponCodeDestination(
    row({ excluded_kinds: ["plan", "service"], metadata: { excluded_items: libraryIds.filter((id) => id !== only) } }),
    lawyer,
  );
  assert.deepEqual(d, { kind: "go", href: `/checkout?item=${only}&billing=once&coupon=ABC1` });
});

test("a discount code that cannot be used: the same sentences checkout gives, nothing named, nothing spent", () => {
  assert.deepEqual(couponCodeDestination(null, lawyer), { kind: "refused", messageAr: CODE_INVALID_AR });
  assert.deepEqual(couponCodeDestination(row({ active: false }), lawyer), { kind: "refused", messageAr: CODE_INVALID_AR });
  assert.deepEqual(couponCodeDestination(row({ valid_until: "2030-01-01T00:00:00Z" }), lawyer), { kind: "refused", messageAr: CODE_INVALID_AR });
  assert.deepEqual(couponCodeDestination(row({ eligible_user_types: ["client"] }), lawyer), { kind: "refused", messageAr: CODE_INVALID_AR });
  assert.deepEqual(couponCodeDestination(row(), { ...lawyer, alreadyUsed: true }), { kind: "refused", messageAr: CODE_INVALID_AR });
  assert.deepEqual(couponCodeDestination(row({ metadata: { first_paid_order_only: true } }), { ...lawyer, hasEarlierPaidOrder: true }), {
    kind: "refused",
    messageAr: CODE_INVALID_AR,
  });
  assert.deepEqual(couponCodeDestination(row({ discount_type: "mystery" }), lawyer), { kind: "refused", messageAr: CODE_INVALID_AR });
  // a good code for nothing this account buys: said, with the plans page
  const none = couponCodeDestination(row({ excluded_kinds: ["plan", "library", "service"] }), lawyer);
  assert.deepEqual(none, { kind: "refused", messageAr: CODE_FOR_NOTHING_HERE_AR, href: "/pricing", hrefLabel: "اذهب إلى الباقات" });
});

test("the module only decides: no read, no write, no spend, and no code named", () => {
  const src = readFileSync(join(process.cwd(), "src/lib/payments/couponDestination.ts"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(src, /fetch\(|\.from\(|\.insert\(|\.update\(|\.rpc\(|\.spend\(/);
  assert.doesNotMatch(src, /LAWYER30/i);
});

test("merge review M-8: /redeem's «invalid» sentence fits a gift code too (no «كود الخصم»)", () => {
  assert.equal(CODE_INVALID_AR, "الكود غير صالح أو منتهي الصلاحية.");
  assert.doesNotMatch(CODE_INVALID_AR, /الخصم/);
  assert.notEqual(CODE_INVALID_AR, COUPON_INVALID_AR);
  const page = readFileSync(join(process.cwd(), "src/app/redeem/page.tsx"), "utf8");
  assert.match(page, /if \(!code\) return <Notice title=\{CODE_INVALID_AR\} \/>;/);
  assert.doesNotMatch(page, /COUPON_INVALID_AR/);
});
