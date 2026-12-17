/**
 * l20Campaign.test.ts — batch l20 «campaign» (owner package 28 Nov 2026:
 * LAWYER30 spec v3.4, README, file 01 §2 / L20-02, decision ٢٤٥). The code
 * half of T-LIB30-01..06 / 12 / 13 / 14 / 16; the SQL half is
 * supabase/tests/rls/l20_library_trial.test.sql (Docker).
 *
 * Negative controls (each was run and FAILED as expected, see the report):
 *   - LIBRARY_READ_MIN_POINTS = 50                         → "T-LIB30-12" fails;
 *   - checkoutCore step 2t removed                          → "T-LIB30-02 checkout" fails (the code reaches the ordinary coupons);
 *   - lib-m1 points 25 → 50 in DEFAULT_LIBRARY_PLAN_POINTS   → "T-LIB30-01" fails.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/library/l20Campaign.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fakeDb, type FakeHandler, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { startCheckoutWith, type CheckoutDeps, type CheckoutInput } from "../payments/checkoutCore.ts";
import { buildCatalog, quote } from "../payments/catalog.ts";
import { PRICE_BOOK, offeredBillings } from "../pricing/priceBook.ts";
import { createCouponAttemptBudget } from "../payments/couponAttempts.ts";
import { COUPON_INVALID_AR, COUPON_NOT_FOR_ITEM_AR, evaluateCoupon } from "../payments/couponRules.ts";
import { trialWrongPlaceReply } from "../payments/couponWrongPlace.ts";
import { parseCouponPreview, parseTrialActivation, trialActivationDoneAr } from "../payments/checkoutView.ts";
import { DEFAULT_LIBRARY_PLAN_POINTS, libraryPlanPointsIssue } from "../points/pointsSettings.ts";
import { LIBRARY_PLAN_DAYS } from "../libraryAccess.ts";
import {
  effectiveLibraryMinPoints,
  libraryPlanCheckoutGateLineAr,
  libraryPointsGateDecision,
  libraryPointsLowBeforeQuestion,
  LIBRARY_READ_MIN_POINTS,
} from "./pointsGate.ts";
import {
  activeLibraryTrialView,
  libraryTrialCampaignOpen,
  libraryTrialCheckoutHref,
  libraryTrialPreview,
  libraryTrialPricingHref,
  libraryTrialReplyFromAnswer,
  libraryTrialState,
  LIBRARY_TRIAL_ACTIVE_AR,
  LIBRARY_TRIAL_ALREADY_AR,
  LIBRARY_TRIAL_ARTICLE18_AR,
  LIBRARY_TRIAL_CLOSED_AR,
  LIBRARY_TRIAL_UNAVAILABLE_AR,
  LIBRARY_TRIAL_VERIFY_AR,
  LIBRARY_TRIAL_VERIFY_HREF,
  LIBRARY_TRIAL_VERIFY_PENDING_AR,
  pickShownCampaign,
  redeemLibraryTrialWith,
  type LibraryTrialCampaignRow,
} from "./libraryTrialCore.ts";
import { librarySegments, librarySegmentsTotalDays } from "./librarySegments.ts";
import { dueTrialStep, planTrialFollowups } from "./libraryTrialFollowups.ts";
import { LIBRARY_GRANT_TOPUP_OFF, grantPointsTopupNoticeAr } from "./grantPointsTopup.ts";

const NOW = new Date("2026-12-16T08:00:00.000Z");
const USER = "00000000-0000-0000-0000-0000000020c1";
const RED = "00000000-0000-0000-0000-0000000020d1";
const RANKS = { free: 0, shield: 1, ai: 2, pro: 3, max: 4, corp: 5, enterprise: 6 } as const;
const CATALOG = buildCatalog(PRICE_BOOK);
const ROOT = join(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

/** The campaign row as an operator opens it (the code is the row's, typed here as test data only). */
const CAMPAIGN: LibraryTrialCampaignRow = {
  id: "00000000-0000-0000-0000-0000000020ca",
  slug: "library_30d_launch_v3",
  coupon_code: "TRIALCODE30",
  plan_ref: "lib-m1",
  trial_days: 30,
  fallback_ai_points: 25,
  starts_at: "2026-12-01T00:00:00.000Z",
  ends_at: "2027-01-31T20:59:59.000Z",
  max_redemptions: null,
  is_active: true,
};

// ── T-LIB30-01: lib-m1 and the four library prices / points ─────────────────

