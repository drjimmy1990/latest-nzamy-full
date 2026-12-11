/**
 * l28 Track O — the paid welcome offer `laws-offer` (owner package 6 Dec 2026
 * §٥ + his 3-stage HTML spec): the price-book entry, its quote per stage and
 * per VAT setting, the checkout gates, and the grant branch.
 *
 *   - the entry is never on sale through the generic paths (no listed
 *     billing): pricing pages, admin coupon lists, grantable plans,
 *     libraryDaysListNet and the generic quote() all leave it out;
 *   - quoteLawsOffer prices it from the stage the server read: 150 / 300 net,
 *     VAT on top through the same rule as quote() (15 % or 0), never in free
 *     or legacy;
 *   - checkout: no coupon, billed once, Article 18, the SQL gate
 *     (laws_offer_paid_check: licence, claimed, running library), free and
 *     legacy refused, no founder discount, the stage frozen in the order;
 *   - grantPurchase sends a laws-offer order to laws_offer_paid_grant (never
 *     the generic lib-m1 grant); 'claimed' → the refund review.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/campaigns/lawsOfferCheckout.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";

import { PRICE_BOOK, isOnSale, offeredBillings } from "../pricing/priceBook.ts";
import { PAYABLE_ITEMS, buildCatalog, quote, quoteLawsOffer, sellableItem } from "../payments/catalog.ts";
import { grantablePlans, libraryDaysListNet } from "../payments/couponGrantRules.ts";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { startCheckoutWith, NOT_FOR_SALE_AR, BILLING_NOT_OFFERED_AR, type CheckoutDeps, type CheckoutInput } from "../payments/checkoutCore.ts";
import { grantPurchase as grantPurchaseWith } from "../payments/grantPurchase.ts";
import { LIBRARY_TRIAL_ARTICLE18_AR, LIBRARY_TRIAL_VERIFY_HREF } from "../library/libraryTrialCore.ts";
import { LIBRARY_ACCOUNT_LOCKED_AR } from "../library/accountAccess.ts";
import { LAWS_OFFER_ITEM_ID, parseLawsOfferStageReply } from "./lawsOfferStage.ts";
import {
  LAWS_OFFER_ACTIVE_AR,
  LAWS_OFFER_ALREADY_AR,
  LAWS_OFFER_CHECKOUT_NOTES_AR,
  LAWS_OFFER_FREE_NOW_AR,
  LAWS_OFFER_NO_COUPON_AR,
  LAWS_OFFER_UNAVAILABLE_AR,
  LAWS_OFFER_VERIFY_AR,
  LAWS_OFFER_VERIFY_PENDING_AR,
  LAWS_OFFER_PENDING_AR,
  LAWS_OFFER_CODES,
  buildLawsOfferStageReply,
  lawsOfferGateForDisplay,
  lawsOfferGateRefusal,
  lawsOfferGateWithLicencePhoto,
  parseLawsOfferGate,
} from "./lawsOfferCheckout.ts";
import { lawsOfferPaidViewFor } from "./lawsOfferStageCopy.ts";

// ── the price book and the quote ────────────────────────────────────────────

test("the price-book item laws-offer: lib-m1 for 30 days, lawyers, 150 / 300 by stage, never on sale generically", () => {
  assert.equal(LAWS_OFFER_ITEM_ID, "laws-offer");
  const e = PRICE_BOOK["laws-offer"];
  assert.ok(e, "the entry exists");
  assert.equal(e.kind, "library");
  assert.equal(e.libraryPlanRef, "lib-m1");
  assert.equal(e.libraryDays, 30);
  assert.deepEqual(e.buyers, ["lawyer"]);
  assert.deepEqual(e.stagePrices, { paid150: 150, paid300: 300 });
  assert.deepEqual(offeredBillings(e), []);
  assert.equal(isOnSale(e), false);
  assert.ok(Object.isFrozen(e.stagePrices));
  const item = PAYABLE_ITEMS["laws-offer"];
  assert.deepEqual(item.stagePrices, { paid150: 15000, paid300: 30000 });
  assert.equal(item.onSale, false);
  assert.equal(item.saveCard, false, "billed once, never renewed");
});

test("the generic paths never see it: sellableItem, quote(), grantablePlans, libraryDaysListNet", () => {
  assert.equal(sellableItem("laws-offer"), undefined);
  assert.deepEqual(quote("laws-offer", "once", PAYABLE_ITEMS, new Date("2026-12-25T09:00:00Z"), 15), { ok: false, error: "not_for_sale" });
  assert.ok(!grantablePlans().some((p) => p.id === "laws-offer"));
  // lib-m1 stays the basis of 30 library days (the offer's 150 never becomes a «worth»)
  const noOffer = buildCatalog(Object.fromEntries(Object.entries(PRICE_BOOK).filter(([id]) => id !== "laws-offer")));
  assert.equal(libraryDaysListNet(30), libraryDaysListNet(30, noOffer));
  assert.equal(libraryDaysListNet(30), PAYABLE_ITEMS["lib-m1"].prices.once);
});

test("quoteLawsOffer: 150 / 300 net per stage, VAT on top (15 % or 0), never in free or legacy", () => {
  const q150 = quoteLawsOffer("paid150", PAYABLE_ITEMS, 15);
  assert.ok(q150.ok);
  assert.equal(q150.item.id, "laws-offer");
  assert.deepEqual([q150.netHalalas, q150.vatHalalas, q150.totalHalalas, q150.vatMode, q150.launch], [15000, 2250, 17250, "exclusive", null]);
  const q300 = quoteLawsOffer("paid300", PAYABLE_ITEMS, 15);
  assert.ok(q300.ok);
  assert.deepEqual([q300.netHalalas, q300.vatHalalas, q300.totalHalalas], [30000, 4500, 34500]);
  const noVat = quoteLawsOffer("paid150", PAYABLE_ITEMS, 0);
  assert.ok(noVat.ok);
  assert.deepEqual([noVat.netHalalas, noVat.vatHalalas, noVat.totalHalalas], [15000, 0, 15000]);
  assert.deepEqual(quoteLawsOffer("free", PAYABLE_ITEMS, 15), { ok: false, error: "not_for_sale" });
  assert.deepEqual(quoteLawsOffer("legacy", PAYABLE_ITEMS, 15), { ok: false, error: "not_for_sale" });
  const without = buildCatalog(Object.fromEntries(Object.entries(PRICE_BOOK).filter(([id]) => id !== "laws-offer")));
  assert.deepEqual(quoteLawsOffer("paid150", without, 15), { ok: false, error: "unknown_item" });
});

// ── the SQL gate's answer ───────────────────────────────────────────────────

test("parseLawsOfferGate: the laws_offer_paid_check answer, defensively", () => {
  assert.deepEqual(parseLawsOfferGate({ ok: true, stage: "paid150" }), { ok: true, stage: "paid150" });
  assert.deepEqual(parseLawsOfferGate({ ok: true, stage: "free" }), { ok: true, stage: "free" });
  assert.deepEqual(parseLawsOfferGate({ ok: false, error: "already_claimed" }), { ok: false, error: "already_claimed" });
  assert.deepEqual(parseLawsOfferGate({ ok: false, error: "license_verification_required", verification_status: "pending" }), {
    ok: false,
    error: "license_verification_required",
    verificationStatus: "pending",
  });
  for (const bad of [null, [], "x", { ok: true }, { ok: true, stage: "paid200" }, { ok: false }, { ok: "yes", stage: "paid150" }]) {
    assert.equal(parseLawsOfferGate(bad), null, JSON.stringify(bad));
  }
});

// ── checkout ────────────────────────────────────────────────────────────────

const NOW = new Date("2026-12-25T09:00:00.000Z");
const USER = "00000000-0000-0000-0000-0000000028aa";
const NEW_ORDER = "00000000-0000-0000-0000-0000000028bb";

function moyasar() {
  const intents: Array<{ amountHalalas: number; description: string }> = [];
  const client = {
    async listPaymentsByOrder() {
      return { ok: true as const, data: [] };
    },
    async createIntent(i: { amountHalalas: number; description: string }) {
      intents.push(i);
      return { ok: true as const, data: { id: "pi_l28", clientSecret: "cs_l28", expiresAt: null } };
    },
    async cancelIntent(id: string) {
      return { ok: true as const, data: { id, status: "canceled" } };
    },
  } as unknown as CheckoutDeps["client"];
  return { client, intents };
}

/** A lawyer; an active founder seat (the founder discount must NOT apply); no earlier orders. */
function db(userType: string | null = "lawyer") {
  return fakeDb((q) => {
    if (q.table === "profiles") return { data: userType === null ? null : { user_type: userType } };
    if (q.table === "founder_seats") return { data: [{ id: "seat", status: "active", campaign_id: "founder-2026" }] };
    if (q.table === "platform_settings") return { data: null };
    if (q.table === "payment_orders" && q.op === "select") return { data: [] };
    if (q.table === "payment_orders" && q.op === "insert") return { data: { id: NEW_ORDER } };
    if (q.table === "payment_orders" && q.op === "update") return { data: [{ id: NEW_ORDER }] };
    return { data: null };
  });
}

