/**
 * lawyer30WrongPlace.test.ts — L-23, the exact case the owner re-tests (owner
 * package 12-11, file 06, first row; file 03 §2 / §3): LAWYER30 entered on the
 * «إدارة المكتب» (lawyer-pro) ANNUAL checkout. On 11 Dec he saw the generic
 * «كود الخصم لا ينطبق على هذا المنتج» with no product and no link — before the
 * Step-2 deploy. This drives the START of the payment the way
 * POST /api/v1/payments/checkout does — the route parses the body
 * (parseCheckoutBody) and hands it to startCheckoutWith with its deps — over
 * a fake database holding the live campaign row (plan lib-m1, 30 days,
 * [1 Dec, 20 Dec) Riyadh), and asserts the literal reply the page renders:
 * the named product, the link to the lib-m1 checkout with the code kept, and
 * the link's label. The route itself imports next/server (route.test.ts pins
 * its wiring); the preview (POST /api/v1/coupons/validate) is in
 * ../../coupons/validate/route.test.ts.
 *
 * Also the proof for freeActivationCore's generic «لا ينطبق» (its lines for an
 * item kind it cannot activate and coupon_redeem_full_open's not_for_item):
 * a campaign code never reaches step 3f. Step 2t answers every request whose
 * code is a campaign's, before the coupons table is read — even if a 100 %
 * coupons row carried the same name.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { fakeDb, type FakeQuery } from "../../../../../lib/payments/fakeDb.test-helper.ts";
import { startCheckoutWith, type CheckoutDeps } from "../../../../../lib/payments/checkoutCore.ts";
import { parseCheckoutBody } from "../../../../../lib/payments/checkoutRules.ts";
import { COUPON_NOT_FOR_ITEM_AR } from "../../../../../lib/payments/couponRules.ts";
import { createCouponAttemptBudget } from "../../../../../lib/payments/couponAttempts.ts";
import type { LibraryTrialCampaignRow } from "../../../../../lib/library/libraryTrialCore.ts";

/** The owner's test day. */
const NOW = new Date("2026-12-11T09:00:00.000Z");
const USER = "00000000-0000-0000-0000-0000000l2311";
const RANKS = { free: 0, shield: 1, ai: 2, pro: 3, max: 4, corp: 5, enterprise: 6 } as const;

/** The live LAWYER30 row as the lead read it: lib-m1, 30 days, [1 Dec, 20 Dec) Riyadh, 0 redemptions. */
const LAWYER30: LibraryTrialCampaignRow = {
  id: "00000000-0000-0000-0000-0000000l3030",
  slug: "lawyer30",
  coupon_code: "LAWYER30",
  plan_ref: "lib-m1",
  trial_days: 30,
  fallback_ai_points: 25,
  starts_at: "2026-11-30T21:00:00.000Z",
  ends_at: "2026-12-19T21:00:00.000Z",
  max_redemptions: null,
  is_active: true,
};

/** What the page must render: the literal strings, never recomputed by the helper under test. */
const EXPECTED = {
  error: "هذا الكود لا ينطبق على هذا المنتج، وهو مخصّص لـ«المكتبة القانونية — شهري». لم يُستهلك الكود، ويمكنك استخدامه هناك.",
  code: "coupon_wrong_place",
  href: "/checkout?item=lib-m1&billing=once&coupon=LAWYER30",
  hrefLabel: "اذهب إلى «المكتبة القانونية — شهري»",
};

/** A 100 % coupons row of the same name — a trap: if 2t ever let the code through, 3b / 3f would price it. */
const TRAP_COUPON = {
  id: "00000000-0000-0000-0000-0000000c3030",
  code: "LAWYER30",
  discount_type: "percent",
  discount_value: 100,
  min_order_amount: null,
  eligible_user_types: null,
  max_uses: null,
  used_count: 0,
  valid_from: null,
  valid_until: null,
  active: true,
  max_discount_pct: 100,
  excluded_kinds: null,
  metadata: {},
  plan_granted: null,
};

function db(campaignTable: "present" | "missing" = "present") {
  return fakeDb((q) => {
    if (q.table === "profiles") return { data: { user_type: "lawyer" } };
    if (q.table === "verified_library_trial_campaign") return campaignTable === "present" ? { data: [LAWYER30] } : { error: { code: "42P01" } };
    if (q.table === "coupons") return { data: TRAP_COUPON };
    if (q.table === "payment_orders" && q.op === "select") return { data: [] };
    if (q.op === "rpc" && q.table === "is_test_account") return { data: false };
    return { data: null };
  });
}

function moyasar() {
  const intents: unknown[] = [];
  const client = {
    async listPaymentsByOrder() { return { ok: true as const, data: [] }; },
    async createIntent(i: unknown) { intents.push(i); return { ok: true as const, data: { id: "pi_x", clientSecret: "cs_x", expiresAt: null } }; },
    async cancelIntent(id: string) { return { ok: true as const, data: { id, status: "canceled" } }; },
  } as unknown as CheckoutDeps["client"];
  return { client, intents };
}