test("T-LIB30-01: lib-m1 = 1,199 before VAT, 30 days, billed once (119,900 halalas; 1,378.85 with VAT); four library plans 1,199 / 1,990 / 3,790 / 6,990", () => {
  const m1 = PRICE_BOOK["lib-m1"];
  assert.equal(m1.kind, "library");
  assert.deepEqual(offeredBillings(m1), ["once"]);
  assert.equal(m1.prices.once?.sar, 1199);
  assert.equal(m1.libraryDays, 30);
  assert.equal(m1.libraryPlanRef, "lib-m1");
  const q = quote("lib-m1", "once", CATALOG, NOW, 15);
  assert.ok(q.ok);
  assert.equal(q.netHalalas, 119_900);
  assert.equal(q.vatHalalas, 17_985);
  assert.equal(q.totalHalalas, 137_885);
  assert.deepEqual(["lib-m1", "lib-q1", "lib-q2", "lib-annual"].map((id) => PRICE_BOOK[id].prices.once?.sar), [1199, 1990, 3790, 6990]);
  assert.equal(LIBRARY_PLAN_DAYS["lib-m1"], 30);
});

test("T-LIB30-01: library-assistant points lib-m1 25 < lib-q1 50 < lib-q2 120 < lib-annual 300; the admin validator accepts lib-m1", () => {
  assert.deepEqual(
    { m1: DEFAULT_LIBRARY_PLAN_POINTS["lib-m1"], q1: DEFAULT_LIBRARY_PLAN_POINTS["lib-q1"], q2: DEFAULT_LIBRARY_PLAN_POINTS["lib-q2"], y: DEFAULT_LIBRARY_PLAN_POINTS["lib-annual"] },
    { m1: 25, q1: 50, q2: 120, y: 300 },
  );
  assert.equal(libraryPlanPointsIssue({ "lib-m1": 25, "lib-q1": 50 }), null);
});

test("T-LIB30-01: the /pricing library cards are the four plans, monthly first, in both languages", () => {
  // read as source (pricing.library.ts imports without extensions, so node cannot load it)
  const src = read("constants/pricing/pricing.library.ts");
  const ids = [...src.matchAll(/^ {6}id: "(lib-[a-z0-9-]+)",$/gm)].map((m) => m[1]).filter((id) => !id.startsWith("lib-firm-"));
  assert.deepEqual(ids, ["lib-m1", "lib-q1", "lib-q2", "lib-annual", "lib-m1", "lib-q1", "lib-q2", "lib-annual"], "ar then en");
  assert.ok(src.includes('ctaHref: "/laws/subscribe?plan=lib-m1"'));
  assert.ok(src.includes('libraryPlanPointsLine("lib-m1", "ar")') && src.includes('libraryPlanPointsLine("lib-m1", "en")'));
});

// ── T-LIB30-04: the ordinary coupon rules are untouched ─────────────────────

test("T-LIB30-04: an ordinary 100 % coupon row is still capped by its own max_discount_pct (25 by default) — couponRules is unchanged", () => {
  const row = {
    id: "c", code: "ANYCODE", discount_type: "percentage", discount_value: "100", min_order_amount: "0",
    eligible_user_types: [], max_uses: null, used_count: 0, valid_from: null, valid_until: null, active: true,
    max_discount_pct: "25", excluded_kinds: ["topup", "service"],
  };
  const d = evaluateCoupon(row, { netHalalas: 119_900, kind: "library", userType: "lawyer", alreadyUsed: false, itemDiscounted: false, hasEarlierPaidOrder: false, itemId: "lib-m1", now: NOW });
  assert.deepEqual(d, { ok: true, discountHalalas: 29_975 });
  assert.ok(read("lib/payments/couponRules.ts").includes("const DEFAULT_PCT = 25;"));
});

// ── T-LIB30-12 / L20-02: reading needs no points ─────────────────────────────

test("T-LIB30-12 (L20-02 / ٢٤٥): the read minimum is 0 whatever the setting — a subscriber with 0 points reads; no warning, no checkout gate line", () => {
  assert.equal(LIBRARY_READ_MIN_POINTS, 0);
  assert.equal(effectiveLibraryMinPoints(), 0);
  const min = effectiveLibraryMinPoints();
  assert.deepEqual(libraryPointsGateDecision({ isAdmin: false, planRefs: ["lib-m1"], balance: 0, minPoints: min }), { gated: false, locked: false });
  assert.equal(libraryPointsLowBeforeQuestion(5, min, 5), false);
  assert.equal(libraryPlanCheckoutGateLineAr(25, min, 5), null);
  const server = read("lib/library/pointsGateServer.ts");
  assert.match(server, /export async function readLibraryMinPoints\(\): Promise<number> \{\n  return effectiveLibraryMinPoints\(\);\n\}/);
  assert.ok(!server.includes('.eq("key", LIBRARY_MIN_POINTS_SETTING)'), "the stored setting can no longer re-open the gate");
});

