/**
 * Owner v10 (19 Dec 2026, A 6.5 / live note 8): /plans shows a company and a
 * small establishment their own plans instead of one link, and tells an admin
 * that his account has no plan, with a link to each account type's prices.
 * A paused sale says so and has no buy button.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/pricing/entityPlans.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import type { AudienceTab } from "../../constants/pricing/pricing.types.ts";
import { buyerAllowed } from "../payments/catalog.ts";
import { PRICE_BOOK, isOnSale } from "./priceBook.ts";
import { signedInCta } from "./cardCta.ts";
import { founderPlanCta } from "./founderPlanCards.ts";
import { pricingAudienceFromParams } from "./pricingFounderSurface.ts";
import { audiencePricesHref, entityPlansKind } from "./entityPlans.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
/** Comments out: the assertions are about what is drawn. */
const strip = (s: string) => s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const page = strip(read("../../app/plans/page.tsx"));
const ui = strip(read("../../components/pricing/EntityPlans.tsx"));
const part = (name: string) => {
  const i = ui.indexOf(`function ${name}(`);
  assert.ok(i >= 0, name);
  const end = ui.indexOf("\n}\n", i);
  return ui.slice(i, end);
};

test("who gets which view: company, small establishment, admin; every other type keeps its own step", () => {
  assert.equal(entityPlansKind("corporate"), "companies");
  assert.equal(entityPlansKind("micro"), "micro");
  assert.equal(entityPlansKind("admin"), "admin");
  for (const t of ["lawyer", "firm", "individual", "provider", "ngo", "government", null, undefined, "x"]) assert.equal(entityPlansKind(t), null, String(t));
});

test("the page draws the view where it drew one link, and keeps that link for an account with no view of its own", () => {
  assert.match(page, /const entity = entityPlansKind\(userType\);/);
  assert.match(page, /: entity \? <EntityPlans kind=\{entity\} isAr=\{ar\} view=\{memberView\} \/>/);
  assert.ok(page.indexOf("category ?") < page.indexOf("entity ?"));
  assert.match(page, /اعرض خيارات حسابك في صفحة الأسعار/);
});

test("a company: its plan now, the founder offer with the server's state, its yearly plans, its named seats", () => {
  const c = part("CompanyPlans");
  const order = ["<MemberPlanBlock", '<FounderPlanOfferRow audience="companies"', "<PlanList", '<LibrarySeatsCard audience="companies"'].map((s) => c.indexOf(s));
  assert.ok(order.every((i) => i >= 0) && order.every((i, n) => n === 0 || i > order[n - 1]), order.join());
  assert.match(c, /getPlanList\("companies", isAr, \{ hasLegalDept, companySize \}\)/);
  assert.match(c, /useFounderPlanOffers\(\)/);
  assert.match(c, /useLibrarySeatSale\(true\)/);
});

test("a paused sale: the founder card states it and has no link to buy", () => {
  const cta = founderPlanCta("business-founder-2026", {
    offer: { state: "paused", seatsLeft: 0, capacity: 9, endsOn: null },
    sessionLoading: false, signedIn: true, userType: "corporate", member: false,
    gateway: { disabled: false, provider: "moyasar", loading: false },
  });
  assert.equal(cta.kind, "closed");
  assert.ok(!("href" in cta));
  assert.match((cta as { labelAr: string }).labelAr, /غير مفتوح/);
});

test("no price is typed: each row reads the price book first, then the one list /pricing shows", () => {
  assert.match(part("PlanList"), /cardPrice\(plan, "yearly", isAr \? "ar" : "en"\)/);
  assert.doesNotMatch(ui, /ر\.س|SAR|[٠-٩]{3}|priceYearly|priceMonthly/);
  assert.match(ui, /<VatNoticeText/);
});

test("a small establishment: its own list, and the truth that no paid plan is on sale for it", () => {
  const m = part("MicroPlans");
  assert.match(m, /getPlanList\("micro", isAr\)/);
  assert.match(m, /لا تُباع حالياً باقة مدفوعة للمنشآت الصغيرة/);
  // the day the book sells it a plan, this fails and the sentence goes
  const sold = Object.values(PRICE_BOOK).filter((e) => isOnSale(e) && e.kind !== "topup" && buyerAllowed(e, "micro"));
  assert.deepEqual(sold.map((e) => e.id), []);
});

test("a signed-in account never gets a sign-up button", () => {
  assert.match(part("PlanList"), /signedInCta\(plan, true, isAr\)/);
  // the data behind it (the constants import icons, so they are read as source):
  // every company plan has a yearly price to show and a button to sales, in both languages
  for (const file of ["companies", "companies.legaldept"]) {
    const data = strip(read(`../../constants/pricing/pricing.${file}.ts`));
    const ids = [...data.matchAll(/\bid: "((?:biz|dept)-[a-z]+-[a-z]+)"/g)].map((m) => m[1]);
    const hrefs = [...data.matchAll(/\bctaHref: "([^"]*)"/g)].map((m) => m[1]);
    assert.equal(ids.length, 18, `${file}: 3 sizes x 3 plans x 2 languages`);
    assert.equal([...data.matchAll(/\bpriceYearly: "[^"]+"/g)].length, ids.length, file);
    assert.deepEqual(hrefs, ids.map(() => "/contact"), file);
  }
  // the small establishment's free card is a sign-up for a guest; signed in it opens the subscription tab
  const micro = strip(read("../../constants/pricing/pricing.micro.ts"));
  const free = [...micro.matchAll(/\bid: "micro-free"[\s\S]*?\bcta: "([^"]+)",\s*ctaHref: "([^"]+)"/g)];
  assert.equal(free.length, 2);
  for (const [, cta, ctaHref] of free) assert.equal(signedInCta({ cta, ctaHref }, true, true).ctaHref, "/settings?tab=subscription", cta);
});

test("an admin: one line and a link to every account type's prices, nothing to buy", () => {
  const a = part("AdminPrices");
  assert.match(a, /لا باقة لحساب الإدارة/);
  assert.match(a, /audienceTabs\.map\(/);
  assert.match(a, /href=\{audiencePricesHref\(tab\.id\)\}/);
  assert.doesNotMatch(a, /checkout|<button|PlanList/);
  const tabs: AudienceTab[] = ["individuals", "companies", "micro", "ngo", "government", "lawyers", "firms", "providers"];
  for (const t of tabs) {
    const url = new URL(audiencePricesHref(t), "https://example.test");
    assert.equal(url.pathname, "/pricing");
    assert.equal(pricingAudienceFromParams(url.searchParams.get("audience"), null), t);
  }
});

test("/pricing leads a company to this page too, without promising a code preview it does not have", () => {
  const pricing = read("../../app/pricing/page.tsx");
  assert.match(pricing, /\["provider", "individual", "firm", "lawyer", "ngo", "government", "corporate"\]\.includes\(userType \?\? ""\)/);
  assert.match(pricing, /userType === "ngo" \|\| userType === "government" \|\| userType === "provider" \|\| userType === "corporate" \? "قارن باقات حسابك" :/);
});
