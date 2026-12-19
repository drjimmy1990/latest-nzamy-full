/**
 * annualTopupDiscount.test.ts — release 29 track B, B3 (owner v9, 16 Dec 2026,
 * decision 12 / OWN16-20 / OWN16-25): a top-up bought by a yearly subscriber of
 * the individual's smart plan costs 5 % less (pack 100) or 15 % less (pack 250)
 * before VAT, decided on the server, with the pack's bonus points kept; never
 * added to the founder discount or a coupon; the percents are an admin setting.
 *
 * Release 32 track B (owner v10, 19 Dec 2026, R29 Q2/Q3, R30 Q1): the same for
 * the yearly lawyer, firm and library holders and the advocate founder on the
 * professional packs — and for nobody else: the firm's member on his own
 * account, a shorter pass, a gift, a seat that is not active.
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
  TOPUP_TERMS_FAILED_AR,
  ANNUAL_TOPUP_DISCOUNT_KEY,
  ANNUAL_TOPUP_DISCOUNT_LABEL_AR,
  annualTopupDiscountIssue,
  annualTopupDiscountLabelAr,
  annualTopupPct,
  decideTopupTerms,
  DEFAULT_ANNUAL_TOPUP_DISCOUNT,
  OWNER_V10_TOPUP_DISCOUNT,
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
function db(userType: string, opts: { subs?: Array<Record<string, unknown>> | "error"; settings?: Record<string, unknown>; founder?: boolean; settingsError?: boolean; grants?: Array<Record<string, unknown>> | string; seats?: Array<Record<string, unknown>> | string } = {}, over?: FakeHandler) {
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
    for (const [table, rows] of [["library_access_grants", opts.grants], ["founder_seats", opts.seats]] as const) {
      if (q.table !== table || rows === undefined) continue;
      if (typeof rows === "string") return { error: { code: rows } };
      assert.ok(has(q, "eq", "user_id", USER), "only this buyer's rows");
      return {
        data: rows.filter((row) =>
          q.filters.every(([op, col, v]) => (op === "eq" ? (row[col] ?? (col === "user_id" ? USER : undefined)) === v : op === "in" ? (v as unknown[]).includes(row[col]) : op === "is" ? (row[col] ?? null) === v : true)),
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
  // a row that starts later and follows no period of his: no yearly plan runs today (fix round, M4)
  assert.equal(await pct([{ ...YEARLY, current_period_start: "2027-03-01T00:00:00.000Z", current_period_end: "2028-03-01T00:00:00.000Z" }]), null);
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
  // the percents unreadable → «failed» too (fix round, M3): the defaults know the smart plan only
  assert.equal(await readAnnualTopupDiscount(db("individual", { subs: [YEARLY], settingsError: true }).client, USER, "topup-250", NOW), "failed");
});

// ── owner v10: the professional holders ─────────────────────────────────────

const PACKS = ["topup-500", "topup-1000", "topup-2500", "topup-5000", "topup-10000"];
const LIVE = { [ANNUAL_TOPUP_DISCOUNT_KEY]: { ...DEFAULT_ANNUAL_TOPUP_DISCOUNT, ...OWNER_V10_TOPUP_DISCOUNT } };
const sub = (plan_id: string, over: Record<string, unknown> = {}) => ({ ...YEARLY, plan_id, ...over });
const PASS = { plan_ref: "lib-annual", source: "purchase", starts_at: "2026-11-01T00:00:00.000Z", ends_at: "2027-11-01T00:00:00.000Z", revoked_at: null };
const SEAT = { id: "seat", campaign_id: "founder-2026", status: "active", activated_at: "2026-12-01T00:00:00.000Z", ends_at: "2027-12-01T00:00:00.000Z" };
const held = (opts: Parameters<typeof db>[1], pack = "topup-500") => readAnnualTopupDiscount(db("lawyer", { settings: LIVE, ...opts }).client, USER, pack, NOW);

test("owner v10: 5 / 10 / 15 / 15 / 10 / 10 percent on the professional packs, and the SQL writes the same numbers", () => {
  const pct = Object.fromEntries(Object.entries(OWNER_V10_TOPUP_DISCOUNT).map(([plan, packs]) => [plan, [...new Set(Object.values(packs))]]));
  assert.deepEqual(pct, { "lawyer-pro": [5], "firm-basic": [10], "lawyer-bundle": [15], "firm-enterprise": [15], "lib-annual": [10], "lawyer-founder-2026": [10] });
  for (const packs of Object.values(OWNER_V10_TOPUP_DISCOUNT)) assert.deepEqual(Object.keys(packs), PACKS, "never the individuals' packs");
  assert.equal(annualTopupDiscountIssue(LIVE[ANNUAL_TOPUP_DISCOUNT_KEY]), null);
  const sql = read("../../../supabase/migrations/20270121_20_yearly_topup_discount_pros.sql");
  const json = sql.match(/'(\{[^']*"lawyer-pro"[^']*\})'::jsonb/);
  assert.ok(json, "the migration holds the map as one literal");
  assert.deepEqual(JSON.parse(json[1]), OWNER_V10_TOPUP_DISCOUNT);
});

test("owner v10: each yearly holder gets his own percent; the largest of two, never their sum", async () => {
  for (const [plan, pct] of [["lawyer-pro", 5], ["firm-basic", 10], ["lawyer-bundle", 15], ["firm-enterprise", 15]] as const) {
    for (const pack of PACKS) assert.deepEqual(await held({ subs: [sub(plan)] }, pack), { planId: plan, pct }, `${plan} ${pack}`);
  }
  assert.deepEqual(await held({ grants: [PASS] }), { planId: "lib-annual", pct: 10 });
  assert.deepEqual(await held({ seats: [SEAT] }), { planId: "lawyer-founder-2026", pct: 10 });
  // the bundle carries a yearly library pass of its own: 15, not 25
  assert.deepEqual(await held({ subs: [sub("lawyer-bundle")], grants: [PASS] }), { planId: "lawyer-bundle", pct: 15 });
  assert.deepEqual(await held({ subs: [sub("lawyer-pro")], grants: [PASS] }), { planId: "lib-annual", pct: 10 });
  // a renewed pass: the running one counts, the one after it does not start yet
  assert.deepEqual(await held({ grants: [PASS, { ...PASS, starts_at: PASS.ends_at, ends_at: "2028-11-01T00:00:00.000Z" }] }), { planId: "lib-annual", pct: 10 });
});

test("owner v10: who must NOT get it", async () => {
  // a firm's member buying on his own account: the firm's row is the firm's, not his
  assert.equal(await held({ subs: [], grants: [], seats: [] }), null, "a member holds no row of his own");
  for (const billing_cycle of ["monthly", "quarterly", "semiannual", "custom"]) assert.equal(await held({ subs: [sub("lawyer-bundle", { billing_cycle })] }), null, billing_cycle);
  assert.equal(await held({ subs: [sub("lawyer-pro", { status: "cancelled" })] }), null);
  assert.equal(await held({ subs: [sub("lawyer-pro", { current_period_end: "2026-12-20T08:00:00.000Z" })] }), null, "ended this very second");
  for (const [what, over] of [
    ["a gift or a full-discount code", { source: "admin" }], ["an approved request", { source: "request" }], ["a trial", { source: "campaign_trial" }],
    ["a half-year pass", { plan_ref: "lib-q2" }], ["a monthly pass", { plan_ref: "lib-m1" }], ["the founder's library", { plan_ref: "lib-founder" }],
    ["refunded", { revoked_at: "2026-12-02T00:00:00.000Z" }], ["ended", { ends_at: "2026-12-20T08:00:00.000Z" }],
    ["not started", { starts_at: "2026-12-21T00:00:00.000Z" }], ["no readable end", { ends_at: null }], ["no readable start", { starts_at: null }],
  ] as const) assert.equal(await held({ grants: [{ ...PASS, ...over }] }), null, what);
  for (const [what, over] of [
    ["licence still being checked", { status: "pending_verification" }], ["only reserved", { status: "reserved" }], ["refunded", { status: "revoked" }],
    ["his year ended", { activated_at: "2025-12-01T00:00:00.000Z", ends_at: "2026-12-01T00:00:00.000Z" }], ["no readable end", { ends_at: null }],
    ["a client founder", { campaign_id: "client-founder-2026" }], ["a company founder", { campaign_id: "business-founder-2026" }],
  ] as const) assert.equal(await held({ seats: [{ ...SEAT, ...over }] }), null, what);
  // a year that ended stays ended when the 15 % window is set to a later fixed day
  const until = { ...LIVE, founder_topup_discount_expires: { until: "2029-01-01" } };
  assert.equal(await held({ settings: until, seats: [{ ...SEAT, activated_at: "2025-12-01T00:00:00.000Z", ends_at: "2026-12-01T00:00:00.000Z" }] }), null);
  // the individuals' packs are not in the professional plans' rows, nor the other way round
  for (const pack of ["topup-100", "topup-250"]) assert.equal(await held({ subs: [sub("lawyer-bundle")], grants: [PASS], seats: [SEAT] }, pack), null, pack);
  assert.equal(await held({ subs: [YEARLY] }), null, "the individual's smart plan on a professional pack");
});

/** A plan's periods as the grant writes them: each later one replaces the one before and starts at its end. */
function periods(list: Array<[plan: string, cycle: string, start: string, end: string]>) {
  return list.map(([plan_id, billing_cycle, current_period_start, current_period_end], i) => ({
    id: `p${i}`, plan_id, tier: plan_id.startsWith("firm-enterprise") ? "enterprise" : plan_id.startsWith("firm") ? "corp" : "pro", billing_cycle, current_period_start, current_period_end,
    status: i === list.length - 1 ? "active" : "cancelled", metadata: { order_id: `o${i}`, replaced_ids: i > 0 ? [`p${i - 1}`] : [] },
  }));
}

