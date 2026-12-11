import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  SAMPLE_VAT_LIVE_SAVE_AR,
  SAMPLE_VAT_LIVE_SWITCH_AR,
  billingCompanyHasSampleVat,
  billingCompanySettingIssue,
  isBillingCompanyComplete,
  isSampleVatNumber,
  paymentsGatewaySettingIssue,
} from "./moyasarConfig.ts";

/**
 * L-00 (owner package 12-10): the platform's billing_company held the sample
 * VAT number 300000000000003 while the gateway was live («مباشر»), and every
 * new invoice carried it. The shape check (15 digits, 3…3) accepts it. In live
 * mode it is now refused at both doors: switching the gateway to live while it
 * is saved, and saving it while the gateway is live. Test mode is unchanged.
 */

const SAMPLE = "300000000000003";
/** A non-sample number of the right shape (the one the owner's package names). */
const REAL_SHAPE = "312890255700003";

const COMPANY = { legal_name_ar: "شركة نظامي", cr_number: "7049168854", vat_number: SAMPLE, address_ar: "مكة المكرمة" };
const LIVE = { status: "live", provider: "moyasar" };
const ACTOR = { superAdmin: true, verifiedFactor: true, aal2: true };

test("L-00: the sample VAT number is recognised (trimmed); a real-shaped number is not", () => {
  assert.equal(isSampleVatNumber(SAMPLE), true);
  assert.equal(isSampleVatNumber(` ${SAMPLE} `), true);
  assert.equal(isSampleVatNumber(REAL_SHAPE), false);
  assert.equal(isSampleVatNumber(""), false);
  assert.equal(isSampleVatNumber(null), false);
  assert.equal(isSampleVatNumber(Number(SAMPLE)), false);
  assert.equal(billingCompanyHasSampleVat(COMPANY), true);
  assert.equal(billingCompanyHasSampleVat({ ...COMPANY, vat_number: REAL_SHAPE }), false);
  assert.equal(billingCompanyHasSampleVat({ ...COMPANY, vat_number: null }), false);
  assert.equal(billingCompanyHasSampleVat(null), false);
});

test("L-00 door A: switching to live is refused while the saved VAT number is the sample", () => {
  const ctx = { stubAllowed: false, billingCompanyComplete: true, liveActor: ACTOR };
  assert.equal(paymentsGatewaySettingIssue(LIVE, { ...ctx, billingVatIsSample: true }), SAMPLE_VAT_LIVE_SWITCH_AR);
  assert.equal(paymentsGatewaySettingIssue(LIVE, { ...ctx, billingVatIsSample: false }), null);
  // an incomplete company still gets its own message first
  assert.match(
    String(paymentsGatewaySettingIssue(LIVE, { ...ctx, billingCompanyComplete: false, billingVatIsSample: true })),
    /billing_company/,
  );
  // test mode and switching off never look at it
  assert.equal(paymentsGatewaySettingIssue({ status: "test", provider: "moyasar" }, { ...ctx, billingVatIsSample: true }), null);
  assert.equal(paymentsGatewaySettingIssue({ status: "disabled", provider: "moyasar" }, { ...ctx, billingVatIsSample: true }), null);
  assert.match(SAMPLE_VAT_LIVE_SWITCH_AR, /تجريبي/);
  assert.match(SAMPLE_VAT_LIVE_SAVE_AR, /تجريبي/);
});

test("L-00: test mode keeps the current behaviour (the sample still passes the shape checks)", () => {
  assert.equal(billingCompanySettingIssue(COMPANY), null);
  assert.equal(isBillingCompanyComplete(COMPANY), true);
});

// ── Wiring (source checks): the admin settings route ────────────────────────

const route = readFileSync(join(import.meta.dirname, "../../app/api/v1/admin/settings/route.ts"), "utf8");

test("L-00 door B wiring: saving billing_company with the sample is refused while the saved gateway is live", () => {
  assert.match(
    route,
    /billing_company: async \(value, ctx\) => \{\s*const shapeIssue = billingCompanySettingIssue\(value\);\s*if \(shapeIssue\) return shapeIssue;\s*return billingCompanyHasSampleVat\(value\) && \(await ctx\.gatewayLive\(\)\) \? SAMPLE_VAT_LIVE_SAVE_AR : null;\s*\}/,
  );
  // the saved gateway status is what counts; a read error counts as live
  const reader = route.slice(route.indexOf("async function readGatewayLive"));
  assert.match(reader, /\.eq\("key", "payments_gateway"\)/);
  assert.match(reader, /=== "live"/);
  assert.match(reader.slice(0, reader.indexOf("\n}")), /return true;/);
});

test("L-00 door A wiring: the live switch reads whether the saved VAT number is the sample", () => {
  assert.match(route, /billingVatIsSample: wantsLive \? await ctx\.billingVatIsSample\(\) : false/);
  assert.match(
    route,
    /await validate\(toStore, \{\s*billingCompanyComplete: readBillingCompanyComplete,[\s\S]*?billingVatIsSample: readBillingVatIsSample,\s*gatewayLive: readGatewayLive,/,
  );
  const reader = route.slice(route.indexOf("async function readBillingVatIsSample"));
  assert.match(reader, /\.eq\("key", "billing_company"\)/);
  assert.match(reader, /billingCompanyHasSampleVat\(data\?\.value\)/);
  assert.match(reader.slice(0, reader.indexOf("\n}")), /return true;/);
});
