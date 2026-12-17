/**
 * l20 (LAWYER30 spec v3.4 §2 item ٢ + its conflict map, T-LIB30-07): the
 * founder surface of /pricing is for the lawyers and firms tabs only, and
 * `?tab=` (the Article 18 refusal's link) opens the right tab.
 *
 * Negative control: with FOUNDER_SURFACE_AUDIENCES widened to every tab (the
 * base page's behaviour — the link rendered whatever the tab) the first test
 * fails on «individuals»; with `tab` ignored, the second fails.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/pricing/pricingFounderSurface.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import type { AudienceTab } from "../../constants/pricing/pricing.types.ts";
import {
  FOUNDER_SURFACE_AUDIENCES,
  founderSurfaceOnPricing,
  pricingAudienceFromParams,
  pricingHrefForAccount,
} from "./pricingFounderSurface.ts";

const ALL: AudienceTab[] = ["individuals", "companies", "lawyers", "firms", "micro", "ngo", "government", "providers"];

// Owner v9 (16 Dec 2026, OWN15-06): «محامون» shows the founder offer in its
// gold strip (PricingOfferStrip) — the banner would show it twice there.
test("T-LIB30-07 + OWN15-06: the founder banner / link only on «مكاتب المحاماة»; «محامون» has the gold strip", () => {
  assert.deepEqual([...FOUNDER_SURFACE_AUDIENCES], ["firms"]);
  for (const a of ALL) {
    assert.equal(founderSurfaceOnPricing(a), a === "firms", a);
  }
});

test("?audience= first, then ?tab=; either a tab or an account type; junk is ignored", () => {
  assert.equal(pricingAudienceFromParams("lawyers", null), "lawyers");
  assert.equal(pricingAudienceFromParams(null, "individuals"), "individuals");
  assert.equal(pricingAudienceFromParams(null, "individual"), "individuals");
  assert.equal(pricingAudienceFromParams(null, "consultant"), "lawyers");
  assert.equal(pricingAudienceFromParams(null, "firm"), "firms");
  assert.equal(pricingAudienceFromParams(null, "corporate"), "companies");
  assert.equal(pricingAudienceFromParams("firms", "individual"), "firms", "audience wins");
  assert.equal(pricingAudienceFromParams("nope", "ngo"), "ngo", "a bad audience falls back to tab");
  for (const junk of [null, undefined, "", "admin", "toString", "__proto__", "constructor", "LAWYERS"]) {
    assert.equal(pricingAudienceFromParams(junk, junk), null, String(junk));
  }
});

test("the refusal's button: the account's own family on /pricing", () => {
  assert.equal(pricingHrefForAccount("individual"), "/pricing?audience=individuals");
  assert.equal(pricingHrefForAccount("lawyer", "consultant"), "/pricing?audience=lawyers");
  assert.equal(pricingHrefForAccount("corporate"), "/pricing?audience=companies");
  assert.equal(pricingHrefForAccount("government"), "/pricing?audience=government");
  assert.equal(pricingHrefForAccount("admin"), "/pricing");
  assert.equal(pricingHrefForAccount(null), "/pricing");
});