const input = (over: Partial<CheckoutInput> = {}): CheckoutInput => ({
  vatPercent: 15,
  user: { id: USER, email: "lawyer@example.test" },
  itemId: "laws-offer",
  billing: "once",
  origin: "https://nezamy.sa",
  publishableKey: "pk_test_x",
  ...over,
});

const gateOf = (answer: unknown) => async () => parseLawsOfferGate(answer);
const inserts = (log: FakeQuery[]) => log.filter((q) => q.table === "payment_orders" && q.op === "insert");

test("checkout paid150: 150 + VAT, the stage frozen in the order, no founder discount, billed once", async () => {
  const { client: admin, log } = db();
  const m = moyasar();
  const r = await startCheckoutWith(
    { admin, client: m.client, now: () => NOW, lawsOfferGate: gateOf({ ok: true, stage: "paid150" }) },
    input(),
  );
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const row = inserts(log)[0]?.payload as Record<string, unknown>;
  assert.equal(row.kind, "library");
  assert.equal(row.item_id, "laws-offer");
  assert.equal(row.billing, "once");
  assert.deepEqual([row.net_halalas, row.vat_halalas, row.total_halalas], [15000, 2250, 17250]);
  const meta = row.metadata as Record<string, unknown>;
  assert.deepEqual(meta.laws_offer, { stage: "paid150" });
  assert.equal(meta.founder_discount, undefined, "never a founder discount on the offer");
  assert.equal(meta.coupon, undefined);
  assert.equal(m.intents[0]?.amountHalalas, 17250);
  assert.ok(!log.some((q) => q.table === "founder_seats"), "the founder seat is not even read");
  const body = r.body as { quote: { net: number; vat: number; total: number }; saveCard: boolean };
  assert.deepEqual([body.quote.net, body.quote.vat, body.quote.total, body.saveCard], [15000, 2250, 17250, false]);
});