/** The route's deps, as POST /api/v1/payments/checkout builds them (the IO ones faked). */
function routeDeps(admin: CheckoutDeps["admin"], m = moyasar(), licence: { calls: number } = { calls: 0 }): CheckoutDeps {
  return {
    admin,
    client: m.client,
    now: () => NOW,
    ranks: RANKS,
    attempts: createCouponAttemptBudget(),
    libraryAccountAllowed: async () => true,
    // the owner's account: a licence still waiting for approval — never what answers a wrong-place code
    licenceFacts: async () => {
      licence.calls++;
      return null;
    },
  };
}

/** The route's body → input step: parseCheckoutBody, then the fields it passes. */
function routeInput(body: Record<string, unknown>) {
  const parsed = parseCheckoutBody(body);
  assert.ok(parsed.ok, "the route accepts the body");
  if (!parsed.ok) throw new Error("unreachable");
  return {
    user: { id: USER, email: "lawyer@example.test" },
    itemId: parsed.itemId,
    billing: parsed.billing,
    couponCode: parsed.couponCode ?? null,
    origin: "https://nezamy.sa",
    publishableKey: "pk_live_x",
    gatewayMode: "live" as const,
    vatPercent: 15,
  };
}

const writes = (log: FakeQuery[]) => log.filter((q) => q.op !== "select");

test("L-23 (owner 12-11): LAWYER30 at the START of the «إدارة المكتب» annual payment → 400 naming «المكتبة القانونية — شهري», a link to the lib-m1 checkout with the code kept, and its label", async () => {
  // he may type it in any letter case: the route normalises it
  for (const typed of ["LAWYER30", "lawyer30", " Lawyer30 "]) {
    const { client: admin, log } = db();
    const m = moyasar();
    const licence = { calls: 0 };
    const r = await startCheckoutWith(routeDeps(admin, m, licence), routeInput({ itemId: "lawyer-pro", billing: "yearly", couponCode: typed }));
    assert.deepEqual(r, { status: 400, body: EXPECTED }, typed);
    assert.notEqual((r.body as { error: string }).error, COUPON_NOT_FOR_ITEM_AR, "never the generic sentence");
    // nothing redeemed, written or charged: the code stays good for the library month
    assert.deepEqual(writes(log), [], `${typed}: no rpc, insert or update`);
    assert.equal(m.intents.length, 0);
    assert.equal(licence.calls, 0, "answered before the licence gate: a pending licence does not change it");
  }
});

test("L-23: the other office-management billings and the office + library bundle get the same named link", async () => {
  for (const [itemId, billing] of [["lawyer-pro", "quarterly"], ["lawyer-pro", "semiannual"], ["lawyer-bundle", "yearly"]] as const) {
    const { client: admin, log } = db();
    const r = await startCheckoutWith(routeDeps(admin), routeInput({ itemId, billing, couponCode: "LAWYER30" }));
    assert.deepEqual(r, { status: 400, body: EXPECTED }, `${itemId} ${billing}`);
    assert.deepEqual(writes(log), [], `${itemId} ${billing}`);
  }
});

test("L-23 / freeActivationCore: a campaign code never reaches the 0 SAR activation (step 3f) — the coupons table is never read, coupon_redeem_full_open never runs, even with a 100 % coupons row of the same name", async () => {
  for (const [itemId, billing] of [["lawyer-pro", "yearly"], ["lib-q1", "once"], ["lib-annual", "once"]] as const) {
    const { client: admin, log } = db();
    const r = await startCheckoutWith(routeDeps(admin), routeInput({ itemId, billing, couponCode: "LAWYER30" }));
    assert.deepEqual(r, { status: 400, body: EXPECTED }, `${itemId} ${billing}`);
    assert.equal(log.filter((q) => q.table === "coupons").length, 0, `${itemId}: step 3b never priced it`);
    assert.equal(log.filter((q) => q.op === "rpc" && q.table === "coupon_redeem_full_open").length, 0, `${itemId}: step 3f never ran`);
    assert.equal(log.filter((q) => q.op === "rpc").length, 0, `${itemId}: no rpc at all`);
  }
  // the contrast that makes the assertion mean something: without the campaign table
  // (20261215_10 not run) the same request falls to the ordinary coupons and reads the row
  // (a verified licence here, so the licence gate lets it on to the coupon)
  const { client: admin, log } = db("missing");
  const verified = { ...routeDeps(admin), licenceFacts: undefined };
  const contrast = await startCheckoutWith(verified, routeInput({ itemId: "lawyer-pro", billing: "yearly", couponCode: "LAWYER30" }));
  assert.ok(log.some((q) => q.table === "coupons"), `the ordinary path would have priced it (${contrast.status})`);
});
