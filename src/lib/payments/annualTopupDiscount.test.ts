/**
 * annualTopupDiscount.test.ts — release 29 track B, B3 (owner v9, 16 Dec 2026,
 * decision 12 / OWN16-20 / OWN16-25): a top-up bought by a yearly subscriber of
 * the individual's smart plan costs 5 % less (pack 100) or 15 % less (pack 250)
 * before VAT, decided on the server, with the pack's bonus points kept; never
 * added to the founder discount or a coupon; the percents are an admin setting.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/payments/annualTopupDiscount.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { fakeDb, has, RANKS, type FakeHandler, type FakeQuery } from "./fakeDb.test-helper.ts";
import { AUDIENCE_REFUSED_AR, startCheckoutWith, type CheckoutDeps, type CheckoutInput } from "./checkoutCore.ts";
import { createCouponAttemptBudget } from "./couponAttempts.ts";
import { parseCheckoutResponse } from "./checkoutView.ts";
import { orderDiscountFromMetadata, orderDiscountLabelAr } from "./orderDiscount.ts";
import {
  ANNUAL_TOPUP_DISCOUNT_FAILED_AR,
  ANNUAL_TOPUP_DISCOUNT_KEY,
  ANNUAL_TOPUP_DISCOUNT_LABEL_AR,
  annualTopupDiscountIssue,
  annualTopupDiscountLabelAr,
  annualTopupPct,
  decideTopupTerms,
  DEFAULT_ANNUAL_TOPUP_DISCOUNT,
  parseAnnualTopupDiscount,
  readAnnualTopupDiscount,
} from "./annualTopupDiscount.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const NOW = new Date("2026-12-20T08:00:00.000Z");
const USER = "00000000-0000-0000-0000-00000000u001";
const ORDER = "00000000-0000-0000-0000-0000000b0001";
/** The owner's bonus table (SQL 20270117_10). */
const BONUS = { "topup-100": 0, "topup-250": 20, "topup-500": 40, "topup-1000": 50, "topup-2500": 50, "topup-5000": 50, "topup-10000": 50 };
const YEARLY = { plan_id: "ind-ai", status: "active", billing_cycle: "yearly", current_period_end: "2027-12-19T00:00:00.000Z" };

const settingKey = (q: FakeQuery) => q.filters.find(([op, col]) => op === "eq" && col === "key")?.[2];

/** A database whose `subscriptions` answer applies the query's own filters, so a missing filter shows. */
function db(userType: string, opts: { subs?: Array<Record<string, unknown>> | "error"; settings?: Record<string, unknown>; founder?: boolean; settingsError?: boolean } = {}, over?: FakeHandler) {
  return fakeDb((q) => {
    const r = over?.(q);
    if (r) return r;
    if (q.table === "platform_settings") {
      if (opts.settingsError) return { error: { code: "XX000" } };
      const values: Record<string, unknown> = { topup_bonus_pct: BONUS, ...opts.settings };
      const key = settingKey(q) as string;
      return { data: Object.hasOwn(values, key) ? { value: values[key] } : null };
    }
    if (q.table === "profiles") return { data: { user_type: userType } };
    if (q.table === "subscriptions") {
      if (opts.subs === "error") return { error: { code: "XX000" } };
      assert.ok(has(q, "eq", "user_id", USER), "only this buyer's rows");
      return {
        data: (opts.subs ?? []).filter((row) =>
          q.filters.every(([op, col, v]) => col === "user_id" || (op === "eq" ? row[col] === v : op === "in" ? (v as unknown[]).includes(row[col]) : true)),
        ),
      };
    }
    if (q.table === "founder_seats") return { data: opts.founder ? [{ id: "seat", activated_at: "2026-12-01T00:00:00.000Z" }] : [] };
    if (q.table === "payment_orders" && q.op === "insert") return { data: { id: ORDER } };
    if (q.table === "payment_orders" && q.op === "update") return { data: [{ id: ORDER }] };
    if (q.table === "payment_orders") return { data: [] };
    return { data: null };
  });
}

