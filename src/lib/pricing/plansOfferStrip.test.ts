/**
 * L-31 (أ) / L-33 / L-35: the gold offer strip at the top of the plans step,
 * and (L-31 phase «بعد الدخول», the individual) the plans on a Google
 * sign-up's last onboarding step.
 *
 *   - A live offer comes from the server only (its audience, window and end
 *     date are the server's); a proposed one (owner L-35: «عروض المؤسس
 *     المقترحة … بإطار ذهبي متقطع حتى يعتمدها المالك») never carries a link or
 *     a price.
 *   - Advocates have their own campaigns. Firms have no active strip.
 *   - «استخدم العرض» picks the offer's plan in place when this category sells it.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { PLANS_OFFER_STRIP, offerChoiceFor, stripShown } from "./plansOfferStrip.ts";
import { onboardingPlansCategory, nextForChoice, choiceName, lawyer30Choice } from "./plansStep.ts";

// Owner v9 (16 Dec 2026, file 10): the client founder plan is on sale — the
// «قريباً» preview line gives way to the live plan (its sale state and seats
// are the server's: GET /api/v1/campaigns/founder-plans).
test("the individual's strip: live offers on, and the client founder plan live — no «قريباً» preview any more", () => {
  const s = PLANS_OFFER_STRIP.individual;
  assert.equal(s.live, true);
  assert.equal(s.proposed.length, 0);
  assert.equal(s.founderPlan, "client-founder-2026");
  assert.equal(stripShown("individual"), true);
  for (const c of ["lawyer", "firm", "ngo", "government", "provider", "consultant"] as const) {
    assert.equal(PLANS_OFFER_STRIP[c].founderPlan, undefined, `${c}: no client founder line`);
  }
});

test("a proposed offer never carries a link, a price or a button", () => {
  for (const cfg of Object.values(PLANS_OFFER_STRIP)) {
    for (const p of cfg.proposed) {
      assert.deepEqual(Object.keys(p).sort(), ["id", "lineAr", "lineEn", "titleAr", "titleEn"]);
      assert.doesNotMatch(`${p.titleAr} ${p.lineAr}`, /[0-9٠-٩]|ر\.س|https?:|\//, "no figure, currency or link");
    }
  }
});

test("only advocates get the dedicated campaign strip, neither provider gets guest campaigns", () => {
  for (const c of ["lawyer", "firm"] as const) {
    assert.equal(PLANS_OFFER_STRIP[c].live, false);
    assert.equal(PLANS_OFFER_STRIP[c].proposed.length, 0);
    assert.equal(stripShown(c), c === "lawyer");
  }
});

test("«استخدم العرض» picks the offer's plan in place when the category sells it, the code kept", () => {
  assert.deepEqual(offerChoiceFor("individual", { planRef: "ind-ai" }, "ABC1"), {
    card: "smart",
    option: { itemId: "ind-ai", billing: "yearly" },
    coupon: "ABC1",
  });
  assert.deepEqual(offerChoiceFor("individual", { planRef: "topup-250" }, null)?.option, { itemId: "topup-250", billing: "once" });
  assert.equal(offerChoiceFor("individual", { planRef: "topup-250" }, null)?.card, "points");
});

test("an offer about no plan, or one the category does not sell, opens its own page instead", () => {
  assert.equal(offerChoiceFor("individual", { planRef: null }, null), null);
  assert.equal(offerChoiceFor("individual", { planRef: "lawyer-pro" }, null), null);
  assert.equal(offerChoiceFor("individual", { planRef: "" }, null), null);
});

test("advocate offers select the correct checkout without carrying another code", () => {
  const founder = offerChoiceFor("lawyer", { planRef: "lawyer-founder-2026" }, "ABC1");
  assert.ok(founder);
  assert.equal(founder.coupon, null);
  assert.equal(choiceName("lawyer", founder, "ar"), "باقة المحامي المؤسس");
  assert.equal(nextForChoice("lawyer", founder), "/checkout?item=lawyer-founder-2026&billing=once");
  assert.equal(nextForChoice("lawyer", lawyer30Choice()), "/checkout?item=lib-m1&billing=once&coupon=LAWYER30");
  for (const category of ["firm", "individual"] as const) {
    assert.equal(offerChoiceFor(category, { planRef: "lawyer-founder-2026" }, null), null);
    assert.equal(nextForChoice(category, founder), null);
  }
});

test("only a matching provider claim can open the provider plans, and never over a pending choice", () => {
  for (const [type, role] of [["lawyer", "advocate"], ["firm", "firm"]] as const) {
    assert.equal(onboardingPlansCategory(type, false, false, role), type);
    assert.equal(onboardingPlansCategory(type, true, false, role), null);
    assert.equal(onboardingPlansCategory(type, false, true, role), null);
    assert.equal(onboardingPlansCategory(type, false, false, role === "firm" ? "advocate" : "firm"), null);
  }
});

test("onboarding's last step offers the plans to an individual with nothing waiting", () => {
  assert.equal(onboardingPlansCategory("individual", false, false), "individual");
  assert.equal(onboardingPlansCategory("individual", true, false), null, "a kept choice: «أكمل اختيارك» only");
  assert.equal(onboardingPlansCategory("individual", false, true), null, "a requested plan: its request card only");
  for (const sector of ["ngo", "government"]) {
    assert.equal(onboardingPlansCategory(sector, false, false), sector);
    assert.equal(onboardingPlansCategory(sector, true, false), null);
    assert.equal(onboardingPlansCategory(sector, false, true), null);
  }
  for (const t of ["lawyer", "firm", "corporate", "provider", null, undefined, ""]) {
    assert.equal(onboardingPlansCategory(t, false, false), null, String(t));
  }
});
