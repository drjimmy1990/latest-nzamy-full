/**
 * checkoutActivationSuccess.test.ts — D1 (owner emergency package 2026-12-07):
 * after ANY free activation on /checkout the card is a plain success state —
 * «تم تفعيل الباقة بنجاح», the receipt number, «عرض الإيصال», «دخول المكتبة»
 * (or the dashboard for a plan) — with no price summary, no payment form and
 * no further checkout POST.
 *
 * Live case (DRASHRAF99 on lib-q2, receipt NZ-2026-000006): the grant code was
 * redeemed from the checkout's own code box (onRedeemGrantCode), which showed
 * the green notice but left `phase` as it was — so «متابعة الدفع» stayed live,
 * and the click 3.2 s later POSTed /api/v1/payments/checkout, which created
 * order 7b98d78b and rendered the summary and the Moyasar form. No effect
 * starts a checkout (page.test.ts pins that); the open path was the button.
 *
 * The pure model is executed here; the client component and the server page
 * cannot load under `node --test`, so their wiring is pinned from source.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  ACTIVATION_RECEIPT_LINK_AR,
  ACTIVATION_SUCCESS_TITLE_AR,
  ENTER_LIBRARY_LINK_AR,
  GO_DASHBOARD_LINK_AR,
  activationDestination,
  freeActivationSuccess,
  redeemActivationSuccess,
  trialActivationSuccess,
  type FreeActivationDone,
  type TrialActivationDone,
} from "./checkoutView.ts";

const RED = "0b7c2a7e-1111-4222-8333-944445555666";

const FREE: FreeActivationDone = {
  redemptionId: RED,
  receiptNumber: "NZ-2026-000006",
  itemId: "lib-q2",
  labelAr: "المكتبة القانونية — نصف سنوي",
  billing: "once",
  couponCode: "DRASHRAF99",
  listNet: 379000,
};

test("D1: the success state — the owner's title, the receipt number, «عرض الإيصال», «دخول المكتبة» for a library pass", () => {
  assert.equal(ACTIVATION_SUCCESS_TITLE_AR, "تم تفعيل الباقة بنجاح");
  assert.equal(ACTIVATION_RECEIPT_LINK_AR, "عرض الإيصال");
  assert.equal(ENTER_LIBRARY_LINK_AR, "دخول المكتبة");
  const s = freeActivationSuccess(FREE);
  assert.equal(s.titleAr, ACTIVATION_SUCCESS_TITLE_AR);
  assert.equal(s.receiptNumber, "NZ-2026-000006");
  assert.equal(s.receiptHref, `/dashboard/billing/activation/${RED}`);
  assert.deepEqual(s.destination, { href: "/laws", labelAr: "دخول المكتبة" });
  assert.ok(s.lines.some((l) => l.includes("المكتبة القانونية — نصف سنوي")), "what was activated");
  // nothing in it is a price to pay
  assert.ok(!s.lines.some((l) => /الإجمالي|ادفع/.test(l)));
});

test("D1: a plan goes to the dashboard; the bundle (plan + library) too; an unknown item to billing", () => {
  assert.deepEqual(activationDestination("lawyer-pro"), { href: "/dashboard", labelAr: GO_DASHBOARD_LINK_AR });
  assert.deepEqual(activationDestination("lawyer-bundle"), { href: "/dashboard", labelAr: GO_DASHBOARD_LINK_AR });
  for (const lib of ["lib-m1", "lib-q1", "lib-q2", "lib-annual"]) assert.equal(activationDestination(lib).href, "/laws", lib);
  assert.deepEqual(activationDestination("nope"), { href: "/dashboard/billing", labelAr: "صفحة الاشتراك والفوترة" });
  assert.equal(freeActivationSuccess({ ...FREE, itemId: "lawyer-pro", labelAr: "إدارة المكتب", billing: "yearly" }).destination.href, "/dashboard");
});

test("D1: the LAWYER30 month — same title, its own lines, no receipt (it has none), «دخول المكتبة»", () => {
  const done: TrialActivationDone = {
    redemptionId: RED, labelAr: "المكتبة القانونية — شهري", couponCode: "LAWYER30", trialDays: 30,
    endsAt: "2027-01-06T10:00:00.000Z", listNet: 119900, freeQuestionsLeft: 0, fallbackPoints: 0,
  };
  const s = trialActivationSuccess(done);
  assert.equal(s.titleAr, ACTIVATION_SUCCESS_TITLE_AR);
  assert.equal(s.receiptNumber, null);
  assert.equal(s.receiptHref, null);
  assert.deepEqual(s.destination, { href: "/laws", labelAr: ENTER_LIBRARY_LINK_AR });
  assert.ok(s.lines.length >= 2);
});

test("D1: a code redeemed from the checkout's box — terminal for what grants an item, not for points or a discount code", () => {
  const plan = redeemActivationSuccess(
    { kind: "plan", code: "DRASHRAF99", itemId: "lib-q2", labelAr: FREE.labelAr, billing: "once", receiptNumber: "NZ-2026-000006", redemptionId: RED },
    "فُعّلت باقة «المكتبة القانونية — نصف سنوي» مجاناً — رقم الإيصال NZ-2026-000006.",
  );
  assert.ok(plan);
  assert.equal(plan.titleAr, ACTIVATION_SUCCESS_TITLE_AR);
  assert.equal(plan.receiptNumber, "NZ-2026-000006");
  assert.equal(plan.receiptHref, `/dashboard/billing/activation/${RED}`);
  assert.equal(plan.destination.href, "/laws");
  for (const kind of ["library_days", "bundle"]) {
    const s = redeemActivationSuccess({ kind, code: "X", days: 30, receiptNumber: "NZ-2026-000007", redemptionId: RED, endsAt: "2027-01-01T00:00:00Z" }, "…");
    assert.equal(s?.destination.href, "/laws", kind);
    assert.equal(s?.receiptNumber, "NZ-2026-000007", kind);
  }
  assert.equal(redeemActivationSuccess({ kind: "library_trial", code: "LAWYER30", days: 30, endsAt: "2027-01-01T00:00:00Z" }, "…")?.receiptHref, null);
  // points add to the balance — the item is still to be bought, so the form stays
  assert.equal(redeemActivationSuccess({ kind: "points", code: "P", points: 500, receiptNumber: "NZ-1", redemptionId: RED }, "…"), null);
  assert.equal(redeemActivationSuccess({ kind: "discount", code: "D" }, "…"), null);
  assert.equal(redeemActivationSuccess(null, "…"), null);
  // a receipt id that is not a uuid is never linked
  assert.equal(redeemActivationSuccess({ kind: "plan", itemId: "lib-q2", labelAr: "x", receiptNumber: "NZ-1", redemptionId: "../x" }, "…")?.receiptHref, null);
});

// ── wiring (source pins) ─────────────────────────────────────────────────────

function codeOnly(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
}
const root = join(import.meta.dirname, "..", "..");
const form = codeOnly(readFileSync(join(root, "components", "payments", "MoyasarCheckout.tsx"), "utf8"));
const page = codeOnly(readFileSync(join(root, "app", "checkout", "page.tsx"), "utf8"));

test("D1 wiring: a redeem that granted the item ends the checkout — the held checkout dropped, the terminal phase set", () => {
  const fn = form.slice(form.indexOf("async function onRedeemGrantCode"), form.indexOf("const ready ="));
  assert.ok(fn.length > 0);
  assert.match(fn, /if \(result\.success\) \{[\s\S]*?finishActivated\(result\.success\);/);
  const finish = form.slice(form.indexOf("function finishActivated"), form.indexOf("async function onStart"));
  assert.match(finish, /activated\.current = true;/);
  assert.match(finish, /current\.current = null;/);
  assert.match(finish, /setPhase\(\{ kind: "done", success \}\);/);
  // the three 0 SAR answers of checkout itself take the same state
  assert.match(form, /if \("free" in result\) \{\s*finishActivated\(freeActivationSuccess\(result\.free\)\);/);
  assert.match(form, /if \("trial" in result\) \{\s*finishActivated\(trialActivationSuccess\(result\.trial\)\);/);
});

test("D1 wiring: once activated, no checkout POST and no intent — onStart and the intent refresh both stop", () => {
  assert.match(form, /async function onStart\(\) \{\s*if \(activated\.current( \|\| refusedAr)?\) return;/);
  assert.match(form, /async function initiate\(\): Promise<CheckoutResponse \| null> \{\s*if \(activated\.current\) return null;/);
});

test("D1 wiring: the done state renders the success card only — no summary, no form, no button", () => {
  const at = form.indexOf('if (phase.kind === "done")');
  assert.ok(at > -1);
  const block = form.slice(at, form.indexOf("if (phase.kind ===", at + 10));
  assert.match(block, /success\.titleAr/);
  assert.match(block, /success\.receiptNumber/);
  assert.match(block, /ACTIVATION_RECEIPT_LINK_AR/);
  assert.match(block, /success\.destination\.href/);
  for (const absent of ["الإجمالي المستحق", "mysr-form", "onStart", "couponBox", "ready.quote"]) assert.ok(!block.includes(absent), absent);
  // it comes before the idle and ready branches, so neither can render after an activation
  assert.ok(at < form.indexOf("if (!ready) {"));
  // the old separate cards are gone
  assert.ok(!form.includes('phase.kind === "activated"'));
  assert.ok(!form.includes('phase.kind === "trial"'));
});

test("D1 wiring: the page hides its listed price and the payment consent line once activated", () => {
  assert.match(page, /<CheckoutActivationProvider>/);
  const price = page.indexOf("formatHalalas(listed)");
  const consent = page.indexOf("بإتمام الدفع");
  for (const at of [price, consent]) {
    const before = page.lastIndexOf("<HideWhenActivated", at);
    const closed = page.lastIndexOf("</HideWhenActivated>", at);
    assert.ok(before > -1 && before > closed, "inside a HideWhenActivated");
  }
  assert.match(form, /useCheckoutActivation\(\)/);
});

test("D2/D3 wiring: the form keeps the server's links — already_entitled is final, already_redeemed shows the receipt", () => {
  assert.match(form, /code === ALREADY_ENTITLED_CODE/);
  assert.match(form, /entitled: true/);
  // the error card offers no «حاول مرة أخرى» for it
  assert.match(form, /phase\.audience \|\| phase\.entitled \?/);
  // the preview's and the redeem's href / hrefLabel reach the screen
  assert.match(form, /couponLink/);
  assert.match(form, /safeLink\(/);
});

// ── review fix pass (I3, m1, m2) ─────────────────────────────────────────────

/** The body of a function in the form, from its header to the next marker. */
const fnBody = (start: string, end: string) => {
  const at = form.indexOf(start);
  assert.ok(at > -1, start);
  return form.slice(at, form.indexOf(end, at + start.length));
};

