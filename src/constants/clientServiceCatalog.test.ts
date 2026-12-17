import assert from "node:assert/strict";
import test from "node:test";
import { CLIENT_SERVICE_CATALOG } from "./clientServiceCatalog.ts";
import { formatClientServicePrice, mergeAdminPricingCatalogRows, type AdminPricingCatalogRow } from "../lib/pricingRepository.ts";

// Owner Q42: «طلب عام» is available to clients, from an estimated ٥٠٠ ر.س.

const general = CLIENT_SERVICE_CATALOG.find((s) => s.serviceId === "general");

test("Q42: «طلب عام» is client-visible", () => {
  assert.ok(general, "the general request is missing from the catalogue");
  assert.equal(general!.betaVisibility, "public");
  assert.notEqual(general!.enabled, false);
  // The same filter getVisibleClientServiceCatalog (pricingRepository.ts)
  // applies for clients outside the beta.
  const visible = CLIENT_SERVICE_CATALOG.filter((s) => s.betaVisibility === "public" && s.enabled !== false);
  assert.ok(visible.some((s) => s.serviceId === "general"));
});

test("Q42: «طلب عام» is priced from ٥٠٠ ر.س and labelled as an estimate", () => {
  assert.equal(general!.basePrice, 500);
  assert.equal(general!.priceMode, "starting_from"); // rendered «يبدأ من ٥٠٠ ر.س»
  assert.match(general!.priceNote ?? "", /سعر تقديري/);
});

// Owner v9, 16 Dec 2026 (decision 11, QA13-16): one wording for the certified
// translation everywhere, and the same number in the price source (basePrice,
// which the order form stores as the estimate) as in the text shown.
test("v9 decision 11: translation is «يبدأ من ١٥٠ ر.س / صفحة» from one number", () => {
  const translation = CLIENT_SERVICE_CATALOG.find((s) => s.serviceId === "translation");
  assert.ok(translation, "the translation service is missing from the catalogue");
  assert.equal(translation!.basePrice, 150);
  assert.equal(translation!.priceMode, "per_page");
  assert.equal(formatClientServicePrice(translation!), "يبدأ من ١٥٠ ر.س / صفحة");
  // No second price typed beside it (the old note said 150 under a 300 price).
  assert.doesNotMatch(translation!.priceNote ?? "", /[0-9٠-٩]/);
});

test("v9 decision 11: the admin's price row keeps the per-page wording, and its own number", () => {
  const merged = mergeAdminPricingCatalogRows([
    {
      service_id: "translation", audience: "individual", category_id: "special", label_ar: "ترجمة قانونية معتمدة",
      base_price: 180, price_mode: "per_page", receiver_type: "provider", beta_visibility: "public",
      requires_payment: true, enabled: true, metadata: { priceNote: "" },
    } as AdminPricingCatalogRow,
  ]).find((s) => s.serviceId === "translation");
  assert.equal(formatClientServicePrice(merged!), "يبدأ من ١٨٠ ر.س / صفحة");
});