test("checkout paid300 without VAT registration: 300, no VAT", async () => {
  const { client: admin, log } = db();
  const m = moyasar();
  const r = await startCheckoutWith(
    { admin, client: m.client, now: () => NOW, lawsOfferGate: gateOf({ ok: true, stage: "paid300" }) },
    input({ vatPercent: 0 }),
  );
  assert.equal(r.status, 200);
  const row = inserts(log)[0]?.payload as Record<string, unknown>;
  assert.deepEqual([row.net_halalas, row.vat_halalas, row.total_halalas], [30000, 0, 30000]);
  assert.deepEqual((row.metadata as Record<string, unknown>).laws_offer, { stage: "paid300" });
});

test("checkout refusals: coupon, billing, Article 18, gate missing / failing / unreadable, free and legacy — nothing written", async () => {
  const cases: Array<{ name: string; deps?: Partial<CheckoutDeps>; input?: Partial<CheckoutInput>; userType?: string; status: number; error: string }> = [
    { name: "a coupon (LAWYER30 included)", input: { couponCode: "LAWYER30" }, status: 400, error: LAWS_OFFER_NO_COUPON_AR },
    { name: "another coupon", input: { couponCode: "SAVE10" }, status: 400, error: LAWS_OFFER_NO_COUPON_AR },
    { name: "monthly", input: { billing: "monthly" }, status: 400, error: BILLING_NOT_OFFERED_AR },
    { name: "an individual", userType: "individual", status: 403, error: LIBRARY_TRIAL_ARTICLE18_AR },
    { name: "a firm", userType: "firm", status: 403, error: LIBRARY_TRIAL_ARTICLE18_AR },
    { name: "no gate wired", deps: { lawsOfferGate: undefined }, status: 503, error: LAWS_OFFER_UNAVAILABLE_AR },
    { name: "the gate throws", deps: { lawsOfferGate: async () => { throw new Error("rpc down"); } }, status: 503, error: LAWS_OFFER_UNAVAILABLE_AR },
    { name: "the gate is unreadable", deps: { lawsOfferGate: async () => null }, status: 503, error: LAWS_OFFER_UNAVAILABLE_AR },
    { name: "free stage", deps: { lawsOfferGate: gateOf({ ok: true, stage: "free" }) }, status: 410, error: LAWS_OFFER_FREE_NOW_AR },
    { name: "legacy", deps: { lawsOfferGate: gateOf({ ok: true, stage: "legacy" }) }, status: 410, error: NOT_FOR_SALE_AR },
    { name: "a consultant (SQL Article 18)", deps: { lawsOfferGate: gateOf({ ok: false, error: "not_advocate_lawyer" }) }, status: 403, error: LIBRARY_TRIAL_ARTICLE18_AR },
    { name: "no verified licence", deps: { lawsOfferGate: gateOf({ ok: false, error: "license_verification_required", verification_status: "none" }) }, status: 403, error: LAWS_OFFER_VERIFY_AR },
    { name: "a licence under review", deps: { lawsOfferGate: gateOf({ ok: false, error: "license_verification_required", verification_status: "pending" }) }, status: 403, error: LAWS_OFFER_VERIFY_PENDING_AR },
    { name: "claimed before", deps: { lawsOfferGate: gateOf({ ok: false, error: "already_claimed" }) }, status: 409, error: LAWS_OFFER_ALREADY_AR },
    { name: "a running library", deps: { lawsOfferGate: gateOf({ ok: false, error: "library_active" }) }, status: 409, error: LAWS_OFFER_ACTIVE_AR },
    { name: "an unknown gate error", deps: { lawsOfferGate: gateOf({ ok: false, error: "something_new" }) }, status: 503, error: LAWS_OFFER_UNAVAILABLE_AR },
    { name: "the library locked for the account", deps: { lawsOfferGate: gateOf({ ok: true, stage: "paid150" }), libraryAccountAllowed: async () => false }, status: 403, error: LIBRARY_ACCOUNT_LOCKED_AR },
  ];
  for (const c of cases) {
    const { client: admin, log } = db(c.userType ?? "lawyer");
    const m = moyasar();
    const deps: CheckoutDeps = { admin, client: m.client, now: () => NOW, lawsOfferGate: gateOf({ ok: true, stage: "paid150" }), ...c.deps };
    const r = await startCheckoutWith(deps, input(c.input));
    assert.equal(r.status, c.status, `${c.name}: ${JSON.stringify(r.body)}`);
    assert.equal((r.body as { error?: string }).error, c.error, c.name);
    assert.equal(inserts(log).length, 0, `${c.name}: no order`);
    assert.equal(m.intents.length, 0, `${c.name}: no intent`);
  }
});