test("fix round, M4: the percent belongs to the period running NOW — kept through an early renewal, never before a yearly one starts", async () => {
  const ENT = { planId: "firm-enterprise", pct: 15 };
  const firm = (subs: Array<Record<string, unknown>>, now = NOW) =>
    readAnnualTopupDiscount(db("firm", { settings: LIVE, subs }).client, USER, "topup-10000", now);
  const A = "2026-10-01T00:00:00.000Z", B = "2027-10-01T00:00:00.000Z", C = "2028-01-01T00:00:00.000Z", D = "2028-10-01T00:00:00.000Z";
  // a yearly holder who renewed early — for a quarter, or for another year — keeps it while the year he paid runs
  const forQuarter = periods([["firm-enterprise", "yearly", A, B], ["firm-enterprise", "quarterly", B, C]]);
  assert.deepEqual(await firm(forQuarter), ENT);
  assert.equal(await firm(forQuarter, new Date("2027-10-02T00:00:00.000Z")), null, "the quarter runs now");
  assert.deepEqual(await firm(periods([["firm-enterprise", "yearly", A, B], ["firm-enterprise", "yearly", B, D]])), ENT);
  // a quarterly holder whose year starts later does not get it yet
  const yearNext = periods([["firm-enterprise", "quarterly", "2026-12-01T00:00:00.000Z", "2027-03-01T00:00:00.000Z"], ["firm-enterprise", "yearly", "2027-03-01T00:00:00.000Z", "2028-03-01T00:00:00.000Z"]]);
  assert.equal(await firm(yearNext), null);
  assert.deepEqual(await firm(yearNext, new Date("2027-03-01T00:00:00.000Z")), ENT, "from its first day");
  // two renewals ahead: the one running is the last of the walk
  const three = periods([["firm-enterprise", "yearly", A, B], ["firm-enterprise", "quarterly", B, C], ["firm-enterprise", "yearly", C, "2029-01-01T00:00:00.000Z"]]);
  assert.deepEqual([await firm(three), await firm(three, new Date("2027-11-01T00:00:00.000Z")), await firm(three, new Date("2028-02-01T00:00:00.000Z"))], [ENT, null, ENT]);
  // another plan of the same level paid ahead: today's plan gives its own percent
  const bundleNext = periods([["lawyer-pro", "yearly", A, B], ["lawyer-bundle", "yearly", B, D]]);
  assert.deepEqual(await held({ subs: bundleNext }), { planId: "lawyer-pro", pct: 5 });
  // a gift is running, the paid year comes after it
  assert.equal(await firm(periods([["firm-enterprise", "custom", A, "2027-02-01T00:00:00.000Z"], ["firm-enterprise", "yearly", "2027-02-01T00:00:00.000Z", "2028-02-01T00:00:00.000Z"]])), null);
  // the period behind cannot be read: «failed»; a plan already running asks for nothing more
  const blind = db("firm", { settings: LIVE, subs: forQuarter }, (q) => (q.table === "subscriptions" && q.filters.some(([op, c]) => op === "in" && c === "id") ? { error: { code: "57014" } } : undefined));
  assert.equal(await readAnnualTopupDiscount(blind.client, USER, "topup-10000", NOW), "failed");
  const plain = db("firm", { settings: LIVE, subs: periods([["firm-enterprise", "yearly", A, B]]) });
  assert.deepEqual(await readAnnualTopupDiscount(plain.client, USER, "topup-10000", NOW), ENT);
  assert.equal(plain.log.filter((q) => q.table === "subscriptions").length, 1);
});