function moyasar() {
  const intents: number[] = [];
  const client = {
    listPaymentsByOrder: async () => ({ ok: true as const, data: [] }),
    createIntent: async (i: { amountHalalas: number }) => {
      intents.push(i.amountHalalas);
      return { ok: true as const, data: { id: "pi_new", clientSecret: "cs", expiresAt: null } };
    },
    cancelIntent: async (id: string) => ({ ok: true as const, data: { id, status: "canceled" } }),
  } as unknown as CheckoutDeps["client"];
  return { client, intents };
}
const input = (itemId: string, over: Partial<CheckoutInput> = {}): CheckoutInput => ({
  vatPercent: 15, user: { id: USER, email: "buyer@example.test" }, itemId, billing: "once",
  origin: "https://nezamy.sa", publishableKey: "pk_test_x", ...over,
});
const buy = (d: ReturnType<typeof fakeDb>, itemId: string, m = moyasar(), over: Partial<CheckoutInput> = {}) =>
  startCheckoutWith({ admin: d.client, client: m.client, now: () => NOW, ranks: RANKS, attempts: createCouponAttemptBudget() }, input(itemId, over));
const orderOf = (log: FakeQuery[]) => log.find((q) => q.table === "payment_orders" && q.op === "insert")?.payload as
  | { net_halalas: number; vat_halalas: number; total_halalas: number; metadata: Record<string, unknown> }
  | undefined;

// ── the setting ──────────────────────────────────────────────────────────────

test("the owner's percents are the default: ind-ai, 5 % on pack 100 and 15 % on pack 250 — nothing for any other plan", () => {
  assert.deepEqual(DEFAULT_ANNUAL_TOPUP_DISCOUNT, { "ind-ai": { "topup-100": 5, "topup-250": 15 } });
  for (const bad of [undefined, null, "x", [], { "ind-ai": 5 }]) assert.deepEqual(parseAnnualTopupDiscount(bad), DEFAULT_ANNUAL_TOPUP_DISCOUNT, JSON.stringify(bad));
  // an admin's empty map is his decision: no discount for anyone
  assert.deepEqual(parseAnnualTopupDiscount({}), {});
  assert.equal(annualTopupPct(DEFAULT_ANNUAL_TOPUP_DISCOUNT, "ind-ai", "topup-250"), 15);
  assert.equal(annualTopupPct(DEFAULT_ANNUAL_TOPUP_DISCOUNT, "ind-ai", "topup-500"), 0);
  assert.equal(annualTopupPct(DEFAULT_ANNUAL_TOPUP_DISCOUNT, "lawyer-pro", "topup-500"), 0);
  assert.equal(annualTopupPct(DEFAULT_ANNUAL_TOPUP_DISCOUNT, "toString", "topup-100"), 0, "never an inherited key");
  const sql = read("../../../supabase/migrations/20270117_10_smart_plan_yearly_quota.sql");
  assert.match(sql, new RegExp(ANNUAL_TOPUP_DISCOUNT_KEY));
  assert.match(sql, /\{"ind-ai": \{"topup-100": 5, "topup-250": 15\}\}/);
});

test("the admin validator: book plans → book packs → whole percents 0–50; a typo is refused, a lawyer plan may be added later", () => {
  assert.equal(annualTopupDiscountIssue(DEFAULT_ANNUAL_TOPUP_DISCOUNT), null);
  assert.equal(annualTopupDiscountIssue({}), null);
  assert.equal(annualTopupDiscountIssue({ "ind-ai": { "topup-100": 0 }, "lawyer-pro": { "topup-500": 5, "topup-10000": 50 } }), null);
  for (const bad of [
    null, [], "x", { "ind-ai": 5 }, { "ind-ai": [5] }, { "ind-aj": { "topup-100": 5 } }, { "topup-100": { "topup-100": 5 } },
    { "ind-ai": { "topup-300": 5 } }, { "ind-ai": { "lib-q1": 5 } }, { "ind-ai": { "topup-100": 51 } },
    { "ind-ai": { "topup-100": -1 } }, { "ind-ai": { "topup-100": 2.5 } }, { "ind-ai": { "topup-100": "5" } },
  ]) assert.notEqual(annualTopupDiscountIssue(bad), null, JSON.stringify(bad));
  const route = read("../../app/api/v1/admin/settings/route.ts");
  assert.match(route, /^ {2}"annual_topup_discount_pct",$/m);
  assert.match(route, /annual_topup_discount_pct: annualTopupDiscountIssue,/);
});