test("checkout: the licence refusal sends an unverified lawyer to the verify page, not a pending one", async () => {
  const run = async (status: string) => {
    const { client: admin } = db();
    return startCheckoutWith(
      { admin, client: moyasar().client, now: () => NOW, lawsOfferGate: gateOf({ ok: false, error: "license_verification_required", verification_status: status }) },
      input(),
    );
  };
  assert.equal(((await run("none")).body as { verifyHref?: string }).verifyHref, LIBRARY_TRIAL_VERIFY_HREF);
  assert.equal(((await run("pending")).body as { verifyHref?: string }).verifyHref, undefined);
});

test("checkout of any OTHER item never asks the laws-offer gate", async () => {
  const { client: admin } = db();
  let asked = 0;
  const r = await startCheckoutWith(
    { admin, client: moyasar().client, now: () => NOW, lawsOfferGate: async () => { asked += 1; return { ok: true, stage: "paid150" }; } },
    input({ itemId: "lib-q1" }),
  );
  assert.equal(r.status, 200);
  assert.equal(asked, 0);
});

// ── fix round 1 (review I2a): a pending order refuses a second purchase ─────

test("parseLawsOfferGate: order_pending carries the order's status and the stage (a non-stage is dropped, never guessed)", () => {
  assert.deepEqual(parseLawsOfferGate({ ok: false, error: "order_pending", order_status: "paid", stage: "paid150" }), {
    ok: false,
    error: "order_pending",
    orderStatus: "paid",
    stage: "paid150",
  });
  assert.deepEqual(parseLawsOfferGate({ ok: false, error: "order_pending", order_status: "initiated", stage: "paid200" }), {
    ok: false,
    error: "order_pending",
    orderStatus: "initiated",
  });
});