test("L20-02: an admin grant tops nothing up (gate_off, no points sentence); no public copy states the 50-point rule", () => {
  assert.equal(LIBRARY_GRANT_TOPUP_OFF.status, "gate_off");
  assert.equal(grantPointsTopupNoticeAr(LIBRARY_GRANT_TOPUP_OFF), null);
  for (const rel of ["lib/founder/founderTerms.ts", "app/laws/subscribe/page.tsx", "app/api/ai/libraryAiRefusalText.ts"]) {
    assert.doesNotMatch(read(rel), /ألا ينزل رصيدك عن|لا يقل عن \$\{|مشروط ببقاء رصيدك|stays at \$\{/, rel);
  }
});

// ── the campaign row, the countdown and the page states ─────────────────────

test("T-LIB30-06: the window is the server's — open inside [starts_at, ends_at), closed at ends_at; the countdown view carries endsAt + serverNow", () => {
  assert.equal(libraryTrialCampaignOpen(CAMPAIGN, NOW), true);
  assert.equal(libraryTrialCampaignOpen(CAMPAIGN, new Date(CAMPAIGN.ends_at)), false);
  assert.equal(libraryTrialCampaignOpen({ ...CAMPAIGN, is_active: false }, NOW), false);
  const view = activeLibraryTrialView(CAMPAIGN, NOW);
  assert.ok(view.active);
  assert.equal(view.endsAt, "2027-01-31T20:59:59.000Z");
  assert.equal(view.serverNow, NOW.toISOString());
  assert.equal(view.checkoutHref, "/checkout?item=lib-m1&billing=once&coupon=TRIALCODE30");
  assert.deepEqual(activeLibraryTrialView({ ...CAMPAIGN, ends_at: "2026-12-01T00:00:01Z" }, NOW), { active: false, serverNow: NOW.toISOString() });
  assert.equal(pickShownCampaign([{ ...CAMPAIGN, is_active: false }], NOW), null);
  assert.equal(libraryTrialCheckoutHref("X Y"), "/checkout?item=lib-m1&billing=once&coupon=X%20Y");
});

test("/laws-offer states (spec §3): guest, ineligible (Article 18), verify, eligible, active, redeemed, library_active, closed", () => {
  const base = { signedIn: true, userType: "lawyer", practiceKind: "advocate", verificationStatus: "verified", redemptionEndsAt: null, libraryActive: false };
  assert.equal(libraryTrialState(true, { ...base, signedIn: false, userType: null }, NOW), "guest");
  assert.equal(libraryTrialState(true, base, NOW), "eligible");
  assert.equal(libraryTrialState(true, { ...base, practiceKind: "consultant" }, NOW), "ineligible");
  for (const t of ["individual", "firm", "corporate", "government", "ngo", "provider", "micro"]) {
    assert.equal(libraryTrialState(true, { ...base, userType: t }, NOW), "ineligible", t);
  }
  assert.equal(libraryTrialState(true, { ...base, verificationStatus: "pending" }, NOW), "verify");
  assert.equal(libraryTrialState(true, { ...base, libraryActive: true }, NOW), "library_active");
  assert.equal(libraryTrialState(true, { ...base, redemptionEndsAt: "2027-01-10T00:00:00Z", libraryActive: true }, NOW), "trial_active");
  assert.equal(libraryTrialState(false, { ...base, redemptionEndsAt: "2026-12-10T00:00:00Z" }, NOW), "redeemed");
  assert.equal(libraryTrialState(false, base, NOW), "closed");
});

test("T-LIB30-03: Article 18 — the owner's sentence and the account's own /pricing tab", () => {
  assert.equal(LIBRARY_TRIAL_ARTICLE18_AR, "هذا العرض مخصّص حصراً للمحامين المرخّصين الممارسين التزاماً بالمادة ١٨ من نظام المحاماة السعودي.");
  assert.equal(libraryTrialPricingHref("individual"), "/pricing?audience=individuals");
  assert.equal(libraryTrialPricingHref("firm"), "/pricing?audience=firms");
  assert.equal(libraryTrialPricingHref("corporate"), "/pricing?audience=companies");
  assert.equal(libraryTrialPricingHref("lawyer"), "/pricing?audience=lawyers", "a consultant is a lawyer account");
  assert.equal(libraryTrialPricingHref(null), "/pricing");
});

// ── the preview and the redemption answer ───────────────────────────────────

test("preview: the campaign's plan → 1,199 → 100 % → 0 (freeActivation + trial); another item → not for this item; a non-lawyer → Article 18; closed → closed", () => {
  const ok = libraryTrialPreview(CAMPAIGN, { itemId: "lib-m1", billing: "once", userType: "lawyer", listNet: 119_900, now: NOW });
  assert.equal(ok.status, 200);
  const preview = parseCouponPreview(ok.body);
  assert.ok(preview?.freeActivation && preview.trial, JSON.stringify(ok.body));
  assert.deepEqual([preview.listNet, preview.discount, preview.total], [119_900, 119_900, 0]);
  for (const itemId of ["lib-q1", "lib-annual", "lawyer-founder-2026"]) {
    const r = libraryTrialPreview(CAMPAIGN, { itemId, billing: "once", userType: "lawyer", listNet: 1, now: NOW });
    assert.equal(r.status, 400, itemId);
    assert.equal((r.body as { error: string }).error, COUPON_NOT_FOR_ITEM_AR);
  }
  const ind = libraryTrialPreview(CAMPAIGN, { itemId: "lib-m1", billing: "once", userType: "individual", listNet: 119_900, now: NOW });
  assert.equal(ind.status, 403);
  assert.deepEqual(ind.body, { error: LIBRARY_TRIAL_ARTICLE18_AR, code: "trial_not_advocate", pricingHref: "/pricing?audience=individuals" });
  const closed = libraryTrialPreview({ ...CAMPAIGN, is_active: false }, { itemId: "lib-m1", billing: "once", userType: "lawyer", listNet: 119_900, now: NOW });
  assert.equal(closed.status, 409);
  assert.equal((closed.body as { error: string }).error, LIBRARY_TRIAL_CLOSED_AR);
});

test("T-LIB30-02 / 05: the SQL answer → the reply (ok, already, licence, Article 18, full, running library, closed, unknown → 503)", () => {
  const ctx = { userType: "lawyer", labelAr: "المكتبة القانونية — شهري", listNet: 119_900 };
  const ok = libraryTrialReplyFromAnswer({ ok: true, redemption_id: RED, campaign: "library_30d_launch_v3", coupon_code: "TRIALCODE30", plan_ref: "lib-m1", trial_days: 30, starts_at: NOW.toISOString(), ends_at: "2027-01-15T08:00:00.000Z", free_questions_left: 10, fallback_points: 0 }, ctx);
  assert.equal(ok.status, 201);
  const done = parseTrialActivation(ok.body);
  assert.ok(done);
  assert.equal(done.trialDays, 30);
  const lines = trialActivationDoneAr(done);
  // l24 (owner item ١١ place ٣): the done text OPENS with «مجاناً بالكامل (٠ ر.س)»
  assert.ok(lines[0].startsWith("تم التفعيل مجاناً بالكامل (٠ ر.س): «"), lines[0]);
  assert.match(lines[0], /لمدة ٣٠ يوماً/);
  assert.match(lines[0], /دون بطاقة ودون أي تجديد تلقائي/);
  assert.equal(lines[1], "وفّرت ١٬١٩٩ ر.س قبل الضريبة.");
  assert.match(lines[2], /١٠ أسئلة ترحيبية مجانية/);
  const back = parseTrialActivation(libraryTrialReplyFromAnswer({ ok: true, redemption_id: RED, trial_days: 30, starts_at: NOW.toISOString(), ends_at: "2027-01-15T08:00:00Z", free_questions_left: 2, fallback_points: 25 }, ctx).body);
  assert.match(trialActivationDoneAr(back!)[2], /٢٥ نقطة لمساعد المكتبة/);
  const pairs: Array<[unknown, number, string]> = [
    [{ ok: false, error: "already_redeemed" }, 409, LIBRARY_TRIAL_ALREADY_AR],
    [{ ok: false, error: "license_verification_required", verification_status: "pending" }, 403, LIBRARY_TRIAL_VERIFY_PENDING_AR],
    [{ ok: false, error: "not_advocate_lawyer", user_type: "lawyer", practice_kind: "consultant" }, 403, LIBRARY_TRIAL_ARTICLE18_AR],
    [{ ok: false, error: "library_active" }, 409, LIBRARY_TRIAL_ACTIVE_AR],
    [{ ok: false, error: "campaign_closed_or_invalid_coupon", reason: "closed" }, 409, LIBRARY_TRIAL_CLOSED_AR],
    [{ ok: false, error: "campaign_closed_or_invalid_coupon", reason: "invalid" }, 400, COUPON_INVALID_AR],
    [{ ok: false, error: "campaign_closed" }, 409, LIBRARY_TRIAL_CLOSED_AR],
    [{ ok: false, error: "invalid_coupon" }, 400, COUPON_INVALID_AR],
    [{ ok: false, error: "something_new" }, 503, LIBRARY_TRIAL_UNAVAILABLE_AR],
    [{ ok: true, redemption_id: "not-a-uuid" }, 503, LIBRARY_TRIAL_UNAVAILABLE_AR],
    [null, 503, LIBRARY_TRIAL_UNAVAILABLE_AR],
  ];
  for (const [answer, status, error] of pairs) {
    const r = libraryTrialReplyFromAnswer(answer, ctx);
    assert.equal(r.status, status, JSON.stringify(answer));
    assert.equal((r.body as { error: string }).error, error, JSON.stringify(answer));
  }
});

test("redeemLibraryTrialWith: a non-lawyer and a refused test account never reach the SQL; a missing function → 503, nothing granted", async () => {
  const calls: FakeQuery[] = [];
  const admin = fakeDb((q) => {
    calls.push(q);
    if (q.op === "rpc") return { error: { code: "PGRST202" } };
    return undefined;
  }).client;
  const base = { userId: USER, code: "TRIALCODE30", campaign: CAMPAIGN, labelAr: "x", listNet: 119_900 };
  const ind = await redeemLibraryTrialWith({ admin }, { ...base, userType: "individual" });
  assert.equal(ind.status, 403);
  const test1 = await redeemLibraryTrialWith({ admin, testAccountRefusal: async () => ({ status: 403, error: "تجريبي" }) }, { ...base, userType: "lawyer" });
  assert.equal(test1.status, 403);
  assert.equal(calls.length, 0, "no SQL for either");
  const missing = await redeemLibraryTrialWith({ admin }, { ...base, userType: "lawyer", attribution: { utmSource: "whatsapp", utmCampaign: "bad value!" } });
  assert.equal(missing.status, 503);
  assert.deepEqual(calls[0].payload, { p_user_id: USER, p_coupon: "TRIALCODE30", p_utm_source: "whatsapp", p_utm_campaign: null, p_ctwa_clid: null });
});

// ── T-LIB30-02 / 03 / 04 at checkout (step 2t) ──────────────────────────────

function db(o: { userType?: string; campaign?: LibraryTrialCampaignRow | null; answer?: unknown } = {}, over?: FakeHandler) {
  return fakeDb((q) => {
    const r = over?.(q);
    if (r) return r;
    if (q.table === "profiles") return { data: { user_type: o.userType ?? "lawyer" } };
    if (q.table === "verified_library_trial_campaign") return { data: o.campaign === null ? [] : [o.campaign ?? CAMPAIGN] };
    if (q.table === "payment_orders" && q.op === "select") return { data: [] };
    if (q.op === "rpc" && q.table === "is_test_account") return { data: false };
    if (q.op === "rpc" && q.table === "redeem_verified_lawyer_trial_coupon") {
      return { data: o.answer ?? { ok: true, redemption_id: RED, campaign: CAMPAIGN.slug, coupon_code: CAMPAIGN.coupon_code, plan_ref: "lib-m1", trial_days: 30, starts_at: NOW.toISOString(), ends_at: "2027-01-15T08:00:00.000Z", free_questions_left: 10, fallback_points: 0 } };
    }
    if (q.table === "coupons") return { data: null };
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
const input = (over: Partial<CheckoutInput> = {}): CheckoutInput => ({
  vatPercent: 15,
  user: { id: USER, email: "buyer@example.test" },
  itemId: "lib-m1",
  billing: "once",
  origin: "https://nezamy.sa",
  publishableKey: "pk_test_x",
  couponCode: "TRIALCODE30",
  gatewayMode: "live",
  ...over,
});
const deps = (admin: CheckoutDeps["admin"], m = moyasar(), extra: Partial<CheckoutDeps> = {}): CheckoutDeps => ({
  admin, client: m.client, now: () => NOW, catalog: CATALOG, book: PRICE_BOOK, ranks: RANKS, attempts: createCouponAttemptBudget(), ...extra,
});
const rpcs = (log: FakeQuery[], fn: string) => log.filter((q) => q.op === "rpc" && q.table === fn);

test("T-LIB30-02 checkout: the campaign code on lib-m1 → 201 {trialActivation} at 0 SAR — no Moyasar, no payment_orders row, no ordinary coupon read", async () => {
  const { client, log } = db();
  const m = moyasar();
  const r = await startCheckoutWith(deps(client, m), input());
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const done = parseTrialActivation(r.body);
  assert.ok(done, JSON.stringify(r.body));
  assert.equal(done.listNet, 119_900);
  assert.equal(done.labelAr, "المكتبة القانونية — شهري");
  assert.equal(m.intents.length, 0);
  assert.equal(log.filter((q) => q.table === "payment_orders" && q.op !== "select").length, 0);
  assert.equal(log.filter((q) => q.table === "coupons").length, 0, "the trial code never reaches the ordinary coupons");
  const call = rpcs(log, "redeem_verified_lawyer_trial_coupon")[0].payload as Record<string, unknown>;
  assert.equal(call.p_user_id, USER);
  assert.equal(call.p_coupon, "TRIALCODE30");
  assert.equal(rpcs(log, "is_test_account").length, 1, "the test-account rule runs first (live mode)");
});

test("T-LIB30-04 checkout: the campaign code on lib-q1 / lib-annual → «لا ينطبق على هذا المنتج» naming the campaign's plan (L-23), nothing redeemed; on the founder plan → no coupon at all", async () => {
  for (const itemId of ["lib-q1", "lib-annual"]) {
    const { client, log } = db();
    const r = await startCheckoutWith(deps(client), input({ itemId }));
    assert.equal(r.status, 400, itemId);
    // L-23 (owner package 12-10): the plan is named and linked (couponWrongPlace.test.ts)
    assert.deepEqual(r.body, trialWrongPlaceReply(CAMPAIGN).body);
    assert.match((r.body as { error: string }).error, /لا ينطبق على هذا المنتج/);
    assert.equal(rpcs(log, "redeem_verified_lawyer_trial_coupon").length, 0);
  }
  const { client, log } = db();
  const f = await startCheckoutWith(deps(client), input({ itemId: "lawyer-founder-2026" }));
  assert.equal(f.status, 400);
  assert.equal(rpcs(log, "redeem_verified_lawyer_trial_coupon").length, 0);
});

test("T-LIB30-03 checkout: a firm / corporate account → Article 18 + its /pricing tab, nothing redeemed", async () => {
  for (const [t, tab] of [["firm", "firms"], ["corporate", "companies"]] as const) {
    const { client, log } = db({ userType: t });
    const r = await startCheckoutWith(deps(client), input());
    assert.equal(r.status, 403, t);
    assert.deepEqual(r.body, { error: LIBRARY_TRIAL_ARTICLE18_AR, code: "trial_not_advocate", pricingHref: `/pricing?audience=${tab}` });
    assert.equal(rpcs(log, "redeem_verified_lawyer_trial_coupon").length, 0);
  }
});

test("checkout: the account-type library lock still applies to the free month", async () => {
  const { client, log } = db();
  const r = await startCheckoutWith(deps(client, moyasar(), { libraryAccountAllowed: async () => false }), input());
  assert.equal(r.status, 403);
  assert.equal(rpcs(log, "redeem_verified_lawyer_trial_coupon").length, 0);
});

test("l20 fixer (review L-2): his open lib-m1 order is closed only after the free month is granted — a refused trial leaves it as it was", async () => {
  const OPEN_ORDER = { id: "00000000-0000-0000-0000-0000000020o1", item_id: "lib-m1", status: "initiated", moyasar_intent_id: "pi_open", moyasar_payment_id: null };
  const run = async (answer?: unknown) => {
    const { client, log } = db(answer === undefined ? {} : { answer }, (q) =>
      q.table === "payment_orders" && q.op === "select" ? { data: [OPEN_ORDER] } : undefined,
    );
    const cancelled: string[] = [];
    const m = moyasar();
    (m.client as unknown as { cancelIntent: (id: string) => Promise<unknown> }).cancelIntent = async (id: string) => {
      cancelled.push(id);
      return { ok: true as const, data: { id, status: "canceled" } };
    };
    const r = await startCheckoutWith(deps(client, m), input());
    const closes = log.filter((q) => q.table === "payment_orders" && q.op === "update");
    return { r, cancelled, closes };
  };
  for (const refusal of [
    { ok: false, error: "already_redeemed" },
    { ok: false, error: "license_verification_required", verification_status: "pending" },
    { ok: false, error: "library_active" },
    { ok: false, error: "campaign_closed" },
  ]) {
    const no = await run(refusal);
    assert.notEqual(no.r.status, 201, refusal.error);
    assert.deepEqual(no.cancelled, [], `${refusal.error}: his open intent is not cancelled`);
    assert.equal(no.closes.length, 0, `${refusal.error}: his open order is not closed`);
  }
  // negative control: granted → the open order of the item is closed (intent cancelled first), as before
  const yes = await run();
  assert.equal(yes.r.status, 201);
  assert.deepEqual(yes.cancelled, ["pi_open"]);
  assert.equal(yes.closes.length, 1);
  assert.deepEqual(yes.closes[0].payload, { status: "cancelled" });
});

test("checkout: no campaign has this code → the ordinary coupon path (unchanged)", async () => {
  const { client, log } = db({ campaign: null });
  const r = await startCheckoutWith(deps(client), input({ couponCode: "OTHER10" }));
  assert.equal(r.status, 400);
  assert.equal((r.body as { error: string }).error, COUPON_INVALID_AR);
  assert.ok(log.some((q) => q.table === "coupons"), "the ordinary coupons were read");
});

// ── T-LIB30-13 / 14: segments ───────────────────────────────────────────────

test("T-LIB30-13 / 14: the free month then the founder year (365 days after it) — two segments, 395 days in all", () => {
  const start = Date.parse("2026-12-06T08:00:00Z");
  const trialEnd = new Date(start + 30 * 86_400_000).toISOString();
  const founderEnd = new Date(Date.parse(trialEnd) + 365 * 86_400_000).toISOString();
  const segs = librarySegments([
    { id: "f", plan_ref: "lib-founder", source: "purchase", starts_at: trialEnd, ends_at: founderEnd },
    { id: "t", plan_ref: "lib-m1", source: "campaign_trial", starts_at: new Date(start).toISOString(), ends_at: trialEnd },
    { id: "old", plan_ref: "lib-q1", source: "purchase", starts_at: "2026-01-01T00:00:00Z", ends_at: "2026-04-01T00:00:00Z" },
    { id: "rev", plan_ref: "lib-admin", source: "admin", starts_at: "2026-12-01T00:00:00Z", ends_at: "2027-12-01T00:00:00Z", revoked_at: "2026-12-02T00:00:00Z" },
  ], NOW);
  assert.deepEqual(segs.map((s) => [s.kind, s.labelAr, s.days, s.status]), [
    ["trial", "الشهر المجاني للمكتبة القانونية", 30, "active"],
    ["founder", "باقة المحامي المؤسس", 365, "upcoming"],
  ]);
  assert.equal(segs[0].daysLeft, 20, "upgraded on day 10: 20 days of the free month left");
  assert.equal(segs[1].daysLeft, 365);
  assert.equal(librarySegmentsTotalDays(segs), 395);
  assert.deepEqual(librarySegments([{ id: "x", plan_ref: "lib-m1", source: "purchase", starts_at: "2027-06-01T00:00:00Z", ends_at: "2027-07-01T00:00:00Z" }], NOW).map((s) => s.status), ["upcoming"]);
  // a gap ends the chain
  assert.equal(librarySegments([
    { id: "a", plan_ref: "lib-m1", source: "campaign_trial", starts_at: "2026-12-01T00:00:00Z", ends_at: "2026-12-31T00:00:00Z" },
    { id: "b", plan_ref: "lib-q1", source: "purchase", starts_at: "2027-02-01T00:00:00Z", ends_at: "2027-05-01T00:00:00Z" },
  ], NOW).length, 1);
});

// ── T-LIB30-16: the follow-ups ──────────────────────────────────────────────

test("T-LIB30-16: day 0 / 8 / 23 / 28 — the most advanced due step once; nothing after a stop, nothing for a founder member but the welcome; day 8 only while the founder sale runs", () => {
  const at = (days: number) => new Date(Date.parse("2026-12-01T06:00:00Z") + days * 86_400_000);
  const row = { id: RED, user_id: USER, granted_starts_at: "2026-12-01T06:00:00Z", granted_ends_at: "2026-12-31T06:00:00Z", followups_stopped_at: null };
  assert.deepEqual([0, 5, 8, 20, 23, 27, 28, 29].map((d) => dueTrialStep(row, at(d))), ["day0", "day0", "day8", "day8", "day23", "day23", "day28", "day28"]);
  assert.equal(dueTrialStep(row, at(30)), null, "the month is over");
  const ctx = { sent: new Set<string>(), founders: new Set<string>(), founderSaleOpen: true };
  assert.deepEqual(planTrialFollowups([row], { ...ctx, now: at(0) }).map((n) => n.step), ["day0"]);
  assert.deepEqual(planTrialFollowups([row], { ...ctx, now: at(0), sent: new Set([`${RED}:day0`]) }), [], "never twice");
  assert.deepEqual(planTrialFollowups([{ ...row, followups_stopped_at: "2026-12-02T00:00:00Z" }], { ...ctx, now: at(23) }), [], "«إيقاف العروض»");
  assert.deepEqual(planTrialFollowups([row], { ...ctx, now: at(23), founders: new Set([USER]) }), [], "upgraded: no reminders");
  assert.deepEqual(planTrialFollowups([row], { ...ctx, now: at(9), founderSaleOpen: false }), [], "no founder bridge while the sale is closed");
  const d28 = planTrialFollowups([row], { ...ctx, now: at(28) })[0];
  assert.equal(d28.step, "day28");
  assert.match(d28.body, /مجلدات «مكتبتي» وملاحظاتك محفوظة/);
  for (const n of [0, 8, 23, 28].map((d) => planTrialFollowups([row], { ...ctx, now: at(d) })[0])) {
    assert.doesNotMatch(n.body, /[0-9]/, "no Latin digits / invented figures in the copy");
  }
});

// ── source contracts ─────────────────────────────────────────────────────────

test("no coupon code is written in code (the campaign row holds it); the SQL seeds it", () => {
  for (const rel of ["lib/library/libraryTrialCore.ts", "lib/payments/checkoutCore.ts", "app/api/v1/coupons/validate/route.ts", "app/api/v1/library/trial/route.ts"]) {
    assert.doesNotMatch(read(rel), /["'`][^"'`\n]*LAWYER30[^"'`\n]*["'`]/i, rel);
  }
  const sql = readFileSync(join(ROOT, "..", "supabase", "migrations", "20261215_10_verified_library_trial.sql"), "utf8");
  assert.match(sql, /'library_30d_launch_v3', 'LAWYER30', 'lib-m1', 30, 25, t, t, false/, "seeded closed, the owner's code");
});

test("checkout step 2t sits before the ordinary coupon (3b) and the audience check", () => {
  const src = read("lib/payments/checkoutCore.ts");
  const at2t = src.indexOf("const trial = await findLibraryTrialCampaign(admin, input.couponCode);");
  const at3b = src.indexOf("const priced = await priceWithCoupon(admin, {");
  const atAudience = src.indexOf("if (!buyerAllowed(known, userType)) return fail(403, AUDIENCE_REFUSED_AR);");
  assert.ok(at2t > 0 && at2t < at3b && at2t < atAudience);
});

test("merge review I-3: a LAWYER30 refusal for a licence «pending» with no photo asks for the photo, with the verify link", async () => {
  const run = async (photo: { path?: string | null; signup?: boolean; profileError?: boolean }, answer: Record<string, unknown> = { ok: false, error: "license_verification_required", verification_status: "pending" }) => {
    const calls: FakeQuery[] = [];
    const admin = fakeDb((q) => {
      calls.push(q);
      if (q.op === "rpc" && q.table === "redeem_verified_lawyer_trial_coupon") return { data: answer };
      if (q.table === "lawyer_profiles") return photo.profileError ? { error: { code: "08006" } } : { data: { licence_image_path: photo.path ?? null } };
      if (q.table === "lawyer_licence_images") return { data: photo.signup ? [{ user_id: USER }] : [] };
      return undefined;
    }).client;
    const r = await redeemLibraryTrialWith({ admin }, { userId: USER, userType: "lawyer", code: "TRIALCODE30", campaign: CAMPAIGN, labelAr: "x", listNet: 119_900 });
    return { r, photoReads: calls.filter((q) => q.table === "lawyer_profiles" || q.table === "lawyer_licence_images").length };
  };
  // no photo yet: nothing is under review — the upload sentence and the verify link
  const none = await run({});
  assert.equal(none.r.status, 403);
  assert.equal((none.r.body as { error: string }).error, LIBRARY_TRIAL_VERIFY_AR);
  assert.equal((none.r.body as { verifyHref?: string }).verifyHref, LIBRARY_TRIAL_VERIFY_HREF);
  // a photo on file (the sign-up photo or the profile one): under review, as before
  for (const photo of [{ signup: true }, { path: "u/licence.png" }]) {
    const held = await run(photo);
    assert.equal((held.r.body as { error: string }).error, LIBRARY_TRIAL_VERIFY_PENDING_AR, JSON.stringify(photo));
    assert.equal((held.r.body as { verifyHref?: string }).verifyHref, undefined);
  }
  // the photo could not be read: «pending» kept, never a guessed «no photo»
  assert.equal(((await run({ profileError: true })).r.body as { error: string }).error, LIBRARY_TRIAL_VERIFY_PENDING_AR);
  // any other answer reads no photo
  assert.equal((await run({}, { ok: false, error: "already_redeemed" })).photoReads, 0);
});