// ── who gets it ──────────────────────────────────────────────────────────────

test("who: an active, unexpired, YEARLY subscription of a plan the setting names; a failed read is «failed», never «no»", async () => {
  const pct = async (subs: Array<Record<string, unknown>> | "error", pack = "topup-250") =>
    readAnnualTopupDiscount(db("individual", { subs }).client, USER, pack, NOW);
  assert.deepEqual(await pct([YEARLY]), { planId: "ind-ai", pct: 15 });
  assert.deepEqual(await pct([YEARLY], "topup-100"), { planId: "ind-ai", pct: 5 });
  assert.deepEqual(await pct([{ ...YEARLY, current_period_end: null }]), { planId: "ind-ai", pct: 15 }, "open-ended");
  // a renewal paid early: its row starts later, and he is inside a paid period now
  assert.deepEqual(await pct([{ ...YEARLY, current_period_start: "2027-03-01T00:00:00.000Z", current_period_end: "2028-03-01T00:00:00.000Z" }]), { planId: "ind-ai", pct: 15 });
  assert.equal(await pct([]), null);
  assert.equal(await pct([{ ...YEARLY, current_period_end: "2026-12-19T00:00:00.000Z" }]), null, "ended");
  assert.equal(await pct([{ ...YEARLY, current_period_end: "garbage" }]), null);
  assert.equal(await pct([{ ...YEARLY, status: "cancelled" }]), null);
  assert.equal(await pct([{ ...YEARLY, billing_cycle: "quarterly" }]), null, "not a yearly subscriber");
  assert.equal(await pct([{ ...YEARLY, billing_cycle: "custom" }]), null, "an admin gift is not a yearly subscription");
  assert.equal(await pct([{ ...YEARLY, plan_id: "lawyer-pro" }]), null);
  assert.equal(await pct("error"), "failed");
  // a pack no plan discounts asks nothing
  const none = db("lawyer", { subs: "error" });
  assert.equal(await readAnnualTopupDiscount(none.client, USER, "topup-500", NOW), null);
  assert.ok(!none.log.some((q) => q.table === "subscriptions"));
  // the setting unreadable → the owner's defaults (as the founder rate), never the full price to a subscriber
  assert.deepEqual(await readAnnualTopupDiscount(db("individual", { subs: [YEARLY], settingsError: true }).client, USER, "topup-250", NOW), { planId: "ind-ai", pct: 15 });
});

// ── the terms of one top-up ──────────────────────────────────────────────────

test("decideTopupTerms: discount and bonus together; founder or subscriber discount, never both — the lower price", () => {
  const base = { netHalalas: 25000, points: 250, bonusPct: 20, founderHalalas: 0, founderMode: "higher_only" as const, annual: null };
  const annual = { planId: "ind-ai", pct: 15 };
  assert.deepEqual(decideTopupTerms(base), { founderHalalas: 0, annual: null, grant: { base_points: 250, bonus_pct: 20, bonus_points: 50, points: 300 } });
  assert.deepEqual(decideTopupTerms({ ...base, annual }), {
    founderHalalas: 0,
    annual: { planId: "ind-ai", pct: 15, discountHalalas: 3750 },
    grant: { base_points: 250, bonus_pct: 20, bonus_points: 50, points: 300 },
  });
  const noBonus = { ...base, bonusPct: 0 };
  // the founder's 15 % beats a 5 % subscriber discount and stands alone
  const lower = decideTopupTerms({ ...noBonus, founderHalalas: 3750, annual: { planId: "lawyer-pro", pct: 5 } });
  assert.equal(lower.founderHalalas, 3750);
  assert.equal(lower.annual, null);
  // a larger subscriber discount replaces the founder's
  const higher = decideTopupTerms({ ...noBonus, founderHalalas: 3750, annual: { planId: "lawyer-pro", pct: 20 } });
  assert.equal(higher.founderHalalas, 0);
  assert.equal(higher.annual?.discountHalalas, 5000);
  // «higher_only»: the bonus replaces the founder discount (٥٠ SAR of points > 37.50); the subscriber's 5 % then applies with it
  const both = decideTopupTerms({ ...base, founderHalalas: 3750, annual: { planId: "lawyer-pro", pct: 5 } });
  assert.equal(both.founderHalalas, 0);
  assert.equal(both.grant.points, 300);
  assert.equal(both.annual?.discountHalalas, 1250);
});