test("lawsOfferGateRefusal: order_pending → 409 «طلبك السابق قيد المعالجة…» with its own code", () => {
  const r = lawsOfferGateRefusal({ ok: false, error: "order_pending", orderStatus: "paid" }, "lawyer");
  assert.equal(r.status, 409);
  assert.equal(r.body.error, LAWS_OFFER_PENDING_AR);
  assert.equal(r.body.code, LAWS_OFFER_CODES.pending);
  assert.match(LAWS_OFFER_PENDING_AR, /^طلبك السابق قيد المعالجة/);
  assert.doesNotMatch(LAWS_OFFER_PENDING_AR, /LAWYER30|مجان/);
});

test("lawsOfferGateForDisplay: an OPEN earlier order is the POST's to supersede (the page and the card read the stage); a PAID one stays pending", () => {
  for (const orderStatus of ["created", "initiated"]) {
    assert.deepEqual(lawsOfferGateForDisplay({ ok: false, error: "order_pending", orderStatus, stage: "paid150" }), { ok: true, stage: "paid150" });
  }
  const paid = { ok: false as const, error: "order_pending", orderStatus: "paid", stage: "paid300" as const };
  assert.deepEqual(lawsOfferGateForDisplay(paid), paid);
  // no readable stage → the refusal stands (never a guessed price)
  const noStage = { ok: false as const, error: "order_pending", orderStatus: "created" };
  assert.deepEqual(lawsOfferGateForDisplay(noStage), noStage);
  for (const g of [{ ok: true as const, stage: "paid150" as const }, { ok: false as const, error: "already_claimed" }]) {
    assert.deepEqual(lawsOfferGateForDisplay(g), g);
  }
});

/** One earlier OPEN laws-offer order (no payment reached it yet), with an intent. */
function dbWithEarlierOrder(seq: string[]) {
  return fakeDb((q) => {
    if (q.table === "profiles") return { data: { user_type: "lawyer" } };
    if (q.table === "platform_settings") return { data: null };
    if (q.table === "payment_orders" && q.op === "select") {
      return { data: [{ id: "00000000-0000-0000-0000-0000000028dd", item_id: "laws-offer", status: "initiated", moyasar_intent_id: "pi_old", moyasar_payment_id: null }] };
    }
    if (q.table === "payment_orders" && q.op === "update" && (q.payload as { status?: string } | undefined)?.status === "cancelled") {
      seq.push("close");
      return { data: [{ id: "00000000-0000-0000-0000-0000000028dd" }] };
    }
    if (q.table === "payment_orders" && q.op === "insert") return { data: { id: NEW_ORDER } };
    if (q.table === "payment_orders" && q.op === "update") return { data: [{ id: NEW_ORDER }] };
    return { data: null };
  });
}

function moyasarCancel(seq: string[], cancels: boolean) {
  const m = moyasar();
  const client = m.client as unknown as Record<string, unknown>;
  client.cancelIntent = async (id: string) => {
    seq.push(`cancel ${id}`);
    return cancels ? { ok: true as const, data: { id, status: "canceled" } } : { ok: false as const, error: "intent is paid", status: 400 };
  };
  return m;
}

test("checkout: the buyer's own cancellable open laws-offer order is superseded BEFORE the gate — a reload or the 50-min intent refresh never meets order_pending", async () => {
  const seq: string[] = [];
  const { client: admin, log } = dbWithEarlierOrder(seq);
  const m = moyasarCancel(seq, true);
  const r = await startCheckoutWith(
    {
      admin,
      client: m.client,
      now: () => NOW,
      lawsOfferGate: async () => {
        seq.push("gate");
        return { ok: true, stage: "paid150" };
      },
    },
    input(),
  );
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(seq.slice(0, 3), ["cancel pi_old", "close", "gate"], seq.join(" → "));
  assert.equal(inserts(log).length, 1);
});