test("fix round, M4, checkout: pack 10,000 at 8,500 for the firm that renewed its year for a quarter; 10,000 for the one whose year has not begun", async () => {
  for (const [cycles, net] of [[["yearly", "quarterly"], 850000], [["quarterly", "yearly"], 1000000]] as const) {
    const d = db("firm", { settings: LIVE, subs: periods([["firm-enterprise", cycles[0], "2026-10-01T00:00:00.000Z", "2027-02-01T00:00:00.000Z"], ["firm-enterprise", cycles[1], "2027-02-01T00:00:00.000Z", "2028-02-01T00:00:00.000Z"]]) });
    assert.equal((await buy(d, "topup-10000")).status, 200);
    assert.equal(orderOf(d.log)!.net_halalas, net, cycles.join(" → "));
  }
});

test("owner v10: before the new setting is stored nobody new gets a percent — and nothing breaks; while it cannot be read, «failed»", async () => {
  const all = { subs: [sub("lawyer-bundle")], grants: [PASS], seats: [SEAT] };
  assert.equal(await held({ ...all, settings: {} }), null);
  assert.equal(await held({ ...all, settings: { [ANNUAL_TOPUP_DISCOUNT_KEY]: DEFAULT_ANNUAL_TOPUP_DISCOUNT } }), null);
  assert.equal(await held({ ...all, settings: { [ANNUAL_TOPUP_DISCOUNT_KEY]: "odd" } }), null, "a malformed row is the default, as before");
  assert.equal(await held({ ...all, settingsError: true }), "failed");
  // a holding that cannot be read is «failed», never a guess; a table that is not there holds nothing
  assert.equal(await held({ subs: [sub("lawyer-pro")], grants: "XX000" }), "failed");
  assert.equal(await held({ subs: [sub("lawyer-pro")], seats: "XX000" }), "failed");
  assert.deepEqual(await held({ subs: [sub("lawyer-pro")], grants: "42P01", seats: "42P01" }), { planId: "lawyer-pro", pct: 5 });
});