test("review I3: a late reply never leaves the success state — every await in the form re-checks the activation", () => {
  // onStart: the POST's answer (200 → ready, 409 → error) is dropped once activated meanwhile
  const start = fnBody("async function onStart()", "function dropHeldCheckout");
  assert.match(start, /await startCheckout\([^)]*\);\s*if \(activated\.current\) return;/);
  // the code box's redeem and preview: the same after their await
  const redeem = fnBody("async function onRedeemGrantCode()", "const ready =");
  // L-30: the page's item and billing ride along (couponWrongPlace.test.ts)
  assert.match(redeem, /await redeemCode\(grantCode, itemId, billing\);\s*if \(activated\.current\) return;/);
  const apply = fnBody("async function onApplyCoupon(", "function onRemoveCoupon");
  assert.match(apply, /await checkCoupon\(code, itemId, billing\);\s*if \(activated\.current\) return;/);
  // the intent refresh after its await, and a late Moyasar failure (idle) after an activation
  const init = fnBody("async function initiate()", "function needNewCheckout");
  assert.match(init, /await startCheckout\([^)]*\);\s*if \(captchaRequired\) spent\.spend\(\);\s*if \(activated\.current\) return null;/);
  assert.match(form, /function needNewCheckout\(reported: unknown\) \{\s*if \(activated\.current\) return;/);
});