test("checkout: an earlier order Moyasar will not cancel (paid, the callback lost) → 409 order_pending; no order, no intent", async () => {
  const seq: string[] = [];
  const { client: admin, log } = dbWithEarlierOrder(seq);
  const m = moyasarCancel(seq, false);
  const r = await startCheckoutWith(
    {
      admin,
      client: m.client,
      now: () => NOW,
      // the SQL still sees the open order (younger than 65 min) → order_pending
      lawsOfferGate: async () => {
        seq.push("gate");
        return parseLawsOfferGate({ ok: false, error: "order_pending", order_status: "initiated", stage: "paid150" });
      },
    },
    input(),
  );
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal((r.body as { error?: string }).error, LAWS_OFFER_PENDING_AR);
  assert.deepEqual(seq, ["cancel pi_old", "gate"], "not closed: Moyasar refused the cancel");
  assert.equal(inserts(log).length, 0);
  assert.equal(m.intents.length, 0);
});

// ── the grant ───────────────────────────────────────────────────────────────

const ORDER = {
  id: "00000000-0000-0000-0000-0000000028cc",
  user_id: USER,
  kind: "library",
  item_id: "laws-offer",
  billing: "once",
  metadata: { laws_offer: { stage: "paid150" } },
};

function grantDeps(answer: { data?: unknown; error?: { code?: string; message?: string } | null }) {
  const { client: admin, log } = fakeDb((q) => (q.op === "rpc" ? answer : { data: null }));
  let libraryGrants = 0;
  const deps = {
    admin,
    ranks: {},
    grantLibrary: async () => {
      libraryGrants += 1;
      return { ok: true as const, id: "g", endsAt: new Date() };
    },
  } as unknown as Parameters<typeof grantPurchaseWith>[0];
  return { deps, log, libraryGrants: () => libraryGrants };
}

test("grantPurchase: a laws-offer order goes to laws_offer_paid_grant, never the generic lib-m1 grant", async () => {
  for (const [answer, want] of [
    [{ ok: true, result: "granted", stage: "paid150" }, { ok: true, alreadyEntitled: false }],
    [{ ok: true, result: "already", stage: "paid150" }, { ok: true, alreadyEntitled: false }],
    // fix round 1 (review I2b): claimed before → the refund review WITH a reason, so staff are alerted
    [{ ok: true, result: "claimed", stage: "free" }, { ok: true, alreadyEntitled: true, refundReason: "laws_offer_claimed" }],
  ] as const) {
    const g = grantDeps({ data: answer });
    const r = await grantPurchaseWith(g.deps, ORDER as never);
    assert.deepEqual(r, want, JSON.stringify(answer));
    const calls = g.log.filter((q) => q.op === "rpc");
    assert.deepEqual(calls.map((q) => [q.table, q.payload]), [["laws_offer_paid_grant", { p_order: ORDER.id }]]);
    assert.equal(g.libraryGrants(), 0);
  }
});

test("grantPurchase: a refused or failed laws_offer_paid_grant is not ok (the sweep retries; nothing guessed)", async () => {
  for (const answer of [
    { data: { ok: false, error: "not_paid" } },
    { data: { ok: true, result: "something" } },
    { data: null },
    { data: null, error: { code: "42883", message: "function does not exist" } },
    { data: null, error: { code: "57014", message: "timeout" } },
  ]) {
    const g = grantDeps(answer);
    const r = await grantPurchaseWith(g.deps, ORDER as never);
    assert.equal(r.ok, false, JSON.stringify(answer));
    assert.equal(g.libraryGrants(), 0);
  }
  const missing = await grantPurchaseWith(grantDeps({ data: null, error: { code: "42883", message: "x" } }).deps, ORDER as never);
  assert.equal(missing.ok === false && missing.missing, true, "a missing function is reported as missing (20261229_10 not run)");
});

// ── the public stage API ────────────────────────────────────────────────────