test("owner v10, checkout: the percent comes with the bonus points, before VAT, frozen in the order", async () => {
  for (const [who, opts, net, plan] of [
    ["lawyer", { subs: [sub("lawyer-pro")] }, 47500, "lawyer-pro"],
    ["firm", { subs: [sub("firm-basic")] }, 45000, "firm-basic"],
    ["lawyer", { subs: [sub("lawyer-bundle")] }, 42500, "lawyer-bundle"],
    ["firm", { subs: [sub("firm-enterprise")] }, 42500, "firm-enterprise"],
    ["corporate", { grants: [PASS] }, 45000, "lib-annual"],
    ["lawyer", { seats: [SEAT] }, 45000, "lawyer-founder-2026"],
  ] as const) {
    const d = db(who, { settings: LIVE, ...(opts as object) });
    const r = await buy(d, "topup-500");
    assert.equal(r.status, 200, plan);
    const o = orderOf(d.log)!;
    assert.deepEqual([o.net_halalas, o.vat_halalas, o.total_halalas], [net, net * 0.15, net + net * 0.15], plan);
    assert.deepEqual(o.metadata.annual_discount, { plan_id: plan, pct: (50000 - net) / 500, discount_halalas: 50000 - net, list_net_halalas: 50000 }, plan);
    assert.deepEqual(o.metadata.topup, { base_points: 500, bonus_pct: 40, bonus_points: 200, points: 700 }, plan);
    assert.equal("founder_discount" in o.metadata, false, plan);
    // his receipt: the discount by a name that fits every yearly holder, never another plan's
    const line = orderDiscountFromMetadata(o.metadata, net);
    assert.equal(line && orderDiscountLabelAr(line), "خصم مشتركي الباقة السنوية", plan);
  }
  // the firm's member, on his own account: the listed price and the bonus everyone gets
  const member = db("lawyer", { settings: LIVE, subs: [], grants: [], seats: [] });
  assert.equal((await buy(member, "topup-500")).status, 200);
  assert.equal(orderOf(member.log)!.net_halalas, 50000);
  assert.equal("annual_discount" in orderOf(member.log)!.metadata, false);
});

