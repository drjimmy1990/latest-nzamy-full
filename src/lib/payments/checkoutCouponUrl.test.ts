/**
 * checkoutCouponUrl.test.ts — the code box's code in the /checkout address
 * (owner package v3 12-11, §8 rows 1–2; the owner's live test, cases أ and ب):
 *   أ — a code typed and applied by hand was lost on refresh: it lived in the
 *       form's state only;
 *   ب — a code removed on purpose came back on refresh from `&coupon=`.
 * The address now holds the applied code (a refresh previews it again, and
 * the server checks it again) and loses it when it is removed or used.
 *
 * The logic is pure (checkoutCouponUrl.ts) and tested here; the wiring in
 * MoyasarCheckout is pinned from source. The click-through itself (apply →
 * refresh, remove → refresh, back) is a hand check on the live site.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/payments/checkoutCouponUrl.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { checkoutHrefWithCoupon, pageCouponToPreview } from "./checkoutCouponUrl.ts";

const SRC = join(import.meta.dirname, "..", "..");
const read = (...p: string[]) => readFileSync(join(SRC, ...p), "utf8").replace(/\r\n/g, "\n");
const codeOnly = (s: string) =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");

// ── the address ─────────────────────────────────────────────────────────────

test("v3 §8.1: an applied code is written to `coupon=`, the item and billing kept", () => {
  assert.equal(
    checkoutHrefWithCoupon("/checkout?item=lib-m1&billing=once", "TESTCODE1"),
    "/checkout?item=lib-m1&billing=once&coupon=TESTCODE1",
  );
  // a different code replaces the one there (never two)
  assert.equal(
    checkoutHrefWithCoupon("/checkout?item=lib-m1&billing=once&coupon=OLDCODE", "NEWCODE"),
    "/checkout?item=lib-m1&billing=once&coupon=NEWCODE",
  );
  // the code as the page reads it (normalizeCouponCode): trimmed, upper-case
  assert.equal(checkoutHrefWithCoupon("/checkout?item=lawyer-pro&billing=yearly", " testcode1 "), "/checkout?item=lawyer-pro&billing=yearly&coupon=TESTCODE1");
  // a full href works too, and the hash stays
  assert.equal(
    checkoutHrefWithCoupon("https://nezamy.sa/checkout?item=lib-m1&billing=once#pay", "TESTCODE1"),
    "/checkout?item=lib-m1&billing=once&coupon=TESTCODE1#pay",
  );
});

test("v3 §8.2: a removed (or used) code leaves the address; nothing else changes", () => {
  assert.equal(checkoutHrefWithCoupon("/checkout?item=lib-m1&billing=once&coupon=TESTCODE1", null), "/checkout?item=lib-m1&billing=once");
  assert.equal(checkoutHrefWithCoupon("/checkout?item=lib-m1&coupon=TESTCODE1&billing=once", null), "/checkout?item=lib-m1&billing=once");
  // an empty `coupon=` goes too
  assert.equal(checkoutHrefWithCoupon("/checkout?item=lib-m1&billing=once&coupon=", null), "/checkout?item=lib-m1&billing=once");
});

test("no address write when nothing changes, off /checkout, or for a code the page would not read", () => {
  // already there / already absent → null (no needless navigation)
  assert.equal(checkoutHrefWithCoupon("/checkout?item=lib-m1&billing=once&coupon=TESTCODE1", "TESTCODE1"), null);
  assert.equal(checkoutHrefWithCoupon("/checkout?item=lib-m1&billing=once", null), null);
  // the top-up modal mounts the same form on other pages: their address is never touched
  assert.equal(checkoutHrefWithCoupon("/dashboard/billing?tab=points", "TESTCODE1"), null);
  assert.equal(checkoutHrefWithCoupon("/dashboard/billing?coupon=TESTCODE1", null), null);
  // a value normalizeCouponCode refuses is never written
  assert.equal(checkoutHrefWithCoupon("/checkout?item=lib-m1&billing=once", "x"), null);
  assert.equal(checkoutHrefWithCoupon("/checkout?item=lib-m1&billing=once", "BAD CODE"), null);
});

// ── which page code the form previews ───────────────────────────────────────

const base = { pageCoupon: null, lastPageCoupon: null, appliedCode: null, activated: false };

test("the page's `coupon=` is previewed on arrival (the one-click links: LAWYER30's, the plans screen's)", () => {
  assert.equal(pageCouponToPreview({ ...base, pageCoupon: "TESTCODE1" }), "TESTCODE1");
  // React's StrictMode runs the effect twice: the second run sees the same page code
  assert.equal(pageCouponToPreview({ ...base, pageCoupon: "TESTCODE1", lastPageCoupon: "TESTCODE1" }), null);
});

test("the form's own address writes bring nothing to preview: the applied code, or none", () => {
  // applied by hand → written → the page answers with the same code
  assert.equal(pageCouponToPreview({ ...base, pageCoupon: "TESTCODE1", appliedCode: "TESTCODE1" }), null);
  assert.equal(pageCouponToPreview({ ...base, pageCoupon: "TESTCODE1", appliedCode: "testcode1" }), null, "compared as the page reads it");
  // removed → the page answers with no code
  assert.equal(pageCouponToPreview({ ...base, pageCoupon: null, lastPageCoupon: "TESTCODE1" }), null);
});

test("a link to the same item with a DIFFERENT code is still previewed (what the L-23 key guarded)", () => {
  assert.equal(pageCouponToPreview({ ...base, pageCoupon: "OTHERCODE", lastPageCoupon: "TESTCODE1", appliedCode: "TESTCODE1" }), "OTHERCODE");
  assert.equal(pageCouponToPreview({ ...base, pageCoupon: "TESTCODE1", lastPageCoupon: null, appliedCode: null }), "TESTCODE1", "a code removed earlier, brought again by a link");
});

test("never after a free activation ended the checkout", () => {
  assert.equal(pageCouponToPreview({ ...base, pageCoupon: "TESTCODE1", activated: true }), null);
});

// ── the wiring (source) ─────────────────────────────────────────────────────

const form = codeOnly(read("components", "payments", "MoyasarCheckout.tsx"));
const page = codeOnly(read("app", "checkout", "page.tsx"));
const fnBody = (start: string, end: string) => {
  const at = form.indexOf(start);
  assert.ok(at > -1, start);
  return form.slice(at, form.indexOf(end, at + start.length));
};

test("wiring: the address is written with router.replace (same history entry, no scroll), through checkoutHrefWithCoupon", () => {
  assert.match(form, /import \{ checkoutHrefWithCoupon, pageCouponToPreview \} from "@\/lib\/payments\/checkoutCouponUrl";/);
  const keep = fnBody("function keepCouponInUrl(", "async function onApplyCoupon(");
  assert.match(keep, /checkoutHrefWithCoupon\(`\$\{window\.location\.pathname\}\$\{window\.location\.search\}\$\{window\.location\.hash\}`, code\)/);
  assert.match(keep, /if \(href\) router\.replace\(href, \{ scroll: false \}\);/);
  assert.doesNotMatch(keep, /router\.push|window\.location\.(assign|replace)|history\.pushState/);
});

test("wiring §8.1: only an ACCEPTED preview writes its code; a refusal leaves the address alone", () => {
  const apply = fnBody("async function onApplyCoupon(", "function onRemoveCoupon");
  const refused = apply.slice(apply.indexOf("if (!checked.ok) {"), apply.indexOf("setGrantCode(null);\n      setCouponPricingHref(null);"));
  assert.ok(refused.length > 0);
  assert.doesNotMatch(refused, /keepCouponInUrl/);
  assert.match(apply, /setCoupon\(checked\.preview\);[\s\S]*?keepCouponInUrl\(checked\.preview\.code\);/);
  assert.equal([...apply.matchAll(/keepCouponInUrl\(/g)].length, 1);
});

test("wiring §8.2: removing the code takes it out of the address too", () => {
  const remove = fnBody("function onRemoveCoupon(", "async function onRedeemGrantCode(");
  assert.match(remove, /setCoupon\(null\);[\s\S]*?keepCouponInUrl\(null\);/);
  // not while a checkout starts (the early return stays first)
  assert.ok(remove.indexOf('if (phase.kind === "starting") return;') < remove.indexOf("keepCouponInUrl(null);"));
});

test("v3 §8.1 + §8.2 both directions: apply → refresh keeps it; remove → refresh keeps it off", () => {
  // apply: the address gains the code; a reload mounts a fresh form (no last page code, nothing applied) and previews it
  const applied = checkoutHrefWithCoupon("/checkout?item=lib-q2&billing=semiannual", "testcode10");
  assert.equal(applied, "/checkout?item=lib-q2&billing=semiannual&coupon=TESTCODE10");
  const afterApplyReload = new URL(applied!, "https://nezamy.sa").searchParams.get("coupon");
  assert.equal(pageCouponToPreview({ ...base, pageCoupon: afterApplyReload }), "TESTCODE10");
  // remove: the address loses it; the same render and a later reload preview nothing
  const removed = checkoutHrefWithCoupon(applied!, null);
  assert.equal(removed, "/checkout?item=lib-q2&billing=semiannual");
  const afterRemove = new URL(removed!, "https://nezamy.sa").searchParams.get("coupon");
  assert.equal(pageCouponToPreview({ ...base, pageCoupon: afterRemove, lastPageCoupon: "TESTCODE10" }), null);
  assert.equal(pageCouponToPreview({ ...base, pageCoupon: afterRemove }), null);
});

test("wiring: a free activation takes the used code out of the address (a reload never offers it again)", () => {
  const finish = fnBody("function finishActivated(", "async function onStart");
  assert.match(finish, /keepCouponInUrl\(null\);\s*router\.refresh\(\);/);
});

test("wiring: the arrival effect previews only what pageCouponToPreview names, and never starts or redeems", () => {
  const effect = fnBody("const lastPageCoupon = useRef<string | null>(null);", "const [redeemed, setRedeemed]");
  assert.match(effect, /pageCouponToPreview\(\{[\s\S]*?pageCoupon: couponsEnabled \? initialCoupon : null,[\s\S]*?lastPageCoupon: lastPageCoupon\.current,[\s\S]*?appliedCode: coupon\?\.code \?\? null,[\s\S]*?activated: activated\.current,[\s\S]*?\}\)/);
  assert.match(effect, /lastPageCoupon\.current = initialCoupon;/);
  assert.match(effect, /void onApplyCoupon\(code\);/);
  assert.match(effect, /\}, \[couponsEnabled, initialCoupon\]\);/);
  assert.doesNotMatch(effect, /onStart|startCheckout|redeemCode|onRedeemGrantCode/);
});

test("wiring: /checkout keys the form on the item and billing only, so its own address write never remounts it", () => {
  // release 30 (track B): + the seat count the page priced (a new count is a new price); the form never writes it
  assert.match(page, /<MoyasarCheckout\s+key=\{`\$\{parsed\.itemId\}\|\$\{parsed\.billing\}\|\$\{seatCount \?\? ""\}\|\$\{renewSeatId \?\? ""\}`\}/);
  assert.match(page, /initialCoupon=\{couponFieldShown\(item, couponsReady\) \? initialCoupon : null\}/);
});
