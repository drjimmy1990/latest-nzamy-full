/**
 * checkoutView.test.ts — the pure half of the /checkout screen and of the buy
 * buttons (Moyasar payments B1, Task 7): where a buy button goes, what the
 * screen says about an item, and the Moyasar.init config.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PAYABLE_ITEMS } from "./catalog.ts";
import { TOPUP_SPEND_REFUND_LINE_AR } from "./billingView.ts";
import { VAT_NOTICE } from "../pricing/vatNotice.ts";
import { readFileSync } from "node:fs";
import { FOUNDER_SEAT_HOLD_MS, type CheckoutResponse } from "./checkoutRules.ts";
import {
  TOPUP_LIBRARY_EXPIRY_GENERIC_AR,
  checkoutRequestBody,
  buyButtonAction,
  checkoutBillingFor,
  checkoutHref,
  checkoutItemNotes,
  gatewayAllowsCheckout,
  initiatingResult,
  intentNeedsRefresh,
  listedVatNotice,
  moyasarInitConfig,
  moyasarMethods,
  needsNewCheckout,
  parseCheckoutQuery,
  parseCheckoutResponse,
  SEAT_HOLD_MARGIN_MS,
  parseCouponPreview,
  couponFieldShown,
  quoteVatNotice,
  refreshDecision,
  INTENT_EXPIRY_MARGIN_MS,
  INTENT_REFRESH_MS,
  billingLabelAr,
  POINT_VALUE_LINE_AR,
} from "./checkoutView.ts";

// ── checkoutHref ────────────────────────────────────────────────────────────

test("checkoutHref: a signed-in buyer with the gateway on goes to /checkout", () => {
  assert.equal(checkoutHref("lawyer-pro", "yearly", true, true), "/checkout?item=lawyer-pro&billing=yearly");
  assert.equal(checkoutHref("lawyer-pro", "monthly", true, true), null, "the professionals' monthly cycle is retired (owner, 26 Oct)");
  assert.equal(checkoutHref("ind-ai", "yearly", true, true), "/checkout?item=ind-ai&billing=yearly");
  assert.equal(checkoutHref("firm-basic", "yearly", true, true), "/checkout?item=firm-basic&billing=yearly");
  // q329 (owner package of 1 Nov 2026): no buy link for a cancelled plan or cycle
  for (const [id, billing] of [
    ["ind-ai", "monthly"],
    ["ind-ai", "quarterly"],
    ["ind-ai", "semiannual"],
    ["ind-preventive", "monthly"],
    ["ind-preventive", "yearly"],
    ["ind-litigation", "monthly"],
    ["ind-litigation", "yearly"],
  ] as const) {
    assert.equal(checkoutHref(id, billing, true, true), null, `${id} ${billing}`);
  }
});

test("checkoutHref: top-ups and library plans are paid once, whatever the /pricing toggle says", () => {
  assert.equal(checkoutHref("topup-250", "monthly", true, true), "/checkout?item=topup-250&billing=once");
  assert.equal(checkoutHref("topup-1000", "yearly", true, true), "/checkout?item=topup-1000&billing=once");
  assert.equal(checkoutHref("lib-q1", "monthly", true, true), "/checkout?item=lib-q1&billing=once");
  assert.equal(checkoutHref("lib-annual", "once", true, true), "/checkout?item=lib-annual&billing=once");
});

test("checkoutHref: null keeps today's request flow (gateway off, guest, or not sold online)", () => {
  assert.equal(checkoutHref("lawyer-pro", "yearly", false, true), null, "gateway off (owner ٢٤٦)");
  assert.equal(checkoutHref("lawyer-pro", "yearly", true, false), null, "guest");
  assert.equal(checkoutHref("lawyer-pro", "yearly", false, false), null);
  for (const id of ["provider-pro", "lib-firm-small", "lib-firm-enterprise", "micro-shield", "gov-department", "free", "", "constructor", "__proto__"]) {
    assert.equal(checkoutHref(id, "monthly", true, true), null, id);
  }
  // a plan has no one-off price
  assert.equal(checkoutHref("lawyer-pro", "once", true, true), null);
});

test("checkoutBillingFor maps the toggle to a billing the item offers", () => {
  assert.equal(checkoutBillingFor(PAYABLE_ITEMS["ind-ai"], "monthly"), null, "q329: retired");
  assert.equal(checkoutBillingFor(PAYABLE_ITEMS["ind-ai"], "yearly"), "yearly");
  assert.equal(checkoutBillingFor(PAYABLE_ITEMS["ind-ai"], "once"), null);
  assert.equal(checkoutBillingFor(PAYABLE_ITEMS["topup-100"], "monthly"), "once");
  assert.equal(checkoutBillingFor(PAYABLE_ITEMS["lib-q2"], "yearly"), "once");
});

test("gatewayAllowsCheckout: only Moyasar, enabled, and loaded", () => {
  assert.equal(gatewayAllowsCheckout({ disabled: false, provider: "moyasar", loading: false }), true);
  assert.equal(gatewayAllowsCheckout({ disabled: false, provider: "moyasar" }), true);
  assert.equal(gatewayAllowsCheckout({ disabled: true, provider: "moyasar", loading: false }), false);
  // the stub gateway (local/staging) is "enabled" but the checkout answers 503
  assert.equal(gatewayAllowsCheckout({ disabled: false, provider: "stub", loading: false }), false);
  assert.equal(gatewayAllowsCheckout({ disabled: false, provider: "moyasar", loading: true }), false);
  assert.equal(gatewayAllowsCheckout({ disabled: false, provider: null, loading: false }), false);
});

// ── the query string ────────────────────────────────────────────────────────

test("parseCheckoutQuery accepts an item and a billing it offers", () => {
  assert.deepEqual(parseCheckoutQuery("lawyer-pro", "yearly"), { ok: true, itemId: "lawyer-pro", billing: "yearly" });
  assert.deepEqual(parseCheckoutQuery(["topup-100", "x"], "once"), { ok: true, itemId: "topup-100", billing: "once" });
  // §6أ: the new cycles where the revised doc prices them (ind-ai's are retired, q329)
  assert.deepEqual(parseCheckoutQuery("ind-ai", "yearly"), { ok: true, itemId: "ind-ai", billing: "yearly" });
  assert.deepEqual(parseCheckoutQuery("firm-basic", "quarterly"), { ok: true, itemId: "firm-basic", billing: "quarterly" });
  for (const [item, billing] of [
    [undefined, "monthly"],
    ["lawyer-pro", undefined],
    ["nope", "monthly"],
    ["__proto__", "monthly"],
    ["lawyer-pro", "once"],
    ["topup-100", "monthly"],
    ["lawyer-pro", "weekly"],
    // a real cycle the item never listed (l14: lawyer-pro is sold quarterly now)
    ["consultant-independent", "quarterly"],
    ["lawyer-bundle", "monthly"],
    ["ind-preventive", "semiannual"],
  ] as const) {
    assert.deepEqual(parseCheckoutQuery(item, billing), { ok: false }, `${item} ${billing}`);
  }
});

test("parseCheckoutQuery: a retired cycle (lawyer-pro monthly) is «no longer sold», not «unknown»", () => {
  for (const id of ["lawyer-pro", "consultant-independent", "firm-basic", "firm-enterprise"]) {
    assert.deepEqual(parseCheckoutQuery(id, "monthly"), { ok: false, notForSale: true }, id);
  }
});

test("q329: a direct /checkout?item=… for a cancelled individual plan or cycle is «no longer sold», not «unknown»", () => {
  for (const [id, billing] of [
    ["ind-ai", "monthly"],
    ["ind-ai", "quarterly"],
    ["ind-ai", "semiannual"],
    ["ind-preventive", "monthly"],
    ["ind-preventive", "yearly"],
    ["ind-litigation", "monthly"],
    ["ind-litigation", "yearly"],
  ] as const) {
    assert.deepEqual(parseCheckoutQuery(id, billing), { ok: false, notForSale: true }, `${id} ${billing}`);
  }
});

// ── what the screen says ────────────────────────────────────────────────────

test("٢٥٨: listedVatNotice is the one exclusive sentence for every item — individuals and the library included", () => {
  for (const item of Object.values(PAYABLE_ITEMS)) {
    assert.equal(listedVatNotice(item), VAT_NOTICE.exclusive.ar, item.id);
  }
});

test("٢٥٨: quoteVatNotice is the same sentence", () => {
  assert.equal(quoteVatNotice("exclusive"), VAT_NOTICE.exclusive.ar);
});

test("billingLabelAr names every cycle in Arabic", () => {
  assert.equal(billingLabelAr("monthly"), "اشتراك شهري");
  assert.equal(billingLabelAr("quarterly"), "اشتراك ربع سنوي");
  assert.equal(billingLabelAr("semiannual"), "اشتراك نصف سنوي");
  assert.equal(billingLabelAr("yearly"), "اشتراك سنوي");
  assert.equal(billingLabelAr("once"), "دفعة واحدة");
});

test("task 5 review M5: retired ind-litigation keeps resolving by id, but /checkout never shows it, so it has no note line", () => {
  assert.equal(PAYABLE_ITEMS["ind-litigation"].id, "ind-litigation");
  assert.deepEqual(parseCheckoutQuery("ind-litigation", "yearly"), { ok: false, notForSale: true });
  assert.deepEqual(checkoutItemNotes(PAYABLE_ITEMS["ind-litigation"]), []);
});

test("checkoutItemNotes: each top-up states the validity the catalog grants and the point's value (l12 Q87); the points are in its label already", () => {
  // l14 (owner ٢٠٦): after the point's value, the spend order and what it means for a refund
  const V = POINT_VALUE_LINE_AR;
  assert.equal(V, "النقطة = ريال سعودي واحد قبل ضريبة القيمة المضافة");
  const R = TOPUP_SPEND_REFUND_LINE_AR;
  assert.deepEqual(checkoutItemNotes(PAYABLE_ITEMS["topup-100"]), ["صالحة ٣ أشهر من تاريخ الشراء", V, R]);
  assert.deepEqual(checkoutItemNotes(PAYABLE_ITEMS["topup-250"]), ["صالحة ٣ أشهر من تاريخ الشراء", V, R]);
  assert.deepEqual(checkoutItemNotes(PAYABLE_ITEMS["topup-500"]), ["صالحة ٣ أشهر من تاريخ الشراء", V, R]);
  assert.deepEqual(checkoutItemNotes(PAYABLE_ITEMS["topup-1000"]), ["صالحة ٦ أشهر من تاريخ الشراء", V, R]);
  for (const id of ["topup-2500", "topup-5000", "topup-10000"]) {
    assert.deepEqual(checkoutItemNotes(PAYABLE_ITEMS[id]), ["صالحة ١٢ شهراً من تاريخ الشراء", V, R], id);
  }
  // every top-up label names its points, so the screen shows them once (l12 Q88a: points = price)
  for (const [id, points] of [
    ["topup-100", "١٠٠ نقطة"], ["topup-250", "٢٥٠ نقطة"], ["topup-500", "٥٠٠ نقطة"], ["topup-1000", "١٬٠٠٠ نقطة"],
    ["topup-2500", "٢٬٥٠٠ نقطة"], ["topup-5000", "٥٬٠٠٠ نقطة"], ["topup-10000", "١٠٬٠٠٠ نقطة"],
  ]) {
    assert.ok(PAYABLE_ITEMS[id].labelAr.includes(points), id);
  }
  // a top-up whose label does not name its points still gets the line
  assert.deepEqual(checkoutItemNotes({ ...PAYABLE_ITEMS["topup-100"], labelAr: "شحن" }), ["١٠٠ نقطة", "صالحة ٣ أشهر من تاريخ الشراء", V, R]);
});

test("checkoutItemNotes: the library states its access length; firm plans promise no seats", () => {
  assert.deepEqual(checkoutItemNotes(PAYABLE_ITEMS["lib-q1"]), ["وصول إلى المكتبة القانونية لمدة ٩٠ يوماً"]);
  assert.deepEqual(checkoutItemNotes(PAYABLE_ITEMS["lib-annual"]), ["وصول إلى المكتبة القانونية لمدة ٣٦٥ يوماً"]);
  for (const id of ["firm-basic", "firm-enterprise"]) {
    const notes = checkoutItemNotes(PAYABLE_ITEMS[id]).join(" ");
    assert.doesNotMatch(notes, /مقعد|مقاعد|مستخدم|seat/i, id);
  }
  for (const id of Object.keys(PAYABLE_ITEMS)) {
    assert.doesNotMatch(checkoutItemNotes(PAYABLE_ITEMS[id]).join(" "), /مقعد|مقاعد|seat/i, id);
  }
});

test("checkoutItemNotes: the founder membership states its length and what activation grants (20261101_10), nothing more", () => {
  assert.deepEqual(checkoutItemNotes(PAYABLE_ITEMS["lawyer-founder-2026"]), [
    "عضوية لمدة ١٢ شهراً من تاريخ التفعيل",
    "٦ أعمال بالصائغ القانوني",
    "وصول إلى المكتبة القانونية لمدة ٣٦٥ يوماً",
  ]);
  // the card's promises that this plan does not grant (global constraints)
  const notes = checkoutItemNotes(PAYABLE_ITEMS["lawyer-founder-2026"]).join(" ");
  assert.doesNotMatch(notes, /دعوة|ضيف|غيغا|GB|أكاديمية|تجديد|مقعد/);
});

// ── the buy buttons while the status loads ──────────────────────────────────

test("buyButtonAction: checkout / wait / request", () => {
  const on = { disabled: false, provider: "moyasar", loading: false };
  const off = { disabled: true, provider: null, loading: false };
  const loading = { disabled: true, provider: null, loading: true };
  assert.deepEqual(buyButtonAction("lawyer-pro", "yearly", on, true), {
    kind: "checkout",
    href: "/checkout?item=lawyer-pro&billing=yearly",
  });
  assert.deepEqual(buyButtonAction("topup-500", "monthly", on, true), {
    kind: "checkout",
    href: "/checkout?item=topup-500&billing=once",
  });
  assert.deepEqual(buyButtonAction("lawyer-pro", "yearly", off, true), { kind: "request" }, "gateway off (٢٤٦)");
  // a sellable item is not turned into a request while the status is unknown
  assert.deepEqual(buyButtonAction("lawyer-pro", "yearly", loading, true), { kind: "wait" });
  assert.deepEqual(buyButtonAction("lib-q1", "once", loading, true), { kind: "wait" });
  // items not sold online never wait on the gateway
  assert.deepEqual(buyButtonAction("provider-pro", "monthly", loading, true), { kind: "request" });
  assert.deepEqual(buyButtonAction("lib-firm-small", "monthly", on, true), { kind: "request" });
  // guests are the caller's business (register / login navigation)
  assert.deepEqual(buyButtonAction("lawyer-pro", "yearly", on, false), { kind: "request" });
});

// ── the Moyasar form ────────────────────────────────────────────────────────

const ORDER = "0b8f9a3e-1111-4222-8333-444455556666";
const RESPONSE: CheckoutResponse = {
  orderId: ORDER,
  intentId: "pi_123",
  clientSecret: "pi_123_secret_abc",
  publishableKey: "pk_test_abc",
  amountHalalas: 45885,
  descriptionAr: "NEZAMY — المحامي المحترف",
  saveCard: true,
  quote: { net: 39900, vat: 5985, total: 45885, vatMode: "exclusive" },
  callbackUrl: `https://nezamy.example/payments/result?order=${ORDER}`,
  expiresAt: "2026-10-22T11:00:00.000Z",
};

const opts = (over: Partial<Parameters<typeof moyasarInitConfig>[1]> = {}) => ({
  element: ".mysr-form",
  applePayFlag: undefined,
  initiate: async () => RESPONSE,
  onNeedsNewCheckout: () => {},
  ...over,
});

test("moyasarMethods: Apple Pay only with a publishable key and the flag set to 'true'", () => {
  assert.deepEqual(moyasarMethods("pk_test_abc", "true"), ["creditcard", "applepay"]);
  assert.deepEqual(moyasarMethods("pk_test_abc", undefined), ["creditcard"]);
  assert.deepEqual(moyasarMethods("pk_test_abc", "1"), ["creditcard"]);
  assert.deepEqual(moyasarMethods("pk_test_abc", "TRUE"), ["creditcard"]);
  assert.deepEqual(moyasarMethods("", "true"), ["creditcard"]);
});

test("initiatingResult hands Moyasar the intent, the order id as payment metadata and the server's callback", () => {
  const r = initiatingResult(RESPONSE);
  assert.deepEqual(r, {
    payment_intent: { id: "pi_123", client_secret: "pi_123_secret_abc" },
    amount: 45885,
    metadata: { order_id: ORDER },
    callback_url: RESPONSE.callbackUrl,
  });
  // only keys Moyasar lets on_initiating change (any other key throws there)
  const allowed = new Set(["callback_url", "description", "metadata", "amount", "splits", "publishable_api_key", "currency", "save_card", "use_payment_intent", "payment_intent"]);
  for (const k of Object.keys(r)) assert.ok(allowed.has(k), k);
});

test("moyasarInitConfig: the values the brief pins, and the server's callback URL", async () => {
  let calls = 0;
  const cfg = moyasarInitConfig(RESPONSE, opts({ initiate: async () => (calls++, RESPONSE) }));
  assert.equal(cfg.element, ".mysr-form");
  assert.equal(cfg.amount, 45885);
  assert.equal(cfg.currency, "SAR");
  assert.equal(cfg.description, "NEZAMY — المحامي المحترف");
  assert.equal(cfg.publishable_api_key, "pk_test_abc");
  assert.equal(cfg.callback_url, RESPONSE.callbackUrl);
  assert.deepEqual(cfg.metadata, { order_id: ORDER });
  assert.deepEqual(cfg.methods, ["creditcard"]);
  assert.deepEqual(cfg.supported_networks, ["mada", "visa", "mastercard"]);
  assert.equal(cfg.language, "ar");
  assert.equal(cfg.use_payment_intent, true);
  assert.deepEqual(cfg.credit_card, { save_card: true });
  assert.deepEqual(cfg.apple_pay, {
    country: "SA",
    label: "NEZAMY",
    validate_merchant_url: "https://api.moyasar.com/v1/applepay/initiate",
  });
  const result = await cfg.on_initiating();
  assert.equal(calls, 1);
  assert.deepEqual(result, initiatingResult(RESPONSE));
});

test("moyasarInitConfig: the callbacks are async functions (the form refuses any other kind)", () => {
  const cfg = moyasarInitConfig(RESPONSE, opts());
  assert.equal(cfg.on_initiating.constructor.name, "AsyncFunction");
  assert.equal(cfg.on_failure.constructor.name, "AsyncFunction");
});

test("moyasarInitConfig: one-off items keep no card; Apple Pay follows the flag", () => {
  const once = { ...RESPONSE, saveCard: false };
  const cfg = moyasarInitConfig(once, opts({ applePayFlag: "true", initiate: async () => once }));
  assert.deepEqual(cfg.credit_card, { save_card: false });
  assert.deepEqual(cfg.methods, ["creditcard", "applepay"]);
});

test("moyasarInitConfig: on_initiating uses the intent it is given, or false when none can be had", async () => {
  const other = "11111111-2222-4333-8444-555566667777";
  const fresh = {
    ...RESPONSE,
    orderId: other,
    intentId: "pi_new",
    clientSecret: "pi_new_secret",
    callbackUrl: `https://nezamy.example/payments/result?order=${other}`,
  };
  const r = await moyasarInitConfig(RESPONSE, opts({ initiate: async () => fresh })).on_initiating();
  assert.ok(r && typeof r === "object");
  assert.deepEqual(r.payment_intent, { id: "pi_new", client_secret: "pi_new_secret" });
  assert.deepEqual(r.metadata, { order_id: other });
  assert.equal(r.callback_url, fresh.callbackUrl);

  assert.equal(await moyasarInitConfig(RESPONSE, opts({ initiate: async () => null })).on_initiating(), false);
});

test("moyasarInitConfig: every on_failure call asks for a new checkout — a string message or an object", async () => {
  let asked = 0;
  const cfg = moyasarInitConfig(RESPONSE, opts({ onNeedsNewCheckout: () => asked++ }));
  // Moyasar documents on_failure as receiving a STRING message
  await cfg.on_failure("Payment failed: insufficient funds");
  assert.equal(asked, 1);
  await cfg.on_failure("");
  assert.equal(asked, 2);
  // objects seen from the form: a not-fulfillable intent, a failed payment, an API error, a network error
  await cfg.on_failure({ type: "intent_not_fulfillable", message: "x", errors: null });
  assert.equal(asked, 3);
  await cfg.on_failure({ id: "pay_1", status: "failed" });
  assert.equal(asked, 4);
  await cfg.on_failure({ type: "api_error", message: "Error code: 500", errors: null });
  assert.equal(asked, 5);
  await cfg.on_failure(new TypeError("Failed to fetch"));
  assert.equal(asked, 6);
});

test("needsNewCheckout: any on_failure report, string or object, needs a new checkout", () => {
  for (const r of ["failed", "", "Payment failed", { type: "intent_not_fulfillable" }, { status: "failed" }, {}, { type: "api_error" }, new Error("x"), null, undefined]) {
    assert.equal(needsNewCheckout(r), true, String(JSON.stringify(r)));
  }
});

// ── the checkout answer ─────────────────────────────────────────────────────

test("parseCheckoutResponse keeps a well-formed answer and refuses anything else", () => {
  assert.deepEqual(parseCheckoutResponse(JSON.parse(JSON.stringify(RESPONSE))), RESPONSE);
  // expiresAt may be null or absent
  assert.deepEqual(parseCheckoutResponse({ ...RESPONSE, expiresAt: null }), { ...RESPONSE, expiresAt: null });
  const { expiresAt: _drop, ...noExpiry } = RESPONSE;
  void _drop;
  assert.deepEqual(parseCheckoutResponse(noExpiry), { ...RESPONSE, expiresAt: null });
  const broken: unknown[] = [
    null,
    [],
    "x",
    { ...RESPONSE, orderId: "" },
    { ...RESPONSE, clientSecret: undefined },
    { ...RESPONSE, publishableKey: "sk_test_abc" },
    { ...RESPONSE, amountHalalas: 99, quote: { ...RESPONSE.quote, total: 99 } },
    { ...RESPONSE, amountHalalas: 458.85 },
    { ...RESPONSE, saveCard: "yes" },
    { ...RESPONSE, quote: { ...RESPONSE.quote, vatMode: "buyer" } },
    // ٢٥٨: this server never quotes inclusive
    { ...RESPONSE, quote: { ...RESPONSE.quote, vatMode: "inclusive" } },
    { ...RESPONSE, quote: { ...RESPONSE.quote, total: 1 } },
    { ...RESPONSE, quote: null },
    { ...RESPONSE, callbackUrl: undefined },
    { ...RESPONSE, callbackUrl: "javascript:alert(1)//payments/result?order=" + ORDER },
    { ...RESPONSE, callbackUrl: "https://nezamy.example/payments/result?order=someone-else" },
    { ...RESPONSE, expiresAt: 3600 },
  ];
  for (const b of broken) assert.equal(parseCheckoutResponse(b), null, JSON.stringify(b));
});

// ── the held intent ─────────────────────────────────────────────────────────

test("review H1: an order that holds a seat renews it before the hold can end, whatever the intent's own expiry", () => {
  const at = 1_000_000;
  const far = new Date(at + 60 * 60 * 1000).toISOString();
  for (const expiresAt of [null, far]) {
    const held = { expiresAt, seatHoldMs: FOUNDER_SEAT_HOLD_MS };
    assert.equal(intentNeedsRefresh(held, at, at + FOUNDER_SEAT_HOLD_MS - SEAT_HOLD_MARGIN_MS - 1), false, String(expiresAt));
    assert.equal(intentNeedsRefresh(held, at, at + FOUNDER_SEAT_HOLD_MS - SEAT_HOLD_MARGIN_MS), true, String(expiresAt));
    assert.equal(intentNeedsRefresh({ expiresAt }, at, at + FOUNDER_SEAT_HOLD_MS), false, "no seat: the intent's own rule");
  }
  // a 3-D Secure step started just before the renewal point still has this long before the hold ends
  assert.ok(SEAT_HOLD_MARGIN_MS >= 8 * 60 * 1000);
  // and the payer has this long to type the card before a renewal is needed
  assert.ok(FOUNDER_SEAT_HOLD_MS - SEAT_HOLD_MARGIN_MS >= 5 * 60 * 1000);
  // the hold is the database's (founder_plan_reserve and the lawyer's founder_reserve_seat)
  assert.equal(FOUNDER_SEAT_HOLD_MS, 15 * 60 * 1000);
  const sql = readFileSync(new URL("../../../supabase/migrations/20270119_10_client_business_founder_plans.sql", import.meta.url), "utf8");
  assert.match(sql, /v_until timestamptz := pg_catalog\.now\(\) \+ interval '15 minutes';/);
  // the response carries it through the form's parser, and nothing else passes for it
  assert.equal(parseCheckoutResponse({ ...RESPONSE, seatHoldMs: FOUNDER_SEAT_HOLD_MS })?.seatHoldMs, FOUNDER_SEAT_HOLD_MS);
  assert.equal(parseCheckoutResponse(RESPONSE)?.seatHoldMs, undefined);
  for (const bad of [0, -1, 1.5, "900000", 2 * 60 * 60 * 1000]) assert.equal(parseCheckoutResponse({ ...RESPONSE, seatHoldMs: bad }), null, String(bad));
  // on_initiating (the form's hook before any charge) asks it on every press of pay
  const form = readFileSync(new URL("../../components/payments/MoyasarCheckout.tsx", import.meta.url), "utf8");
  assert.match(form, /if \(!intentNeedsRefresh\(held\.resp, held\.at, Date\.now\(\)\)\) return held\.resp;/);
});

test("intentNeedsRefresh follows expires_at, with a margin; without one, the age", () => {
  const expires = Date.parse(RESPONSE.expiresAt as string);
  assert.equal(intentNeedsRefresh(RESPONSE, 0, expires - INTENT_EXPIRY_MARGIN_MS - 1), false);
  assert.equal(intentNeedsRefresh(RESPONSE, 0, expires - INTENT_EXPIRY_MARGIN_MS), true);
  assert.equal(intentNeedsRefresh(RESPONSE, 0, expires + 1), true);
  const at = 1_000_000;
  for (const expiresAt of [null, "not a date"]) {
    assert.equal(intentNeedsRefresh({ expiresAt }, at, at + INTENT_REFRESH_MS - 1), false);
    assert.equal(intentNeedsRefresh({ expiresAt }, at, at + INTENT_REFRESH_MS), true);
  }
  assert.ok(INTENT_REFRESH_MS > 0 && INTENT_REFRESH_MS <= 55 * 60 * 1000);
  assert.ok(INTENT_EXPIRY_MARGIN_MS >= 5 * 60 * 1000);
});

test("refreshDecision: the same charge proceeds; a changed total stops for the payer to confirm", () => {
  const fresh = { ...RESPONSE, orderId: "x", intentId: "pi_2" };
  assert.equal(refreshDecision(RESPONSE, fresh), "proceed");
  assert.equal(refreshDecision(RESPONSE, { ...fresh, amountHalalas: 46000, quote: { ...RESPONSE.quote, total: 46000 } }), "confirm");
  assert.equal(refreshDecision(RESPONSE, { ...fresh, quote: { ...RESPONSE.quote, net: 39901, vat: 5984 } }), "confirm");
  assert.equal(refreshDecision(RESPONSE, { ...fresh, quote: { ...RESPONSE.quote, vatMode: "inclusive" } }), "confirm");
});

// ── the coupon (P7) ─────────────────────────────────────────────────────────

test("parseCheckoutResponse: a couponed quote keeps listNet / discount / couponCode only when listNet − discount = net", () => {
  const net = RESPONSE.quote.net;
  const couponed = { ...RESPONSE, quote: { ...RESPONSE.quote, listNet: net + 5000, discount: 5000, couponCode: "NZAMY50" } };
  assert.deepEqual(parseCheckoutResponse(JSON.parse(JSON.stringify(couponed))), couponed);
  // inconsistent figures or a partial set are not this server's answer
  assert.equal(parseCheckoutResponse({ ...couponed, quote: { ...couponed.quote, listNet: net + 4000 } }), null);
  assert.equal(parseCheckoutResponse({ ...couponed, quote: { ...couponed.quote, couponCode: undefined } }), null);
  assert.equal(parseCheckoutResponse({ ...couponed, quote: { ...couponed.quote, discount: 0, listNet: net } }), null);
});

test("l12: parseCheckoutResponse keeps the founder discount, the upgrade credit, the launch price and the top-up points — a founder quote is no longer refused", () => {
  const founder = { ...RESPONSE, amountHalalas: 48875, quote: { net: 42500, vat: 6375, total: 48875, vatMode: "exclusive", listNet: 50000, founderDiscount: 7500, topupPoints: 500, bonusPoints: 0 } };
  assert.deepEqual(parseCheckoutResponse(JSON.parse(JSON.stringify(founder))), founder);
  const bonus = { ...RESPONSE, quote: { ...RESPONSE.quote, topupPoints: 540, bonusPoints: 40 } };
  assert.deepEqual(parseCheckoutResponse(bonus), bonus);
  const upgrade = { ...RESPONSE, quote: { ...RESPONSE.quote, listNet: 49900, prorationCredit: 10000 } };
  assert.deepEqual(parseCheckoutResponse(upgrade), upgrade);
  const launch = { ...RESPONSE, quote: { ...RESPONSE.quote, launchListNet: 49900 } };
  assert.deepEqual(parseCheckoutResponse(launch), launch);
  // a listNet with nothing to explain it, or a figure that is not a whole number, is not this server's answer
  assert.equal(parseCheckoutResponse({ ...RESPONSE, quote: { ...RESPONSE.quote, listNet: 49900 } }), null);
  assert.equal(parseCheckoutResponse({ ...RESPONSE, quote: { ...RESPONSE.quote, topupPoints: "540" } }), null);
  assert.equal(parseCheckoutResponse({ ...RESPONSE, quote: { ...RESPONSE.quote, bonusPoints: -1 } }), null);
});

test("parseCouponPreview: the validate answer, checked (discount > 0, listNet − discount = net, net + VAT = total)", () => {
  const ok = { code: "NZAMY50", quote: { listNet: 149000, discount: 5000, net: 144000, vat: 21600, total: 165600 } };
  assert.deepEqual(parseCouponPreview(ok), { code: "NZAMY50", listNet: 149000, discount: 5000, net: 144000, vat: 21600, total: 165600 });
  assert.equal(parseCouponPreview({ ...ok, quote: { ...ok.quote, total: 165601 } }), null);
  assert.equal(parseCouponPreview({ ...ok, quote: { ...ok.quote, net: 144001 } }), null);
  assert.equal(parseCouponPreview({ error: "x" }), null);
  assert.equal(parseCouponPreview(null), null);
});

test("couponFieldShown: only once the coupon columns exist, and never for a point top-up", () => {
  assert.equal(couponFieldShown({ kind: "plan" }, true), true);
  assert.equal(couponFieldShown({ kind: "library" }, true), true);
  assert.equal(couponFieldShown({ kind: "topup" }, true), false);
  assert.equal(couponFieldShown({ kind: "plan" }, false), false);
  // P3: the founder price is already discounted and nothing stacks on it
  assert.equal(couponFieldShown({ kind: "membership" }, true), false);
});

test("checkoutRequestBody: {itemId, billing}, the coupon when applied, the founder consent when ticked (owner ١٦)", () => {
  assert.deepEqual(checkoutRequestBody("lawyer-pro", "yearly", null, null), { itemId: "lawyer-pro", billing: "yearly" });
  assert.deepEqual(checkoutRequestBody("ind-ai", "yearly", "PLAN50", null), { itemId: "ind-ai", billing: "yearly", couponCode: "PLAN50" });
  assert.deepEqual(checkoutRequestBody("lawyer-founder-2026", "once", null, "2026-11-17"), {
    itemId: "lawyer-founder-2026",
    billing: "once",
    acceptFounderTerms: true,
    founderTermsVersion: "2026-11-17",
  });
});

test("S6b: checkoutRequestBody carries this attempt's Turnstile token when there is one, never an empty one", () => {
  assert.deepEqual(checkoutRequestBody("lawyer-founder-2026", "once", null, "2026-11-17", "tok-1"), {
    itemId: "lawyer-founder-2026",
    billing: "once",
    acceptFounderTerms: true,
    founderTermsVersion: "2026-11-17",
    turnstileToken: "tok-1",
  });
  assert.deepEqual(checkoutRequestBody("lawyer-pro", "yearly", null, null, null), { itemId: "lawyer-pro", billing: "yearly" });
  assert.deepEqual(checkoutRequestBody("lawyer-pro", "yearly", null, null, ""), { itemId: "lawyer-pro", billing: "yearly" });
});

// ── l8 (owner 18 Nov, item 1.1 / ج5): «البيع متوقف مؤقتاً» while payment is off ──

test("l8: saleGatewayPaused — off, the stub and a refused test mode are paused once loaded; loading is not; Moyasar on is not", async () => {
  const { saleGatewayPaused, SALE_PAUSED_LINE_AR, SALE_PAUSED_REQUEST_NOTE_AR } = await import("./checkoutView.ts");
  assert.equal(saleGatewayPaused({ disabled: true, provider: null }), true);
  assert.equal(saleGatewayPaused({ disabled: false, provider: "stub" }), true);
  assert.equal(saleGatewayPaused({ disabled: true, provider: null, loading: true }), false);
  assert.equal(saleGatewayPaused({ disabled: false, provider: "moyasar" }), false);
  assert.equal(SALE_PAUSED_LINE_AR, "البيع متوقف مؤقتاً — لم يُفعَّل الدفع الإلكتروني بعد، ويُفتح الشراء فور تفعيله");
  assert.ok(SALE_PAUSED_REQUEST_NOTE_AR.startsWith(SALE_PAUSED_LINE_AR));
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const root = join(import.meta.dirname, "..", "..", "..");
  const cards = readFileSync(join(root, "src/components/pricing/PricingCards.tsx"), "utf8");
  assert.match(cards, /saleGatewayPaused\(payments\)/);
  assert.match(cards, /SALE_PAUSED_REQUEST_NOTE_AR : SALE_PAUSED_LINE_AR/);
  const hero = readFileSync(join(root, "src/app/founder/_components/HeroMeter.tsx"), "utf8");
  // Owner 06 أ1 (l12): the countdown keeps ticking while payment is paused; the
  // paused line is at the buy button (founderCard.ts), not in place of the timer.
  assert.doesNotMatch(hero, /saleGatewayPaused|SALE_PAUSED_LINE_AR/);
  assert.match(hero, /const parts = view\.remainingMs === null \? null : splitRemaining\(view\.remainingMs\);/);
  const card = readFileSync(join(root, "src/lib/pricing/founderCard.ts"), "utf8");
  assert.match(card, /if \(!href\) return \{ kind: "unavailable", label: FOUNDER_GATEWAY_PAUSED_TEXT/);
});

test("l11 O7: a top-up bought by a library subscriber says its expiry may lock the library (founder terms ١٢)", () => {
  const topup = Object.values(PAYABLE_ITEMS).find((i) => i.kind === "topup" && typeof i.pointsValidityMonths === "number");
  assert.ok(topup);
  const plain = checkoutItemNotes(topup);
  assert.equal(plain.some((n) => n.includes("المكتبة")), false, "no line without a gated library plan");
  const gated = checkoutItemNotes(topup, { libraryMinPoints: 50 });
  assert.equal(gated.length, plain.length + 1);
  assert.equal(gated.at(-1), "بما أن فتح المكتبة مشروط ببقاء رصيدك ٥٠ نقطة فأكثر، فانتهاء صلاحية هذه الشحنة قد يُقفل التصفح حتى تشحن من جديد.");
  assert.deepEqual(checkoutItemNotes(topup, { libraryMinPoints: 0 }), plain, "0 = the gate is off");
  const lib = Object.values(PAYABLE_ITEMS).find((i) => i.kind === "library");
  if (lib) assert.equal(checkoutItemNotes(lib, { libraryMinPoints: 50 }).some((n) => n.includes("الشحنة")), false, "top-ups only");
  assert.match(TOPUP_LIBRARY_EXPIRY_GENERIC_AR, /قد يُقفل التصفح حتى تشحن من جديد/);
});
