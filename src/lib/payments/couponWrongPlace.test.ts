/**
 * couponWrongPlace.test.ts — a code used in the wrong place (owner package
 * 12-10):
 *   L-23 — the free-month campaign code (LAWYER30) on a product it does not
 *          cover used to answer the generic «كود الخصم لا ينطبق على هذا
 *          المنتج» (checkoutCore 2t, libraryTrialPreview). Now it names the
 *          campaign's plan (the catalog label of plan_ref) and links to its
 *          checkout with the code: «المستخدم ينتقل للباقة الصحيحة بنقرة».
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
import { COUPON_NOT_FOR_ITEM_AR } from "./couponRules.ts";
import { COUPON_WRONG_PLACE_CODE, couponGoToAr, couponMeantForAr, trialWrongPlaceReply, wrongPlaceCheckoutReply } from "./couponWrongPlace.ts";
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

test("L-23 client: a refused preview or start shows the server's link; /checkout remounts the form for a new item, billing or code", () => {
  const form = codeOnly(read("components", "payments", "MoyasarCheckout.tsx"));
  assert.match(form, /return \{ ok: false, message, link: safeLink\(body\) \};/, "the preview's refusal keeps the link");
  assert.match(form, /\{couponMessage && couponLink \? \(\s*<Link href=\{couponLink\.href\}/);
  assert.match(form, /link: safeLink\(body\),/, "the start's refusal keeps the link");
  assert.match(form, /\{phase\.link \? \(\s*<Link\s+href=\{phase\.link\.href\}/);
  // a same-route link (/checkout?item=lib-m1…) must not keep the old item's state,
  // nor skip the &coupon= preview (initialApplied): the form is keyed on all three
  const page = codeOnly(read("app", "checkout", "page.tsx"));
  assert.match(page, /<MoyasarCheckout\s+key=\{`\$\{parsed\.itemId\}\|\$\{parsed\.billing\}\|\$\{initialCoupon \?\? ""\}`\}/);
});
