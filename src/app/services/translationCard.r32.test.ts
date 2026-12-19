/**
 * Owner v10 (19 Dec 2026, A 6.3 / live note 5): searching «ترجمة» on /services
 * finds the translation card. Its price is the client catalogue's own (the
 * code catalogue merged with the admin's row), never typed on the page, and
 * its button is the neighbours' one — the same request wizard for a guest and
 * for a signed-in client.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/services/translationCard.r32.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { CLIENT_SERVICE_CATALOG } from "../../constants/clientServiceCatalog.ts";
import { translationPriceText } from "../../lib/services/translationPrice.ts";

const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const at = page.indexOf('id: "srv-9"');
const card = page.slice(at, page.indexOf("\n];", at));
const withRow = (patch: object) => CLIENT_SERVICE_CATALOG.map((s) => (s.serviceId === "translation" ? { ...s, ...patch } : s));

test("the price is the catalogue's, per page, in both languages", () => {
  assert.equal(translationPriceText(CLIENT_SERVICE_CATALOG, "ar"), "يبدأ من ١٥٠ ر.س / صفحة");
  assert.equal(translationPriceText(CLIENT_SERVICE_CATALOG, "en"), "From 150 SAR / page");
  // the admin's own price wins, exactly as on the signed-in services page
  assert.equal(translationPriceText(withRow({ basePrice: 180 }), "ar"), "يبدأ من ١٨٠ ر.س / صفحة");
  assert.equal(translationPriceText(withRow({ basePrice: 1200, priceMode: "fixed" }), "en"), "1,200 SAR");
});

test("no amount in the catalogue is said as such; a service the admin hid has no card", () => {
  assert.equal(translationPriceText(withRow({ basePrice: 0 }), "ar"), "يُحدَّد بعد المراجعة");
  assert.equal(translationPriceText(withRow({ priceMode: "custom" }), "en"), "Set after review");
  assert.equal(translationPriceText(withRow({ enabled: false }), "ar"), null);
  assert.equal(translationPriceText(withRow({ betaVisibility: "hidden" }), "ar"), null);
  assert.equal(translationPriceText(CLIENT_SERVICE_CATALOG.filter((s) => s.serviceId !== "translation"), "ar"), null);
});

test("«ترجمة» matches the card's title — the page searches titles", () => {
  assert.ok(at > 0, "the card is on the page");
  const title = /title: "([^"]+)"/.exec(card)?.[1] ?? "";
  assert.ok(title.includes("ترجمة"), title);
  assert.match(page, /\(isRTL \? srv\.title : srv\.titleEn\)\.toLowerCase\(\)\.includes\(search\.toLowerCase\(\)\)/);
});

test("individuals and companies both see it, once each (a lawyer who orders sees it once)", () => {
  assert.match(card, /cat: "individual" as ServiceCat, alsoIn: \["corporate"\] as ServiceCat\[\]/);
  assert.match(page, /const groupOf = \(srv: \(typeof ALL_SERVICES\)\[number\]\) => \[srv\.cat, \.\.\.\(srv\.alsoIn \?\? \[\]\)\]\.find\(c => visibleCats\.includes\(c\)\);/);
  assert.match(page, /filteredServices\.filter\(s => groupOf\(s\) === cat\)/);
});

test("no figure is typed on the card, and the price list says how VAT is treated", () => {
  assert.doesNotMatch(card, /[0-9٠-٩]+\s*(ر\.س|SAR)|١٥٠|150/);
  assert.match(page, /srv\.fromCatalogue \? \(catalogLoading \? PRICE_PENDING_AR : translationPrice\) : isRTL \? srv\.priceRef : srv\.priceRefEn/);
  assert.match(page, /<VatNoticeText lang=\{isRTL \? "ar" : "en"\}/);
});

test("its button is the neighbours': one request wizard for every card, guest or signed in", () => {
  assert.equal(page.split("onClick={() => setWizardService(").length - 1, 1);
  assert.doesNotMatch(card, /href|route/);
});

test("a search that finds no service says so, and offers the way back", () => {
  assert.match(page, /\{filteredServices\.length === 0 && \(/);
  assert.match(page, /لا توجد خدمة بهذا الاسم/);
  assert.match(page, /onClick=\{\(\) => setSearch\(""\)\}/);
});

test("the small-business tab of /pricing does not advertise the hidden plan", () => {
  const src = readFileSync(new URL("../../constants/pricing/pricing.common.ts", import.meta.url), "utf8");
  const micro = /\n\s+micro:\s+\{ icon[^\n]+/.exec(src)?.[0] ?? "";
  assert.ok(micro, "the note is there");
  assert.doesNotMatch(micro, /ضامنك|٢٠٨/);
  assert.doesNotMatch(micro, /208|legal shield/);
});