test("buildLawsOfferStageReply: the stage, its end, the price with VAT on the server's clock", () => {
  const OWNER_START = "2026-12-09T21:00:00.000000Z";
  const at = (iso: string) => new Date(iso);
  assert.deepEqual(buildLawsOfferStageReply(undefined, at("2026-12-25T00:00:00Z"), 15), {
    stage: "legacy", endsAt: null, net: 0, vatPercent: 15, total: 0, serverNow: "2026-12-25T00:00:00.000Z",
  });
  assert.deepEqual(buildLawsOfferStageReply(OWNER_START, at("2026-12-12T00:00:00+03:00"), 15), {
    stage: "free", endsAt: "2026-12-19T21:00:00.000Z", net: 0, vatPercent: 15, total: 0, serverNow: "2026-12-11T21:00:00.000Z",
  });
  // l30: the start alone — paid150 from +10 days with no end, never an automatic paid300
  assert.deepEqual(buildLawsOfferStageReply(OWNER_START, at("2026-12-20T00:00:00+03:00"), 15), {
    stage: "paid150", endsAt: null, net: 15000, vatPercent: 15, total: 17250, serverNow: "2026-12-19T21:00:00.000Z",
  });
  assert.deepEqual(buildLawsOfferStageReply(OWNER_START, at("2027-01-19T00:00:00+03:00"), 0), {
    stage: "paid150", endsAt: null, net: 15000, vatPercent: 0, total: 15000, serverNow: "2027-01-18T21:00:00.000Z",
  });
  // l30: the owner's decision of 11 Dec — free until 31 Dec, paid150 from 1 Jan; paid300 only once its start is set
  const decision = { stage1: OWNER_START, stage2: "2026-12-31T21:00:00.000000Z", stage3: null };
  assert.deepEqual(buildLawsOfferStageReply(decision, at("2026-12-25T00:00:00+03:00"), 15), {
    stage: "free", endsAt: "2026-12-31T21:00:00.000Z", net: 0, vatPercent: 15, total: 0, serverNow: "2026-12-24T21:00:00.000Z",
  });
  assert.deepEqual(buildLawsOfferStageReply(decision, at("2027-06-01T00:00:00+03:00"), 15), {
    stage: "paid150", endsAt: null, net: 15000, vatPercent: 15, total: 17250, serverNow: "2027-05-31T21:00:00.000Z",
  });
  const withPaid300 = { ...decision, stage3: "2027-01-31T21:00:00.000000Z" };
  assert.deepEqual(buildLawsOfferStageReply(withPaid300, at("2027-01-05T00:00:00+03:00"), 15), {
    stage: "paid150", endsAt: "2027-01-31T21:00:00.000Z", net: 15000, vatPercent: 15, total: 17250, serverNow: "2027-01-04T21:00:00.000Z",
  });
  assert.deepEqual(buildLawsOfferStageReply(withPaid300, at("2027-02-02T00:00:00+03:00"), 0), {
    stage: "paid300", endsAt: null, net: 30000, vatPercent: 0, total: 30000, serverNow: "2027-02-01T21:00:00.000Z",
  });
  // every answer passes the browser's own reader
  for (const setting of [OWNER_START, decision, withPaid300]) {
    for (const iso of ["2026-12-01T00:00:00Z", "2026-12-25T00:00:00Z", "2027-01-05T00:00:00Z", "2027-03-01T00:00:00Z"]) {
      const r = buildLawsOfferStageReply(setting, at(iso), 15);
      assert.deepEqual(parseLawsOfferStageReply(r), r, iso);
    }
  }
});