test("owner v10: the advocate founder — 10 % with the bonus; his 15 % alone only when the bonus is worth no more than it", async () => {
  // what he buys on a pack without a bonus (or with one worth 75 SAR or less): 15 %, the two never together
  for (const [bonus, net, points, kept] of [[0, 42500, 500, "founder_discount"], [15, 42500, 500, "founder_discount"], [16, 45000, 580, "annual_discount"], [40, 45000, 700, "annual_discount"]] as const) {
    const d = db("lawyer", { settings: { ...LIVE, topup_bonus_pct: { "topup-500": bonus } }, seats: [SEAT] });
    assert.equal((await buy(d, "topup-500")).status, 200);
    const o = orderOf(d.log)!;
    assert.equal(o.net_halalas, net, `bonus ${bonus}`);
    assert.equal((o.metadata.topup as { points: number }).points, points, `bonus ${bonus}`);
    assert.deepEqual(["founder_discount", "annual_discount"].filter((k) => k in o.metadata), [kept], `bonus ${bonus}`);
  }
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
  assert.deepEqual(await buy(d, "topup-250", m), { status: 503, body: { error: TOPUP_TERMS_FAILED_AR } });
  assert.equal(orderOf(d.log), undefined);
  assert.deepEqual(m.intents, []);
});

test("checkout: the percents cannot be read → 503 before any order: a holder is never charged the full price on a guess", async () => {
  for (const [who, opts, pack] of [["lawyer", { subs: [sub("lawyer-bundle")] }, "topup-10000"], ["lawyer", { seats: [SEAT] }, "topup-1000"], ["individual", { subs: [YEARLY] }, "topup-250"]] as const) {
    for (const broken of ["answers an error", "throws"]) {
      const d = db(who, { settings: LIVE, ...(opts as object) }, (q) => {
        if (q.table !== "platform_settings" || settingKey(q) !== ANNUAL_TOPUP_DISCOUNT_KEY) return undefined;
        if (broken === "throws") throw new Error("socket");
        return { error: { code: "57014" } };
      });
      const m = moyasar();
      assert.deepEqual(await buy(d, pack, m), { status: 503, body: { error: TOPUP_TERMS_FAILED_AR } }, `${pack} ${broken}`);
      assert.equal(orderOf(d.log), undefined);
      assert.deepEqual(m.intents, []);
    }
  }
});

test("checkout: the bonus cannot be read → 503 before any order: nobody pays for a pack and loses its bonus points", async () => {
  for (const [who, opts, pack] of [["lawyer", { subs: [] }, "topup-1000"], ["lawyer", { subs: [sub("lawyer-bundle")] }, "topup-1000"], ["individual", { subs: [] }, "topup-250"]] as const) {
    for (const broken of ["answers an error", "throws"]) {
      const d = db(who, { settings: LIVE, ...(opts as object) }, (q) => {
        if (q.table !== "platform_settings" || settingKey(q) !== "topup_bonus_pct") return undefined;
        if (broken === "throws") throw new Error("socket");
        return { error: { code: "57014" } };
      });
      const m = moyasar();
      assert.deepEqual(await buy(d, pack, m), { status: 503, body: { error: TOPUP_TERMS_FAILED_AR } }, `${pack} ${broken}`);
      assert.equal(orderOf(d.log), undefined);
      assert.deepEqual(m.intents, []);
    }
  }
});

test("checkout: a founder whose discount meets the bonus, the rule between them unreadable → 503 before any order", async () => {
  const d = db("lawyer", { settings: LIVE, seats: [SEAT] }, (q) =>
    q.table === "platform_settings" && settingKey(q) === "founder_bonus_rule" ? { error: { code: "57014" } } : undefined);
  const m = moyasar();
  assert.deepEqual(await buy(d, "topup-500", m), { status: 503, body: { error: TOPUP_TERMS_FAILED_AR } });
  assert.equal(orderOf(d.log), undefined);
  assert.deepEqual(m.intents, []);
});

test("the refusal names the pack, not a yearly subscription most buyers do not have", () => {
  assert.equal(TOPUP_TERMS_FAILED_AR, "تعذّر التحقق من سعر هذه الباقة ونقاطها، حاول مرة أخرى بعد قليل");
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