test("review I3: «متابعة الدفع» and «تفعيل الكود» lock each other while the other's request runs", () => {
  // the redeem in flight: a ref the start reads (state would be stale inside the click)
  assert.match(form, /const redeemInFlight = useRef\(false\);/);
  const start = fnBody("async function onStart()", "function dropHeldCheckout");
  assert.match(start, /if \(inFlight\.current \|\| redeemInFlight\.current \|\| current\.current\) return;/);
  const redeem = fnBody("async function onRedeemGrantCode()", "const ready =");
  assert.match(redeem, /if \(!grantCode \|\| couponChecking \|\| inFlight\.current \|\| activated\.current\) return;/);
  assert.match(redeem, /redeemInFlight\.current = true;/);
  assert.match(redeem, /finally \{[\s\S]*?redeemInFlight\.current = false;/);
  // and the buttons say so
  assert.match(form, /onClick=\{onRedeemGrantCode\}\s*disabled=\{couponChecking \|\| phase\.kind === "starting"\}/);
  assert.match(form, /onClick=\{onStart\}\s*disabled=\{phase\.kind === "starting" \|\| couponChecking \|\|/);
});

test("review m2: an intent refresh answered already_entitled shows that answer and its destination, not «انتهت مهلة جلسة الدفع»", () => {
  const init = fnBody("async function initiate()", "function needNewCheckout");
  assert.match(
    init,
    /if \(!fresh\.ok\) \{\s*if \(fresh\.entitled\) \{\s*current\.current = null;\s*initialised\.current = false;\s*setPhase\(\{ kind: "error", message: fresh\.message, audience: false, entitled: true, link: fresh\.link \?\? null \}\);\s*return null;\s*\}/,
  );
});

test("review m1: a plan refused after the refresh (a higher plan just granted) keeps the success card — no full-page notice", () => {
  // the page no longer swaps the whole section (and the form with its state) for a notice
  assert.ok(!/return <Notice title=\{held\.error\} \/>/.test(page), "no early return on the held-plan refusal");
  assert.match(page, /if \(held\?\.kind === "refused"\) upgradeRefusal = held\.error;/);
  assert.match(page, /refusedAr=\{upgradeRefusal\}/);
  // the price and the consent line are not shown with a refusal
  assert.equal((page.match(/<HideWhenActivated hidden=\{upgradeRefusal !== null\}>/g) ?? []).length, 2);
  // nor the offers (owner register 14 item 20: only where checkout is open), in the same slot so the form keeps its state
  assert.match(page, /\{upgradeRefusal === null \? <OffersList variant="checkout" itemId=\{parsed\.itemId\} \/> : null\}/);
  // the form: the success card first, then the refusal, before anything that pays
  const done = form.indexOf('if (phase.kind === "done")');
  const refused = form.indexOf("if (refusedAr) {");
  assert.ok(done > -1 && refused > done, "done before the refusal");
  assert.ok(refused < form.indexOf('if (phase.kind === "error")') && refused < form.indexOf("if (!ready) {"));
  const start = fnBody("async function onStart()", "function dropHeldCheckout");
  assert.match(start, /if \(activated\.current \|\| refusedAr\) return;/);
});