// ── checkout ─────────────────────────────────────────────────────────────────

test("checkout: pack 250 for a yearly subscriber — 212.50 + 31.88 VAT = 244.38, 300 points, frozen in the order", async () => {
  const d = db("individual", { subs: [YEARLY] });
  const m = moyasar();
  const r = await buy(d, "topup-250", m);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  if (r.status !== 200) return;
  assert.deepEqual(r.body.quote, { net: 21250, vat: 3188, total: 24438, vatMode: "exclusive", listNet: 25000, annualDiscount: 3750, topupPoints: 300, bonusPoints: 50 });
  assert.deepEqual(m.intents, [24438]);
  const order = orderOf(d.log)!;
  assert.deepEqual([order.net_halalas, order.vat_halalas, order.total_halalas], [21250, 3188, 24438]);
  assert.deepEqual(order.metadata.annual_discount, { plan_id: "ind-ai", pct: 15, discount_halalas: 3750, list_net_halalas: 25000 });
  assert.deepEqual(order.metadata.topup, { base_points: 250, bonus_pct: 20, bonus_points: 50, points: 300 });
  assert.equal("founder_discount" in order.metadata, false);
});

test("checkout: pack 100 — 95.00 + 14.25 = 109.25, 100 points; with no VAT number yet, 95.00", async () => {
  const r = await buy(db("individual", { subs: [YEARLY] }), "topup-100");
  assert.equal(r.status, 200);
  if (r.status === 200) assert.deepEqual(r.body.quote, { net: 9500, vat: 1425, total: 10925, vatMode: "exclusive", listNet: 10000, annualDiscount: 500, topupPoints: 100, bonusPoints: 0 });
  const noVat = await buy(db("individual", { subs: [YEARLY] }), "topup-100", moyasar(), { vatPercent: 0 });
  if (noVat.status === 200) assert.deepEqual([noVat.body.quote.net, noVat.body.quote.vat, noVat.body.quote.total], [9500, 0, 9500]);
  assert.equal(noVat.status, 200);
});

test("checkout: not a yearly subscriber — the listed price and the bonus; the setting switched off — the same", async () => {
  for (const opts of [{ subs: [] }, { subs: [{ ...YEARLY, billing_cycle: "custom" }] }, { subs: [YEARLY], settings: { [ANNUAL_TOPUP_DISCOUNT_KEY]: {} } }]) {
    const d = db("individual", opts);
    const r = await buy(d, "topup-250");
    assert.equal(r.status, 200);
    if (r.status === 200) assert.deepEqual(r.body.quote, { net: 25000, vat: 3750, total: 28750, vatMode: "exclusive", topupPoints: 300, bonusPoints: 50 });
    assert.equal("annual_discount" in orderOf(d.log)!.metadata, false);
  }
});

test("checkout: the subscription cannot be read → 503 before any order, never the full price to a subscriber", async () => {
  const d = db("individual", { subs: "error" });
  const m = moyasar();
  assert.deepEqual(await buy(d, "topup-250", m), { status: 503, body: { error: ANNUAL_TOPUP_DISCOUNT_FAILED_AR } });
  assert.equal(orderOf(d.log), undefined);
  assert.deepEqual(m.intents, []);
});

