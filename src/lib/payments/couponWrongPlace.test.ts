/**
 * couponWrongPlace.test.ts — a code used in the wrong place (owner package
 * 12-10):
 *   L-23 — the free-month campaign code (LAWYER30) on a product it does not
 *          cover used to answer the generic «كود الخصم لا ينطبق على هذا
 *          المنتج» (checkoutCore 2t, libraryTrialPreview). Now it names the
 *          campaign's plan (the catalog label of plan_ref) and links to its
 *          checkout with the code: «المستخدم ينتقل للباقة الصحيحة بنقرة».
 *   L-30 — any code in the wrong place names where it belongs when the row
 *          makes it knowable, links there, and consumes nothing — at the
 *          checkout's code box (preview + start), the billing gift box, and
 *          the activation button: «الكود يبقى صالحاً بعد المحاولة الخاطئة».
 * The campaign code is never written here: the test row's code is test data
 * (couponCodeLiterals.test.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { fakeDb, type FakeQuery } from "./fakeDb.test-helper.ts";
import { startCheckoutWith, type CheckoutDeps, type CheckoutInput } from "./checkoutCore.ts";
import { buildCatalog, PAYABLE_ITEMS } from "./catalog.ts";
import { PRICE_BOOK } from "../pricing/priceBook.ts";
import { createCouponAttemptBudget } from "./couponAttempts.ts";
import {
  COUPON_WRONG_PLACE_CODE,
  DISCOUNT_KIND_PLACES,
  GIFT_BOX_HREF,
  LIBRARY_PLACE_AR,
  POINTS_PLACE_AR,
  couponGoToAr,
  couponMeantForAr,
  discountCodeNoteAr,
  discountCodePlace,
  discountNotForItemReply,
  trialWrongPlaceReply,
  wrongPlaceBoxReply,
  wrongPlaceCheckoutReply,
} from "./couponWrongPlace.ts";
import { validateCouponWith } from "./couponServer.ts";
import { DISCOUNT_CODE_NOTE_AR, redeemCouponWith } from "./couponRedeemCore.ts";
import { COUPON_INVALID_AR, COUPON_NOT_FOR_ITEM_AR, GRANT_CODE_AT_CHECKOUT_AR, GRANT_CODE_AT_CHECKOUT_CODE } from "./couponRules.ts";
import { PRICING_HREF, PRICING_LINK_AR } from "./accountCouponView.ts";
import { libraryTrialPreview, type LibraryTrialCampaignRow } from "../library/libraryTrialCore.ts";

const NOW = new Date("2026-12-16T08:00:00.000Z");
const USER = "00000000-0000-0000-0000-000000000l23";
const RANKS = { free: 0, shield: 1, ai: 2, pro: 3, max: 4, corp: 5, enterprise: 6 } as const;
const CATALOG = buildCatalog(PRICE_BOOK);
const SRC = join(import.meta.dirname, "..", "..");
const read = (...p: string[]) => readFileSync(join(SRC, ...p), "utf8").replace(/\r\n/g, "\n");
const codeOnly = (s: string) =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("//"))
    .join("\n");

const CAMPAIGN: LibraryTrialCampaignRow = {
  id: "00000000-0000-0000-0000-0000000023ca",
  slug: "library_30d_test",
  coupon_code: "TRIALCODE30",
  plan_ref: "lib-m1",
  trial_days: 30,
  fallback_ai_points: 25,
  starts_at: "2026-12-01T00:00:00.000Z",
  ends_at: "2027-01-31T20:59:59.000Z",
  max_redemptions: null,
  is_active: true,
};
const LIB_M1 = PAYABLE_ITEMS["lib-m1"].labelAr;
const TRIAL_HREF = "/checkout?item=lib-m1&billing=once&coupon=TRIALCODE30";

// the client's own link guards, read from source (MoyasarCheckout.safeLink, RedeemCodeBox.safeHref)
function clientLinkPatterns(): RegExp[] {
  const out: RegExp[] = [];
  for (const file of [["components", "payments", "MoyasarCheckout.tsx"], ["components", "payments", "RedeemCodeBox.tsx"]]) {
    const m = read(...file).match(/\/\^\\\/\[a-z0-9\/\?=&_-\]\*\$\/i/);
    assert.ok(m, `${file.join("/")}: the link guard`);
    out.push(new RegExp("^\\/[a-z0-9/?=&_-]*$", "i"));
  }
  return out;
}
/** The App Router page a same-site link opens. */
function routeExists(href: string): boolean {
  const path = href.split("?")[0].replace(/^\//, "");
  return existsSync(join(SRC, "app", ...path.split("/").filter(Boolean), "page.tsx"));
}
function assertLinkWorks(href: string) {
  for (const re of clientLinkPatterns()) assert.ok(re.test(href) && !href.startsWith("//"), `the client shows ${href}`);
  assert.ok(routeExists(href), `a page answers ${href}`);
}

// ── the reply ───────────────────────────────────────────────────────────────

test("L-23 wrongPlaceCheckoutReply: names the item by its catalog label, links to its checkout with the code; nothing for an item not sold", () => {
  const r = wrongPlaceCheckoutReply("TRIALCODE30", "lib-m1", "once");
  assert.deepEqual(r, {
    status: 400,
    body: { error: couponMeantForAr(LIB_M1), code: COUPON_WRONG_PLACE_CODE, href: TRIAL_HREF, hrefLabel: couponGoToAr(LIB_M1) },
  });
  assert.ok(r!.body.error.includes(`«${LIB_M1}»`), "the plan is named");
  assert.match(r!.body.error, /لا ينطبق على هذا المنتج/);
  assert.match(r!.body.error, /لم يُستهلك/, "the code is still good");
  assertLinkWorks(r!.body.href);
  assert.equal(wrongPlaceCheckoutReply("X1", "ind-preventive", "yearly"), null, "not on sale");
  assert.equal(wrongPlaceCheckoutReply("X1", "no-such-item", "once"), null);
});

test("L-23 trialWrongPlaceReply: the campaign's plan_ref in the campaign billing; an unknown plan_ref falls back to the generic sentence", () => {
  assert.deepEqual(trialWrongPlaceReply(CAMPAIGN), wrongPlaceCheckoutReply("TRIALCODE30", "lib-m1", "once"));
  // a campaign on another pass names that pass (never a fixed name)
  const q1 = trialWrongPlaceReply({ ...CAMPAIGN, plan_ref: "lib-q1" });
  assert.ok(q1.body.error.includes(PAYABLE_ITEMS["lib-q1"].labelAr));
  assert.equal((q1.body as { href?: string }).href, "/checkout?item=lib-q1&billing=once&coupon=TRIALCODE30");
  assert.deepEqual(trialWrongPlaceReply({ ...CAMPAIGN, plan_ref: "gone" }), { status: 400, body: { error: COUPON_NOT_FOR_ITEM_AR } });
});

// ── checkout (step 2t) ──────────────────────────────────────────────────────

function db() {
  return fakeDb((q) => {
    if (q.table === "profiles") return { data: { user_type: "lawyer" } };
    if (q.table === "verified_library_trial_campaign") return { data: [CAMPAIGN] };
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
const deps = (admin: CheckoutDeps["admin"], m = moyasar()): CheckoutDeps => ({
  admin, client: m.client, now: () => NOW, catalog: CATALOG, book: PRICE_BOOK, ranks: RANKS, attempts: createCouponAttemptBudget(),
});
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
const writes = (log: FakeQuery[]) => log.filter((q) => q.op !== "select");

test("L-23 checkout: the campaign code on «إدارة المكتب» / another library pass → 400 naming the campaign's plan with its one-click checkout; nothing redeemed, written or charged", async () => {
  for (const [itemId, billing] of [["lawyer-pro", "quarterly"], ["lib-q1", "once"], ["lib-annual", "once"]] as const) {
    const { client, log } = db();
    const m = moyasar();
    const r = await startCheckoutWith(deps(client, m), input({ itemId, billing }));
    assert.deepEqual(r, { status: 400, body: wrongPlaceCheckoutReply("TRIALCODE30", "lib-m1", "once")!.body }, itemId);
    assert.deepEqual(writes(log), [], `${itemId}: no rpc, insert or update`);
    assert.equal(m.intents.length, 0);
  }
});

// ── the preview (POST /api/v1/coupons/validate) ─────────────────────────────

test("L-23 preview: libraryTrialPreview answers the route's named refusal for another item; without one, the generic sentence (unchanged)", () => {
  const named = trialWrongPlaceReply(CAMPAIGN)!;
  const r = libraryTrialPreview(CAMPAIGN, { itemId: "lawyer-pro", billing: "quarterly", userType: "lawyer", listNet: 1, now: NOW, notForItem: named.body });
  assert.deepEqual(r, named);
  const plain = libraryTrialPreview(CAMPAIGN, { itemId: "lib-q1", billing: "once", userType: "lawyer", listNet: 1, now: NOW });
  assert.deepEqual(plain, { status: 400, body: { error: COUPON_NOT_FOR_ITEM_AR } });
  // the right item is never refused by it
  const ok = libraryTrialPreview(CAMPAIGN, { itemId: "lib-m1", billing: "once", userType: "lawyer", listNet: 119_900, now: NOW, notForItem: named.body });
  assert.equal(ok.status, 200);
});

test("L-23 wiring: the validate route hands the campaign's named refusal to the preview", () => {
  const route = codeOnly(read("app", "api", "v1", "coupons", "validate", "route.ts"));
  assert.match(route, /import \{ trialWrongPlaceReply \} from "@\/lib\/payments\/couponWrongPlace";/);
  assert.match(route, /libraryTrialPreview\(trial\.row, \{[\s\S]*?notForItem: trialWrongPlaceReply\(trial\.row\)\.body,[\s\S]*?\}\);/);
});

// ── the client renders the link and lands on the right plan in one click ─────

test("L-23 client: a refused preview or start shows the server's link; /checkout remounts the form for a new item or billing, and previews a new code", () => {
  const form = codeOnly(read("components", "payments", "MoyasarCheckout.tsx"));
  assert.match(form, /return \{ ok: false, message, link: safeLink\(body\) \};/, "the preview's refusal keeps the link");
  assert.match(form, /\{couponMessage && couponLink \? \(\s*<Link href=\{couponLink\.href\}/);
  assert.match(form, /link: safeLink\(body\),/, "the start's refusal keeps the link");
  assert.match(form, /\{phase\.link \? \(\s*<Link\s+href=\{phase\.link\.href\}/);
  // a same-route link (/checkout?item=lib-m1…) must not keep the old item's state:
  // the form is keyed on the item and billing. v3 §8 (12-11): not on the code —
  // the form writes its own code to `coupon=`; a new code from a link is still
  // previewed (pageCouponToPreview, checkoutCouponUrl.test.ts)
  const page = codeOnly(read("app", "checkout", "page.tsx"));
  // release 30 (track B): + the seat count the page priced (a new count is a new price); the form never writes it
  assert.match(page, /<MoyasarCheckout\s+key=\{`\$\{parsed\.itemId\}\|\$\{parsed\.billing\}\|\$\{seatCount \?\? ""\}\|\$\{renewSeatId \?\? ""\}`\}/);
  assert.match(form, /pageCoupon: couponsEnabled \? initialCoupon : null,/);
});

// ═══ L-30 — a code in the wrong place: name the right product, link it, consume nothing ═══

const ROW = {
  id: "00000000-0000-0000-0000-0000000c0030",
  code: "SOMECODE1",
  discount_type: "percentage",
  discount_value: "10.00",
  min_order_amount: "0.00",
  eligible_user_types: [] as string[],
  max_uses: 10,
  used_count: 0,
  valid_from: "2026-06-01T00:00:00Z",
  valid_until: "2027-12-31T23:59:59Z",
  active: true,
  max_discount_pct: "25.00",
  excluded_kinds: [] as string[],
  metadata: {} as Record<string, unknown>,
};
type Row = Record<string, unknown> & { code: string };
const PLAN_CODE: Row = { ...ROW, code: "PLANGIFT1", discount_type: "plan_upgrade", discount_value: "0", plan_granted: "lawyer-pro", points_granted: 0, metadata: { grant_billing: "yearly" } };
const POINTS_CODE: Row = { ...ROW, code: "POINTS1", discount_type: "points_grant", discount_value: "0", points_granted: 100 };
const DAYS_CODE: Row = { ...ROW, code: "DAYS1", discount_type: "library_days", discount_value: "0", library_days_granted: 30 };
const BUNDLE_CODE: Row = { ...ROW, code: "BUNDLE1", discount_type: "bundle_grant", discount_value: "0", library_days_granted: 30, points_granted: 50 };
// the live NEWCLIENT shape: everything but services excluded
const SERVICE_ONLY: Row = { ...ROW, code: "SRVONLY1", discount_type: "fixed", discount_value: "50.00", excluded_kinds: ["plan", "library", "topup"] };
const PLAN_ONLY: Row = { ...ROW, code: "PLANONLY1", excluded_kinds: ["library", "service"] };
// two kinds open: nothing single to name
const TWO_OPEN: Row = { ...ROW, code: "TWOOPEN1", excluded_kinds: ["library"] };
// the inactive LI*** shape: the library open, two passes excluded by id (L-28 decides that list)
const LIB_ITEMS: Row = { ...ROW, code: "LIBITEMS1", excluded_kinds: ["topup", "plan", "service"], metadata: { excluded_items: ["lib-q1", "lib-q2"] } };
const closedOf = (row: Row): Array<[string, Row]> => [
  ["inactive", { ...row, active: false }],
  ["expired", { ...row, valid_until: "2026-01-01T00:00:00Z" }],
  ["not started", { ...row, valid_from: "2027-06-01T00:00:00Z" }],
  ["used up", { ...row, max_uses: 2, used_count: 2 }],
  ["another audience", { ...row, eligible_user_types: ["firm"] }],
];

function couponDb(row: Row | null, userType = "lawyer") {
  return fakeDb((q) => {
    if (q.table === "profiles") return { data: { user_type: userType } };
    if (q.table === "coupons") return { data: row };
    if (q.table === "coupon_usage") return { data: [] };
    if (q.table === "coupon_redemptions") return { data: [] };
    if (q.table === "payment_orders" && q.op === "select") return { data: [] };
    if (q.table === "lawyer_profiles") return { data: { practice_kind: "advocate" } };
    if (q.table === "subscriptions" && q.op === "select") return { data: [] };
    if (q.table === "library_access_grants") return { data: [] };
    if (q.op === "rpc" && q.table === "coupon_redeem_open") return { data: { status: "opened", id: "00000000-0000-0000-0000-0000000030c1", kind: "points", points: 100, receipt_number: "NZ-2026-000300" } };
    return { data: null };
  });
}
/** A refusal consumed nothing: no write, no redemption / reservation / grant call, so used_count is untouched. */
function assertConsumedNothing(log: FakeQuery[], label: string) {
  assert.deepEqual(log.filter((q) => q.op === "insert" || q.op === "update" || q.op === "delete").map((q) => q.table), [], `${label}: no write`);
  assert.deepEqual(log.filter((q) => q.op === "rpc" && /^(coupon_|grant_|redeem_)/.test(q.table)).map((q) => q.table), [], `${label}: nothing redeemed, reserved or granted`);
}
const lawyerDeps = (admin: CheckoutDeps["admin"], m = moyasar()): CheckoutDeps => ({ ...deps(admin, m) });
async function checkout(row: Row | null, itemId: string, billing: CheckoutInput["billing"]) {
  const { client, log } = couponDb(row);
  const m = moyasar();
  const r = await startCheckoutWith(lawyerDeps(client, m), input({ itemId, billing, couponCode: row?.code ?? "NOPE1" }));
  return { r, log, intents: m.intents };
}
async function preview(row: Row | null, itemId: string, billing: CheckoutInput["billing"]) {
  const { client, log } = couponDb(row);
  const r = await validateCouponWith(
    { admin: client, now: () => NOW, catalog: CATALOG, book: PRICE_BOOK, attempts: createCouponAttemptBudget(), ranks: RANKS },
    { userId: USER, code: row?.code ?? "NOPE1", itemId, billing, vatPercent: 15 },
  );
  return { r, log };
}
// each call its own budgets: a wrong-place 400 spends the box's failure budget (5 / 15 min, reported; not changed here)
const redeemDeps = (admin: CheckoutDeps["admin"]) => ({
  admin, ranks: RANKS, giftValidDays: async () => 90, attempts: createCouponAttemptBudget(), failures: createCouponAttemptBudget({ max: 5 }), now: () => NOW,
});

test("L-30 replies: a grant code names its plan (its checkout, with the code) or its gift-box place; a discount code names the one kind it is left for", () => {
  assert.deepEqual(wrongPlaceBoxReply(POINTS_PLACE_AR), {
    status: 400,
    body: { error: couponMeantForAr(POINTS_PLACE_AR), code: COUPON_WRONG_PLACE_CODE, href: GIFT_BOX_HREF, hrefLabel: couponGoToAr("كود الهدية") },
  });
  assert.equal(discountCodePlace(SERVICE_ONLY as never), DISCOUNT_KIND_PLACES.service);
  assert.equal(discountCodePlace(PLAN_ONLY as never), DISCOUNT_KIND_PLACES.plan);
  assert.equal(discountCodePlace(TWO_OPEN as never), null);
  assert.equal(discountCodePlace(ROW as never), null, "nothing excluded: three kinds open");
  // labels as the admin coupons page names the kinds
  const admin = read("app", "dashboard", "admin", "subscriptions", "coupons", "page.tsx");
  for (const [kind, place] of Object.entries(DISCOUNT_KIND_PLACES)) assert.ok(admin.includes(`["${kind}", "${place.labelAr}"]`), kind);
  // every link the client will show, and a page answers it
  for (const href of [GIFT_BOX_HREF, PRICING_HREF, ...Object.values(DISCOUNT_KIND_PLACES).map((p) => p.href), wrongPlaceCheckoutReply("PLANGIFT1", "lawyer-pro", "yearly")!.body.href]) {
    assertLinkWorks(href);
  }
  // L-28 owns the item lists: a refusal by item id or by a kind that leaves two open is the generic sentence + /pricing
  assert.deepEqual(discountNotForItemReply(TWO_OPEN as never, "library"), { error: COUPON_NOT_FOR_ITEM_AR, href: PRICING_HREF, hrefLabel: PRICING_LINK_AR });
  assert.deepEqual(discountNotForItemReply(LIB_ITEMS as never, "library"), { error: COUPON_NOT_FOR_ITEM_AR, href: PRICING_HREF, hrefLabel: PRICING_LINK_AR });
  assert.deepEqual(discountNotForItemReply(SERVICE_ONLY as never, "plan"), {
    error: couponMeantForAr(DISCOUNT_KIND_PLACES.service.labelAr),
    code: COUPON_WRONG_PLACE_CODE,
    href: DISCOUNT_KIND_PLACES.service.href,
    hrefLabel: couponGoToAr(DISCOUNT_KIND_PLACES.service.labelAr),
  });
});

// entry point 1 — the checkout's code box: the start (3b) and the preview

const NAMED: Array<[string, Row, string, CheckoutInput["billing"], () => object]> = [
  ["a free-plan code on another product", PLAN_CODE, "lib-m1", "once", () => wrongPlaceCheckoutReply("PLANGIFT1", "lawyer-pro", "yearly")!.body],
  ["a free-plan code in another billing", PLAN_CODE, "lawyer-pro", "quarterly", () => wrongPlaceCheckoutReply("PLANGIFT1", "lawyer-pro", "yearly")!.body],
  ["a points code on a plan (owner 12-10: «رفض، ولا باقة تُفعَّل»)", POINTS_CODE, "lawyer-pro", "yearly", () => wrongPlaceBoxReply(POINTS_PLACE_AR).body],
  ["a library-days code on a library pass", DAYS_CODE, "lib-m1", "once", () => wrongPlaceBoxReply(LIBRARY_PLACE_AR).body],
  ["a days + points code on a plan", BUNDLE_CODE, "lawyer-pro", "yearly", () => wrongPlaceBoxReply(LIBRARY_PLACE_AR).body],
  ["a services-only discount code on a plan", SERVICE_ONLY, "lawyer-pro", "yearly", () => discountNotForItemReply(SERVICE_ONLY as never, "plan")],
  ["a plans-only discount code on a library pass", PLAN_ONLY, "lib-m1", "once", () => discountNotForItemReply(PLAN_ONLY as never, "library")],
  ["a discount code with two kinds open (partial until L-28)", TWO_OPEN, "lib-m1", "once", () => ({ error: COUPON_NOT_FOR_ITEM_AR, href: PRICING_HREF, hrefLabel: PRICING_LINK_AR })],
];

test("L-30 checkout start: each wrong-place code → 400 naming where it belongs (when knowable) with its link; no order, no intent, nothing consumed", async () => {
  for (const [label, row, itemId, billing, body] of NAMED) {
    const { r, log, intents } = await checkout(row, itemId, billing);
    assert.deepEqual(r, { status: 400, body: body() }, label);
    assertConsumedNothing(log, label);
    assert.equal(intents.length, 0, label);
  }
});

test("L-30 checkout preview: the same answers; a free-plan code on ITS plan and billing still offers the activation (409 grant_code)", async () => {
  for (const [label, row, itemId, billing, body] of NAMED) {
    const { r, log } = await preview(row, itemId, billing);
    assert.deepEqual(r, { status: 400, body: body() }, label);
    assertConsumedNothing(log, label);
  }
  const own = await preview(PLAN_CODE, "lawyer-pro", "yearly");
  assert.deepEqual(own.r, { status: 409, body: { error: GRANT_CODE_AT_CHECKOUT_AR, code: GRANT_CODE_AT_CHECKOUT_CODE } });
});

test("L-30: unknown, inactive, expired, not started, used-up and other-audience codes keep «غير صالح» — nothing is named", async () => {
  for (const base of [PLAN_CODE, POINTS_CODE, DAYS_CODE, SERVICE_ONLY]) {
    for (const [why, row] of closedOf(base)) {
      const label = `${base.code} ${why}`;
      const c = await checkout(row, "lib-m1", "once");
      assert.deepEqual(c.r, { status: 400, body: { error: COUPON_INVALID_AR } }, `checkout: ${label}`);
      assertConsumedNothing(c.log, label);
      const p = await preview(row, "lib-m1", "once");
      assert.deepEqual(p.r, { status: 400, body: { error: COUPON_INVALID_AR } }, `preview: ${label}`);
    }
  }
  const unknown = await checkout(null, "lib-m1", "once");
  assert.deepEqual(unknown.r, { status: 400, body: { error: COUPON_INVALID_AR } });
});

// entry point 2 — the billing gift box (no item)

test("L-30 gift box: a discount code left for one kind names it and links there (still 200 kind discount, nothing written); otherwise as before", async () => {
  const { client, log } = couponDb(SERVICE_ONLY);
  const r = await redeemCouponWith(redeemDeps(client), { userId: USER, code: "SRVONLY1" });
  const place = DISCOUNT_KIND_PLACES.service;
  assert.deepEqual(r, { status: 200, body: { kind: "discount", code: "SRVONLY1", note: discountCodeNoteAr(place.labelAr), href: place.href, hrefLabel: couponGoToAr(place.labelAr) } });
  assertConsumedNothing(log, "box: discount");
  const two = couponDb(TWO_OPEN);
  const r2 = await redeemCouponWith(redeemDeps(two.client), { userId: USER, code: "TWOOPEN1" });
  assert.deepEqual(r2, { status: 200, body: { kind: "discount", code: "TWOOPEN1", note: DISCOUNT_CODE_NOTE_AR, href: PRICING_HREF, hrefLabel: PRICING_LINK_AR } });
  // a closed discount code: «غير صالح», nothing named
  const closed = couponDb({ ...SERVICE_ONLY, active: false });
  assert.deepEqual(await redeemCouponWith(redeemDeps(closed.client), { userId: USER, code: "SRVONLY1" }), { status: 400, body: { error: COUPON_INVALID_AR } });
});

// entry point 3 — the activation button at /checkout (the box's redeem, with the page's item)

test("L-30 activation button: with the page's item, a code for another product is refused BEFORE coupon_redeem_open, naming it; its own product activates", async () => {
  const cases: Array<[string, Row, { itemId: string; billing: CheckoutInput["billing"] }, object]> = [
    ["free plan on another product", PLAN_CODE, { itemId: "lib-m1", billing: "once" }, wrongPlaceCheckoutReply("PLANGIFT1", "lawyer-pro", "yearly")!.body],
    ["free plan in another billing", PLAN_CODE, { itemId: "lawyer-pro", billing: "quarterly" }, wrongPlaceCheckoutReply("PLANGIFT1", "lawyer-pro", "yearly")!.body],
    ["points on a plan", POINTS_CODE, { itemId: "lawyer-pro", billing: "yearly" }, wrongPlaceBoxReply(POINTS_PLACE_AR).body],
    ["library days on a pass", DAYS_CODE, { itemId: "lib-m1", billing: "once" }, wrongPlaceBoxReply(LIBRARY_PLACE_AR).body],
  ];
  for (const [label, row, context, body] of cases) {
    const { client, log } = couponDb(row);
    const r = await redeemCouponWith(redeemDeps(client), { userId: USER, code: row.code, context });
    assert.deepEqual(r, { status: 400, body }, label);
    assertConsumedNothing(log, label);
  }
  // a used-up code with the page's item: «غير صالح», never named
  const used = couponDb({ ...PLAN_CODE, max_uses: 1, used_count: 1 });
  assert.deepEqual(await redeemCouponWith(redeemDeps(used.client), { userId: USER, code: "PLANGIFT1", context: { itemId: "lib-m1", billing: "once" } }), {
    status: 400,
    body: { error: COUPON_INVALID_AR },
  });
  // its own plan and billing: the redemption goes on (coupon_redeem_open is reached)
  const own = couponDb(PLAN_CODE);
  await redeemCouponWith(redeemDeps(own.client), { userId: USER, code: "PLANGIFT1", context: { itemId: "lawyer-pro", billing: "yearly" } });
  assert.equal(own.log.filter((q) => q.op === "rpc" && q.table === "coupon_redeem_open").length, 1);
  // the gift box (no item): a points code is in its place
  const box = couponDb(POINTS_CODE);
  await redeemCouponWith(redeemDeps(box.client), { userId: USER, code: "POINTS1" });
  assert.equal(box.log.filter((q) => q.op === "rpc" && q.table === "coupon_redeem_open").length, 1);
});

test("L-30 activation button: the free-month campaign code with another item names its plan, nothing redeemed", async () => {
  const { client, log } = fakeDb((q) => {
    if (q.table === "profiles") return { data: { user_type: "lawyer" } };
    if (q.table === "verified_library_trial_campaign") return { data: [CAMPAIGN] };
    return { data: null };
  });
  const r = await redeemCouponWith(redeemDeps(client), { userId: USER, code: "TRIALCODE30", context: { itemId: "lawyer-pro", billing: "yearly" } });
  assert.deepEqual(r, trialWrongPlaceReply(CAMPAIGN));
  assertConsumedNothing(log, "trial with another item");
});

test("L-30 wiring: the checkout's activation sends the page's item and billing; the route passes them on; the billing box sends the code alone", () => {
  const form = codeOnly(read("components", "payments", "MoyasarCheckout.tsx"));
  assert.match(form, /async function redeemCode\(code: string, itemId: string, billing: Billing\): Promise<RedeemResult>/);
  assert.match(form, /body: JSON\.stringify\(\{ code, itemId, billing \}\),/);
  assert.match(form, /await redeemCode\(grantCode, itemId, billing\);/);
  const box = codeOnly(read("components", "payments", "RedeemCodeBox.tsx"));
  assert.match(box, /body: JSON\.stringify\(\{ code \}\),/);
  const route = codeOnly(read("app", "api", "v1", "coupons", "redeem", "route.ts"));
  assert.match(route, /const place = parseCheckoutBody\(\{ itemId: body\.itemId, billing: body\.billing \}\);/);
  assert.match(route, /\{ userId: user\.id, code, \.\.\.\(place\.ok \? \{ context: \{ itemId: place\.itemId, billing: place\.billing \} \} : \{\}\) \}/);
});

test("L-30 budgets (reported, not changed): a wrong-place answer spends a try at checkout; at the activation button it spends the failure budget too; the gift box's discount answer spends none", async () => {
  const attempts = createCouponAttemptBudget({ max: 2 });
  for (let i = 0; i < 2; i++) {
    const { client } = couponDb(SERVICE_ONLY);
    const r = await startCheckoutWith({ ...deps(client), attempts }, input({ itemId: "lawyer-pro", billing: "yearly", couponCode: "SRVONLY1" }));
    assert.equal(r.status, 400);
  }
  assert.equal(attempts.check(USER).ok, false, "two wrong-place starts spent the two tries");
  const failures = createCouponAttemptBudget({ max: 5 });
  const tries = createCouponAttemptBudget({ max: 100 });
  const button = async (code: string, context?: { itemId: string; billing: CheckoutInput["billing"] }) => {
    const { client } = couponDb(code === "SRVONLY1" ? SERVICE_ONLY : PLAN_CODE);
    return redeemCouponWith({ ...redeemDeps(client), attempts: tries, failures }, { userId: USER, code, ...(context ? { context } : {}) });
  };
  for (let i = 0; i < 3; i++) assert.equal((await button("SRVONLY1")).status, 200, "a discount code in the box: no failure spent");
  for (let i = 0; i < 5; i++) assert.equal((await button("PLANGIFT1", { itemId: "lib-m1", billing: "once" })).status, 400);
  assert.equal((await button("PLANGIFT1", { itemId: "lawyer-pro", billing: "yearly" })).status, 429, "five wrong-place refusals stop the box for 15 minutes");
});
