/**
 * topupOffers.test.ts — release 29 track B, B3 (owner v9, 16 Dec 2026): what
 * every screen says about a point pack comes from the live settings — «٣٠٠ نقطة
 * (منها ٥٠ نقطة مكافأة)» and «+٥٠ نقطة مكافأة» — and nothing promises a bonus
 * or a discount while the setting is 0 or has not answered.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/payments/topupOffers.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  annualOfferLines,
  anyTopupBonus,
  offerBonusPill,
  offerLabelAr,
  offerPointsText,
  parseTopupOffers,
  type TopupOffers,
} from "./topupOffers.ts";
import { individualTopupButtons, indAiYearlyFrom } from "./individualTopup.ts";
import { optionLabel } from "../pricing/plansStep.ts";
import { PRICE_BOOK } from "../pricing/priceBook.ts";
import { invoiceShell } from "./receiptShellView.ts";
import { receiptView, type BillingOrder } from "./billingView.ts";
import { orderDiscountFromMetadata } from "./orderDiscount.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const OFFERS: TopupOffers = {
  bonus: { "topup-100": 0, "topup-250": 20, "topup-500": 40, "topup-1000": 50, "topup-2500": 50, "topup-5000": 50, "topup-10000": 50 },
  annual: { "ind-ai": { "topup-100": 5, "topup-250": 15 } },
};
const NONE: TopupOffers = { bonus: {}, annual: {} };
const ZERO: TopupOffers = { bonus: { "topup-250": 0, "topup-500": 0 }, annual: { "ind-ai": { "topup-100": 0 } } };

test("the live words: base points and the bonus, from the owner's table", () => {
  assert.equal(offerPointsText("topup-100", OFFERS, "ar"), "١٠٠ نقطة");
  assert.equal(offerPointsText("topup-250", OFFERS, "ar"), "٣٠٠ نقطة (منها ٥٠ نقطة مكافأة)");
  assert.equal(offerPointsText("topup-500", OFFERS, "ar"), "٧٠٠ نقطة (منها ٢٠٠ نقطة مكافأة)");
  assert.equal(offerPointsText("topup-10000", OFFERS, "en"), "15,000 points (5,000 bonus)");
  assert.deepEqual(
    ["topup-100", "topup-250", "topup-500", "topup-1000", "topup-2500", "topup-5000", "topup-10000"].map((id) => offerBonusPill(id, OFFERS, "ar")),
    [null, "+٥٠ نقطة مكافأة", "+٢٠٠ نقطة مكافأة", "+٥٠٠ نقطة مكافأة", "+١٬٢٥٠ نقطة مكافأة", "+٢٬٥٠٠ نقطة مكافأة", "+٥٬٠٠٠ نقطة مكافأة"],
  );
  assert.equal(offerBonusPill("topup-250", OFFERS, "en"), "+50 bonus points");
  assert.equal(offerLabelAr("topup-500", OFFERS), "شحن ٥٠٠ — ٧٠٠ نقطة (منها ٢٠٠ نقطة مكافأة)");
  assert.equal(PRICE_BOOK["topup-250"].points, 250, "the book's own points never change (the grant's cap reads them)");
});

test("no setting, a zero, or no answer yet: the base points and not one word about a bonus or a discount", () => {
  for (const offers of [null, NONE, ZERO]) {
    for (const id of ["topup-100", "topup-250", "topup-500"]) {
      assert.equal(offerBonusPill(id, offers, "ar"), null);
      assert.doesNotMatch(offerPointsText(id, offers, "ar"), /مكافأة/);
      assert.doesNotMatch(offerLabelAr(id, offers), /مكافأة/);
      assert.deepEqual(annualOfferLines(id, offers, "ar"), []);
    }
    assert.equal(anyTopupBonus(offers), false);
  }
  assert.equal(anyTopupBonus(OFFERS), true);
  assert.equal(offerBonusPill("lawyer-pro", OFFERS, "ar"), null, "not a pack");
});

test("the yearly subscriber's discount names the plan it belongs to", () => {
  assert.deepEqual(annualOfferLines("topup-100", OFFERS, "ar"), ["خصم ٥٪ لمشترك «الباقة الذكية» السنوية"]);
  assert.deepEqual(annualOfferLines("topup-250", OFFERS, "en"), ["15% off for yearly Smart AI Self-Service subscribers"]);
  assert.deepEqual(annualOfferLines("topup-500", OFFERS, "ar"), [], "no plan of this map gets a percent off it");
});

test("the server's answer is checked: anything malformed is no answer", () => {
  assert.deepEqual(parseTopupOffers(JSON.parse(JSON.stringify(OFFERS))), OFFERS);
  assert.deepEqual(parseTopupOffers(NONE), NONE);
  for (const bad of [null, {}, [], { bonus: {} }, { bonus: { "topup-250": 500 }, annual: {} }, { bonus: { x: 1 }, annual: {} }, { bonus: {}, annual: { "ind-ai": { "topup-250": 90 } } }]) {
    assert.equal(parseTopupOffers(bad), null, JSON.stringify(bad));
  }
  const route = read("../../app/api/v1/pricing/topup-offers/route.ts");
  assert.match(route, /export const dynamic = "force-dynamic";/);
  assert.match(route, /"Cache-Control": "private, no-store"/);
  assert.match(route, /readTopupBonusMap\(db\), readAnnualTopupDiscountMap\(db\)/);
  // the percents unreadable: the bonus is still told, and no percent (fix round, M3)
  assert.match(route, /annual: annual === "failed" \? \{\} : annual/);
  // and the bonus unreadable: the percent is still told, and no bonus
  assert.match(route, /bonus: bonus === "failed" \? \{\} : bonus/);
  assert.deepEqual(annualOfferLines("topup-250", { bonus: OFFERS.bonus, annual: {} }, "ar"), []);
  assert.deepEqual(individualTopupButtons({ disabled: false, provider: "moyasar", loading: false }, true, { bonus: OFFERS.bonus, annual: {} }, true).map((b) => b.discountAr), [null, null]);
  assert.match(read("../../hooks/useTopupOffers.ts"), /useState<TopupOffers \| null>\(null\)/);
});

test("the wallet's buttons: the total with its bonus; a yearly subscriber also reads his discount", () => {
  const on = { disabled: false, provider: "moyasar", loading: false };
  assert.deepEqual(individualTopupButtons(on, true, OFFERS).map((b) => [b.pointsAr, b.discountAr]), [
    ["١٠٠ نقطة · صالحة ٣ أشهر", null],
    ["٣٠٠ نقطة (منها ٥٠ نقطة مكافأة) · صالحة ٣ أشهر", null],
  ]);
  assert.deepEqual(individualTopupButtons(on, true, OFFERS, true).map((b) => b.discountAr), ["خصم ٥٪ لاشتراكك السنوي", "خصم ١٥٪ لاشتراكك السنوي"]);
  assert.deepEqual(individualTopupButtons(on, true, NONE, true).map((b) => b.discountAr), [null, null]);
  assert.deepEqual(individualTopupButtons(on, true).map((b) => b.pointsAr), ["١٠٠ نقطة · صالحة ٣ أشهر", "٢٥٠ نقطة · صالحة ٣ أشهر"]);
  const now = Date.parse("2026-12-20T00:00:00Z");
  const row = { plan_id: "ind-ai", status: "active", current_period_end: "2027-12-01T00:00:00Z", billing_cycle: "yearly" };
  assert.equal(indAiYearlyFrom([row], now), true);
  assert.equal(indAiYearlyFrom([{ ...row, billing_cycle: "custom" }], now), false);
  assert.equal(indAiYearlyFrom([{ ...row, current_period_end: "2026-12-01T00:00:00Z" }], now), false);
  assert.equal(indAiYearlyFrom(null, now), false);
  // a yearly plan that starts later (a renewal paid early): the card promises nothing, checkout decides (fix round, M4)
  assert.equal(indAiYearlyFrom([{ ...row, current_period_start: "2026-12-01T00:00:00Z" }], now), true);
  assert.equal(indAiYearlyFrom([{ ...row, current_period_start: "2027-03-01T00:00:00Z" }], now), false);
  assert.match(read("../../hooks/useIndividualTopup.ts"), /\.select\("plan_id, status, current_period_start, current_period_end, billing_cycle"\)/);
  assert.match(read("../../components/payments/IndividualTopupCard.tsx"), /\{b\.discountAr\}/);
});

test("sign-up's pack choice reads the same live words", () => {
  assert.equal(optionLabel({ itemId: "topup-500", billing: "once" }, "ar", OFFERS), "٧٠٠ نقطة (منها ٢٠٠ نقطة مكافأة) · صالحة ٣ أشهر");
  assert.equal(optionLabel({ itemId: "topup-500", billing: "once" }, "ar"), "٥٠٠ نقطة · صالحة ٣ أشهر");
  assert.match(read("../../components/pricing/PlansStep.tsx"), /optionLabel\(o, lang, topupOffers\)/);
});

test("the price cards, the top-up dialog and /checkout read the live answer, not the book's", () => {
  const cards = read("../../components/pricing/PricingCards.tsx");
  assert.match(cards, /const topupOffers = useTopupOffers\(\);/);
  assert.match(cards, /offerBonusPill\(plan\.id, topupOffers, lang\)/);
  assert.match(cards, /offerPointsText\(plan\.id, topupOffers, lang\)/);
  assert.match(cards, /annualOfferLines\(plan\.id, topupOffers, lang, myTopups\)/);
  // «وأقل في الحزم الأكبر» is true only while a bonus runs
  assert.match(cards, /anyTopupBonus\(topupOffers\)/);
  const modal = read("../../components/payments/TopUpModalHost.tsx");
  assert.equal((modal.match(/offerLabelAr\((?:p|pack)\.id, topupOffers\)/g) ?? []).length, 2);

  const page = read("../../app/checkout/page.tsx");
  // the page asks the function checkout charges by, and shows the price before, after, and the total points
  assert.match(page, /readTopupTerms\(svc, \{/);
  assert.match(read("./checkoutCore.ts"), /readTopupTerms\(admin, \{/);
  assert.match(page, /annualTopupDiscountLabelAr\(annualDiscount\.pct\)/);
  assert.match(page, /النقاط التي تُضاف إلى رصيدك/);
  // the title names the same total as the points line («شحن ٢٥٠ (٢٥٠ نقطة)» above «٣٠٠ نقطة» contradicted it)
  assert.match(page, /\{topupTitleAr \?\? item\.labelAr\}<\/h1>/);
  assert.match(page, /topupTitleAr = topupLabelAr\(granted\);/);
  assert.match(page, /topupPointsAr = topupPointsText\(granted, "ar"\);/);

  const form = read("../../components/payments/MoyasarCheckout.tsx");
  assert.match(form, /ready\.quote\.founderDiscount \|\| ready\.quote\.annualDiscount \|\| ready\.quote\.prorationCredit/);
  assert.match(form, /\{ANNUAL_TOPUP_DISCOUNT_LABEL_AR\}/);
  assert.match(form, /− \{formatHalalas\(ready\.quote\.annualDiscount\)\}/);
  assert.match(form, /نقطة مكافأة\)/);
  assert.doesNotMatch(form, /نقطة إضافية/);
});

test("the receipt of a discounted pack: the listed price, the discount by name, the charged net", () => {
  const order: BillingOrder = {
    id: "11111111-1111-4111-8111-111111111111", item_id: "topup-250", billing: "once",
    net_halalas: 21250, vat_halalas: 3188, total_halalas: 24438, currency: "SAR", status: "paid",
    receipt_number: "NZ-2026-000007", paid_at: "2026-12-20T08:00:00Z", refunded_halalas: 0,
    last_four: "4242", live: true, merchant: "platform",
  };
  const company = { legal_name_ar: "منشأة الاختبار للخدمات", cr_number: "1010000000", vat_number: "300000000000003", address_ar: "حي الاختبار، الرياض 12345" };
  const person = { name: "سامي الاختبار", userType: "individual", phone: "+966500001234", email: "sami@example.test" };
  const discount = orderDiscountFromMetadata({ annual_discount: { plan_id: "ind-ai", pct: 15, discount_halalas: 3750, list_net_halalas: 25000 } }, order.net_halalas);
  const model = invoiceShell(receiptView(order, company)!, order, person, discount);
  const rows = model.totals.map((r) => r.label).join(" | ");
  assert.match(rows, /خصم مشتركي الباقة السنوية/);
  assert.ok(model.lines[0].discount.includes("37.50"), model.lines[0].discount);
});

test("the admin's field edits every plan of the map (annualTopupAdmin.test.ts); the cancelled-table note is gone", () => {
  const card = read("../../app/dashboard/admin/settings/_components/PaymentRulesCard.tsx");
  assert.match(card, /ANNUAL_TOPUP_DISCOUNT_KEY/);
  assert.match(card, /annualAdminMap\(annualStored, annualPct\)/);
  assert.doesNotMatch(card, /أُلغي جدول الشحن الحملي|حتى يعتمد المالك جدولاً بديلاً/);
});