test("checkout: no coupon on a top-up, subscriber or not — refused, nothing written", async () => {
  const d = db("individual", { subs: [YEARLY] }, (q) =>
    q.table === "coupons" ? { data: { id: "c1", code: "SAVE10", type: "percentage", value: 10, is_active: true, valid_from: null, valid_until: null, max_uses: null, used_count: 0, metadata: {} } } : undefined);
  const r = await buy(d, "topup-250", moyasar(), { couponCode: "SAVE10" });
  assert.equal(r.status, 400);
  assert.equal(orderOf(d.log), undefined);
});

test("checkout: the packs' buyers — 100 / 250 for individuals only, 500–10,000 for professionals only (OWN16-25)", async () => {
  for (const pack of ["topup-500", "topup-1000", "topup-2500", "topup-5000", "topup-10000"]) {
    const d = db("individual", { subs: [YEARLY] });
    assert.deepEqual(await buy(d, pack), { status: 403, body: { error: AUDIENCE_REFUSED_AR } }, pack);
    assert.equal(orderOf(d.log), undefined, pack);
    assert.equal((await buy(db("lawyer"), pack)).status, 200, pack);
  }
  for (const t of ["lawyer", "firm", "corporate", "micro"]) for (const pack of ["topup-100", "topup-250"]) {
    const d = db(t);
    const r = await buy(d, pack);
    assert.ok(r.status === 403 || r.status === 400, `${t} ${pack}: ${r.status}`);
    assert.equal(orderOf(d.log), undefined, `${t} ${pack}`);
  }
});

test("checkout: the owner's bonus table is what the order freezes — 700, 1,500, 3,750, 7,500, 15,000 points at the listed price", async () => {
  for (const [pack, points, net] of [["topup-500", 700, 50000], ["topup-1000", 1500, 100000], ["topup-2500", 3750, 250000], ["topup-5000", 7500, 500000], ["topup-10000", 15000, 1000000]] as const) {
    const r = await buy(db("lawyer"), pack);
    assert.equal(r.status, 200, pack);
    if (r.status === 200) assert.deepEqual([r.body.quote.topupPoints, r.body.quote.net, r.body.quote.annualDiscount], [points, net, undefined], pack);
  }
});

// ── the browser and the receipt ──────────────────────────────────────────────

test("the browser accepts the discounted quote only when it adds up", async () => {
  const r = await buy(db("individual", { subs: [YEARLY] }), "topup-250");
  assert.equal(r.status, 200);
  const body = JSON.parse(JSON.stringify(r.body));
  assert.deepEqual(parseCheckoutResponse(body), body);
  assert.equal(parseCheckoutResponse({ ...body, quote: { ...body.quote, annualDiscount: 3000 } }), null, "25000 − 3000 ≠ 21250");
  assert.equal(parseCheckoutResponse({ ...body, quote: { ...body.quote, listNet: undefined } }), null);
  assert.equal(parseCheckoutResponse({ ...body, quote: { ...body.quote, annualDiscount: "3750" } }), null);
});

test("the receipt names the discount from the order, and both receipt reads select it", () => {
  const meta = { annual_discount: { plan_id: "ind-ai", pct: 15, discount_halalas: 3750, list_net_halalas: 25000 } };
  const d = orderDiscountFromMetadata(meta, 21250)!;
  assert.deepEqual(d, { kind: "annual", code: null, listNetHalalas: 25000, discountHalalas: 3750 });
  assert.equal(orderDiscountLabelAr(d), ANNUAL_TOPUP_DISCOUNT_LABEL_AR);
  assert.equal(orderDiscountFromMetadata(meta, 25000), null, "does not add up → not printed");
  assert.equal((read("./billingCore.ts").match(/annual_discount:metadata->annual_discount/g) ?? []).length, 2);
  assert.equal(annualTopupDiscountLabelAr(15), "خصم مشتركي الباقة السنوية (١٥٪)");
});