test("GET /api/v1/campaigns/laws-offer-stage: force-dynamic, no-store, built by buildLawsOfferStageReply", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../app/api/v1/campaigns/laws-offer-stage/route.ts", import.meta.url), "utf8");
  assert.match(src, /export const dynamic = "force-dynamic";/);
  assert.match(src, /"Cache-Control": "private, no-store"/);
  assert.match(src, /buildLawsOfferStageReply\(/);
  assert.match(src, /export async function GET\(/);
  assert.doesNotMatch(src, /max-age|s-maxage|revalidate/);
});

test("the checkout route wires the laws-offer gate (laws_offer_paid_check through readLawsOfferGate)", async () => {
  const { readFileSync } = await import("node:fs");
  const route = readFileSync(new URL("../../app/api/v1/payments/checkout/route.ts", import.meta.url), "utf8");
  assert.match(route, /lawsOfferGate: \(userId\) => readLawsOfferGate\(admin, userId\)/);
  const server = readFileSync(new URL("./lawsOfferServer.ts", import.meta.url), "utf8");
  assert.match(server, /rpc\(LAWS_OFFER_PAID_CHECK_RPC, \{ p_user: userId \}\)/);
  assert.match(server, /parseLawsOfferGate\(/);
});

// ── the /checkout page ──────────────────────────────────────────────────────

test("/checkout?item=laws-offer: billed once only; no coupon field; its own notes (no library-plan points promised)", async () => {
  const { parseCheckoutQuery, couponFieldShown, checkoutItemNotes } = await import("../payments/checkoutView.ts");
  assert.deepEqual(parseCheckoutQuery("laws-offer", "once"), { ok: true, itemId: "laws-offer", billing: "once" });
  assert.deepEqual(parseCheckoutQuery("laws-offer", "monthly"), { ok: false });
  assert.deepEqual(parseCheckoutQuery("laws-offer", "yearly"), { ok: false });
  // every other item still needs to be on sale
  assert.deepEqual(parseCheckoutQuery("topup-50", "once"), { ok: false, notForSale: true });
  const item = PAYABLE_ITEMS["laws-offer"];
  assert.equal(couponFieldShown(item, true), false);
  assert.equal(couponFieldShown(PAYABLE_ITEMS["lib-m1"], true), true);
  const notes = checkoutItemNotes(item, { libraryMinPoints: 50, libraryQuestionPoints: 5, billing: "once" });
  assert.deepEqual(notes, LAWS_OFFER_CHECKOUT_NOTES_AR);
  assert.ok(notes.some((n) => n.includes("٣٠ يوماً")));
  assert.ok(notes.some((n) => n.includes("دون تجديد تلقائي")));
  assert.ok(!notes.some((n) => /نقطة|نقاط/.test(n)), "no points line: the grant gives the 25 fallback points only when few welcome questions are left");
});

test("/checkout page: laws-offer goes through the POST's gate and price, never the founder discount or a coupon", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../../app/checkout/page.tsx", import.meta.url), "utf8");
  assert.match(page, /readLawsOfferGate\(/);
  assert.match(page, /quoteLawsOffer\(lawsOfferStage, undefined, vatPercentFor\(vatRegistered === true\)\)/);
  assert.match(page, /if \(priced\.ok && !lawsOfferStage && founderDiscountApplies\(item\.kind\)\)/);
  assert.match(page, /lawsOfferGateRefusal\(/);
  // fix round 1 (review I2a): the page never writes, so the buyer's own OPEN order is the POST's to supersede
  assert.match(page, /const gate = rawGate \? lawsOfferGateForDisplay\(rawGate\) : null;/);
});

test("merge review I-3: the laws-offer gate «pending» with no photo on file asks for the photo (checkout, its POST and the /laws-offer card)", async () => {
  const pending = { ok: false as const, error: "license_verification_required", verificationStatus: "pending" };
  const none = lawsOfferGateWithLicencePhoto(pending, false);
  assert.deepEqual(none, { ...pending, verificationStatus: "none" });
  const refusal = lawsOfferGateRefusal(none as Extract<typeof none, { ok: false }>, "lawyer");
  assert.equal(refusal.body.error, LAWS_OFFER_VERIFY_AR);
  assert.equal(refusal.body.verifyHref, LIBRARY_TRIAL_VERIFY_HREF);
  assert.equal(lawsOfferPaidViewFor({ userLoading: false, signedIn: true, gate: none, timedOut: false }), "verify", "the card's «ارفع صورة الرخصة الآن»");
  // a photo on file, or one that could not be read: under review, as before
  for (const onFile of [true, null]) {
    const g = lawsOfferGateWithLicencePhoto(pending, onFile);
    assert.deepEqual(g, pending, String(onFile));
    assert.equal(lawsOfferPaidViewFor({ userLoading: false, signedIn: true, gate: g, timedOut: false }), "verify_pending");
  }
  // other gates pass through untouched
  const claimed = { ok: false as const, error: "already_claimed" };
  assert.equal(lawsOfferGateWithLicencePhoto(claimed, false), claimed);
  // the one server read the three callers share asks for the photo only on a «pending» licence refusal
  const { readFileSync } = await import("node:fs");
  const server = readFileSync(new URL("./lawsOfferServer.ts", import.meta.url), "utf8");
  assert.match(server, /if \(!lawsOfferGateAsksPhoto\(gate\)\) return gate;/);
  assert.match(server, /return lawsOfferGateWithLicencePhoto\(gate, await readLicencePhotoOnFile\(admin, userId\)\.catch\(\(\) => null\)\);/);
});
