/**
 * fulfilFounderPlans.test.ts — release 30, track A (owner v9, file 10 §5,
 * acceptance 1, 2 and 4): what a PAID client / company founder order grants,
 * what a replay changes (nothing), what happens when there is no seat, and what
 * a refund takes back. The seat functions themselves are proved on Postgres by
 * supabase/tests/rls/founder_plans_r30.sh.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { grantPurchase, type GrantLibraryFn, type GrantPurchaseDeps } from "./grantPurchase.ts";
import { fulfillOrderWith, type FulfilDeps, type GatewayClient } from "./fulfillCore.ts";
import { refundOrderWith } from "./refundCore.ts";
import { fulfilmentNoticeAr } from "./fulfillDecision.ts";
import { billingDateAr } from "./billingView.ts";
import { paymentResultView } from "./resultView.ts";
import { refundDecision } from "./refundDecision.ts";
import { fakeDb, has, RANKS, type FakeHandler, type FakeQuery } from "./fakeDb.test-helper.ts";
import type { MoyasarPayment, MoyasarClient } from "./moyasarClient.ts";

const NOW = new Date("2026-12-20T08:00:00.000Z");
const USER = "00000000-0000-0000-0000-00000000c001";
const ORDER = "00000000-0000-0000-0000-0000000c0001";
const noLibrary: GrantLibraryFn = async () => ({ ok: false, error: "not expected" });
type Held = { id: string; tier: string; current_period_end: string | null };

/** The database: what the buyer holds, and the state of this order's seat. */
function db(held: Held[], seat: string | null, over?: FakeHandler) {
  return fakeDb((q) => {
    const r = over?.(q);
    if (r) return r;
    if (q.table === "subscriptions" && q.op === "select" && has(q, "eq", "metadata->>order_id")) return { data: [] };
    if (q.table === "subscriptions" && q.op === "select") return { data: held.map((h) => ({ ...h, status: "active" })) };
    if (q.table === "grant_plan_subscription") {
      return { data: { inserted: true, subscription_id: "s-new", current_period_end: (q.payload as { p_period_end: string }).p_period_end } };
    }
    if (q.table === "founder_seats") return { data: seat ? { status: seat } : null };
    if (q.table === "founder_revoke") return { data: "revoked" };
    if (q.table === "founder_sync_continuity") return { data: { checked: 1, moved: 0, lapsed: [] } };
    return { data: null };
  });
}
function grantDeps(client: GrantPurchaseDeps["admin"], answer: string | { code: string }) {
  const calls: string[] = [];
  const deps: GrantPurchaseDeps = {
    admin: client,
    grantLibrary: noLibrary,
    ranks: RANKS,
    activateFounder: async (id) => {
      calls.push(id);
      return typeof answer === "string" ? { data: answer, error: null } : { data: null, error: answer };
    },
  };
  return { deps, calls };
}
const order = (item_id: string) => ({ id: ORDER, user_id: USER, kind: "plan", item_id, billing: "yearly", metadata: {} });
const at = (log: FakeQuery[], table: string) => log.findIndex((q) => q.table === table);
const args = (log: FakeQuery[], table: string) => log.find((q) => q.table === table)?.payload as Record<string, unknown>;

for (const [item, plan, tier] of [
  ["client-founder-2026", "ind-ai", "ai"],
  ["business-founder-2026", "biz-sm-pro", "pro"],
] as const) {
  test(`${item}: the seat first, then one year of ${plan} exactly as a paid yearly order of it, then the status follows the plan's end`, async () => {
    const { client, log } = db([], "active");
    const { deps, calls } = grantDeps(client, "activated");
    assert.deepEqual(await grantPurchase(deps, order(item), { now: NOW }), { ok: true, alreadyEntitled: false });
    assert.deepEqual(calls, [ORDER]);
    const g = args(log, "grant_plan_subscription");
    assert.equal(g.p_plan_id, plan, "the quota, the yearly discount and the seat cap all read this plan id");
    assert.equal(g.p_tier, tier);
    assert.equal(g.p_billing, "yearly");
    assert.equal(g.p_period_end, "2027-12-20T08:00:00.000Z");
    assert.ok(at(log, "founder_sync_continuity") > at(log, "grant_plan_subscription"));
    assert.deepEqual(args(log, "founder_sync_continuity"), { p_user: USER });
    assert.equal(at(log, "credit_points"), -1, "no points come with it");
  });
}

test("an ind-ai he already pays for is not lost: the founder year starts at its end", async () => {
  const { client, log } = db([{ id: "old", tier: "ai", current_period_end: "2027-01-10T00:00:00.000Z" }], "active");
  await grantPurchase(grantDeps(client, "activated").deps, order("client-founder-2026"), { now: NOW });
  assert.equal(args(log, "grant_plan_subscription").p_period_start, "2027-01-10T00:00:00.000Z");
  assert.equal(args(log, "grant_plan_subscription").p_period_end, "2028-01-10T00:00:00.000Z");
});

test("a retry after the seat («already», his own active seat) still grants the plan, once", async () => {
  const { client, log } = db([], "active");
  assert.deepEqual(await grantPurchase(grantDeps(client, "already").deps, order("client-founder-2026"), { now: NOW }), { ok: true, alreadyEntitled: false });
  assert.equal(log.filter((q) => q.table === "grant_plan_subscription").length, 1);
});

test("no seat, no plan: full, the wrong account type, and an order of someone already a founder go to the refund review", async () => {
  for (const [answer, seat, reason] of [
    ["full", null, "seat_unavailable"],
    ["not_eligible", null, "not_eligible"],
    ["already", null, "already_member"],
    ["already", "released", "already_member"],
    // review L4: a revoked seat of THIS order before the stamp is the higher-plan give-back of an earlier try: its reason stays
    ["already", "revoked", "higher_plan"],
  ] as const) {
    const { client, log } = db([], seat);
    const r = await grantPurchase(grantDeps(client, answer).deps, order("business-founder-2026"), { now: NOW });
    assert.deepEqual(r, { ok: true, alreadyEntitled: true, refundReason: reason }, `${answer}/${seat}`);
    assert.equal(at(log, "grant_plan_subscription"), -1, `${answer}: never the plan without the seat`);
  }
});

test("a higher plan already runs: it is kept, the seat is given back, and the money goes to the refund review", async () => {
  const { client, log } = db([{ id: "max", tier: "max", current_period_end: "2027-06-01T00:00:00.000Z" }], "active");
  const r = await grantPurchase(grantDeps(client, "activated").deps, order("client-founder-2026"), { now: NOW });
  assert.deepEqual(r, { ok: true, alreadyEntitled: true, refundReason: "higher_plan" });
  assert.deepEqual(args(log, "founder_revoke"), { p_order: ORDER, p_reason: "higher_plan" });
  // and a seat that could not be given back is retried, never left behind
  const bad = db([{ id: "max", tier: "max", current_period_end: "2027-06-01T00:00:00.000Z" }], "active", (q) => (q.table === "founder_revoke" ? { error: { code: "57014" } } : undefined));
  assert.equal((await grantPurchase(grantDeps(bad.client, "activated").deps, order("client-founder-2026"), { now: NOW })).ok, false);
});

test("nothing is granted on a failed read or an unknown answer (the sweep retries)", async () => {
  for (const answer of [{ code: "57014" }, { code: "42883" }, "not_paid", "surprise"] as const) {
    const { client, log } = db([], null);
    const r = await grantPurchase(grantDeps(client, answer).deps, order("client-founder-2026"), { now: NOW });
    assert.equal(r.ok, false, String(typeof answer === "string" ? answer : answer.code));
    assert.equal(at(log, "grant_plan_subscription"), -1);
  }
  const seatRead = db([], null, (q) => (q.table === "founder_seats" ? { error: { code: "57014" } } : undefined));
  assert.equal((await grantPurchase(grantDeps(seatRead.client, "already").deps, order("client-founder-2026"), { now: NOW })).ok, false);
  assert.equal((await grantPurchase({ admin: db([], null).client, grantLibrary: noLibrary, ranks: RANKS }, order("client-founder-2026"), { now: NOW })).ok, false);
});

test("every yearly plan grant lets the founder status follow it (a renewal); a failed sync never costs the buyer his plan", async () => {
  const { client, log } = db([], null);
  assert.deepEqual(await grantPurchase(grantDeps(client, "activated").deps, order("ind-ai"), { now: NOW }), { ok: true, alreadyEntitled: false });
  assert.deepEqual(args(log, "founder_sync_continuity"), { p_user: USER });
  for (const code of ["57014", "PGRST202"]) {
    const bad = db([], null, (q) => (q.table === "founder_sync_continuity" ? { error: { code } } : undefined));
    assert.deepEqual(await grantPurchase(grantDeps(bad.client, "activated").deps, order("ind-ai"), { now: NOW }), { ok: true, alreadyEntitled: false });
  }
});

// ── the whole path: the webhook, its replay, a declined card ────────────────
const pay = (over: Partial<MoyasarPayment> = {}): MoyasarPayment => ({
  id: "pay_c", status: "paid", amount: 34040, currency: "SAR", metadata: { order_id: ORDER }, source: { type: "creditcard" },
  invoice_id: null, refunded: 0, captured: 34040, createdAt: "2026-12-20T07:59:00.000Z", ...over,
});
function fulfil(payment: MoyasarPayment, answer: string, row: Record<string, unknown> = {}, extra?: FakeHandler) {
  let claimed = false;
  const base = {
    id: ORDER, user_id: USER, merchant: "platform", kind: "plan", item_id: "client-founder-2026", billing: "yearly", total_halalas: 34040,
    currency: "SAR", status: "initiated", moyasar_payment_id: null, live: null, receipt_number: null, paid_at: null, fulfilled_at: null,
    failure_message: null, metadata: {}, ...row,
  };
  const { client, log } = db([], "active", (q) => {
    const e = extra?.(q);
    if (e) return e;
    if (q.table === "payment_orders" && q.op === "select") return { data: base };
    if (q.table === "claim_payment_order") {
      if (claimed) return { data: [] };
      claimed = true;
      return { data: [{ ...base, status: "paid", moyasar_payment_id: "pay_c", receipt_number: "NZ-2026-000777", paid_at: NOW.toISOString() }] };
    }
    if (q.table === "payment_orders" && q.op === "update") return { data: [{ id: ORDER }] };
    return undefined;
  });
  const seen = { activated: [] as string[], released: [] as string[], notices: [] as Array<{ title: string; body: string }>, admins: [] as Array<{ title: string; body: string }> };
  const deps: FulfilDeps = {
    admin: client, grantLibrary: noLibrary, ranks: RANKS, now: () => NOW,
    gateway: async () => ({ mode: "live", fetchPayment: async () => ({ ok: true, data: payment }) }) as unknown as GatewayClient,
    notify: async (n) => { seen.notices.push(n); },
    activateFounder: async (id) => { seen.activated.push(id); return { data: answer, error: null }; },
    releaseFounderSeat: async (id) => { seen.released.push(id); },
    notifyAdmins: async (n) => { seen.admins.push(n); },
  };
  return { deps, log, seen };
}
const INPUT = { orderId: ORDER, paymentId: "pay_c", merchant: "platform" as const };

test("acceptance 4: the webhook and its replay together give one seat, one year, one notice", async () => {
  const f = fulfil(pay(), "activated");
  const out = await Promise.all([fulfillOrderWith(f.deps, INPUT), fulfillOrderWith(f.deps, INPUT), fulfillOrderWith(f.deps, INPUT)]);
  assert.deepEqual(out.map((o) => o.outcome).sort(), ["already_done", "already_done", "granted"]);
  assert.deepEqual(f.seen.activated, [ORDER]);
  assert.equal(f.log.filter((q) => q.table === "grant_plan_subscription").length, 1);
  assert.equal(f.seen.notices.length, 1);
  assert.match(f.seen.notices[0].body, /صفة «عميل مؤسس»/);
  assert.equal(f.seen.admins.length, 0, "a client founder needs no workshop call");
});

// review M3: the workshop is promised «بعد التفعيل», so the team is told once
const COMPANY = { item_id: "business-founder-2026", total_halalas: 2426040 };
const companyPay = () => pay({ amount: 2426040, captured: 2426040 });
const named = (name: unknown): FakeHandler => (q) =>
  q.table === "business_profiles" ? (name instanceof Error ? { error: { code: "57014" } } : { data: name === null ? [] : [{ company_name_ar: name }] }) : undefined;

test("review M3: a company founder paid and seated: every admin is told once, with the order and the company's name", async () => {
  const f = fulfil(companyPay(), "activated", COMPANY, named("شركة الاختبار المحدودة"));
  const out = await Promise.all([fulfillOrderWith(f.deps, INPUT), fulfillOrderWith(f.deps, INPUT)]);
  assert.deepEqual(out.map((o) => o.outcome).sort(), ["already_done", "granted"]);
  assert.equal(f.seen.admins.length, 1);
  const a = f.seen.admins[0] as { title: string; body: string; href: string };
  assert.match(a.title, /شركة مؤسسة/);
  assert.match(a.body, /شركة الاختبار المحدودة/);
  assert.ok(a.body.includes(ORDER));
  assert.match(a.body, /ورشة التهيئة/);
  assert.equal(a.href, "/dashboard/admin/founder");
  const q = f.log.find((x) => x.table === "business_profiles")!;
  assert.ok(has(q, "eq", "owner_user_id"));
});

test("review M3: the name unread still tells them; a failing bell never costs the sale; no seat, no workshop notice", async () => {
  for (const name of [null, new Error("read")]) {
    const f = fulfil(companyPay(), "activated", COMPANY, named(name));
    assert.equal((await fulfillOrderWith(f.deps, INPUT)).outcome, "granted");
    assert.equal(f.seen.admins.length, 1);
    assert.ok(f.seen.admins[0].body.includes(ORDER));
    assert.match(f.seen.admins[0].body, /تعذّرت قراءة اسم الشركة/);
  }
  const loud = fulfil(companyPay(), "activated", COMPANY, named("شركة"));
  loud.deps.notifyAdmins = async () => { throw new Error("bell down"); };
  assert.equal((await fulfillOrderWith(loud.deps, INPUT)).outcome, "granted");
  const full = fulfil(companyPay(), "full", COMPANY, named("شركة"));
  await fulfillOrderWith(full.deps, INPUT);
  assert.equal(full.seen.admins.length, 1, "the refund alert only");
  assert.doesNotMatch(full.seen.admins[0].body, /ورشة/);
});

test("review L3: the notice names the day the founder year really ends (it may start after a plan he already pays for)", async () => {
  let reads = 0;
  const end = "2028-01-10T00:00:00.000Z";
  const f = fulfil(pay(), "activated", {}, (q) => {
    if (q.table === "subscriptions" && q.op === "select" && has(q, "eq", "metadata->>order_id")) return { data: reads++ === 0 ? [] : [{ current_period_end: end }] };
    return undefined;
  });
  assert.equal((await fulfillOrderWith(f.deps, INPUT)).outcome, "granted");
  assert.ok(f.seen.notices[0].body.includes(`حتى ${billingDateAr(end)}`), f.seen.notices[0].body);
  assert.doesNotMatch(f.seen.notices[0].body, /١٢ شهراً/);
  // a date that cannot be read keeps the length, never a wrong day
  const n = fulfilmentNoticeAr({ kind: "plan", labelAr: "باقة", receiptNumber: null, alreadyEntitled: false, founderStatusAr: "عميل مؤسس", planEndsAt: "not a date" });
  assert.match(n.body, /لمدة ١٢ شهراً/);
});

test("a declined card frees the seat at once, and a dead order seen again frees it too", async () => {
  const f = fulfil(pay({ status: "failed", source: { type: "creditcard", message: "DECLINED" } }), "activated");
  assert.equal((await fulfillOrderWith(f.deps, INPUT)).outcome, "failed");
  assert.deepEqual(f.seen.released, [ORDER]);
  const g = fulfil(pay({ status: "failed" }), "activated", { status: "voided" });
  await fulfillOrderWith(g.deps, INPUT);
  assert.deepEqual(g.seen.released, [ORDER]);
  assert.deepEqual(f.seen.activated.concat(g.seen.activated), []);
});

test("paid after the last seat went: stamped for the refund review, the buyer told the truth, the admins alerted once", async () => {
  const f = fulfil(pay(), "full");
  const r = await fulfillOrderWith(f.deps, INPUT);
  assert.deepEqual([r.outcome, r.reason], ["already_done", "already_entitled"]);
  assert.equal(f.log.filter((q) => q.table === "grant_plan_subscription").length, 0);
  assert.equal(f.seen.notices.length, 1);
  assert.doesNotMatch(f.seen.notices[0].body, /يشمل ما اشتريته/);
  assert.match(f.seen.notices[0].body, /لم تُفعَّل/);
  assert.match(f.seen.notices[0].body, /استرداد/);
  assert.equal(f.seen.admins.length, 1);
  assert.match(f.seen.admins[0].title, /باقة مؤسس/);
});

test("R18: a refund case that a retry then seats is no longer a refund review", async () => {
  const f = fulfil(pay(), "activated", { metadata: { already_entitled: true, founder: "full" } });
  await fulfillOrderWith(f.deps, INPUT);
  assert.ok(f.log.some((q) => q.table === "merge_payment_order_metadata" && JSON.stringify(q.payload).includes('"already_entitled":false')));
});

// ── what the buyer reads ────────────────────────────────────────────────────
test("the notice and the result page say the status, its name and nothing that is not given", () => {
  const n = fulfilmentNoticeAr({ kind: "plan", labelAr: "باقة العميل المؤسس — نظامي", receiptNumber: "NZ-1", alreadyEntitled: false, founderStatusAr: "عميل مؤسس" });
  assert.match(n.title, /عميل مؤسس/);
  assert.match(n.body, /اثني عشر شهراً|١٢ شهراً/);
  const base = { id: ORDER, kind: "plan", item_id: "business-founder-2026", billing: "yearly", status: "paid", receipt_number: "NZ-1", metadata: {} };
  const ok = paymentResultView({ outcome: "granted", receiptNumber: "NZ-1" }, base as never);
  assert.equal(ok.tone, "success");
  assert.match(ok.body, /«شركة مؤسسة»/);
  const review = paymentResultView({ outcome: "already_done", reason: "already_entitled", receiptNumber: "NZ-1" }, base as never);
  assert.equal(review.tone, "review");
  assert.doesNotMatch(review.body, /يشمل ما اشتريته/);
  // the ordinary plan keeps its own words
  const plain = paymentResultView({ outcome: "already_done", reason: "already_entitled" }, { ...base, item_id: "ind-ai" } as never);
  assert.match(plain.body, /يشمل ما اشتريته/);
});

// ── the refund ──────────────────────────────────────────────────────────────
function refund(item_id: string, revokeError = false) {
  const events: string[] = [];
  const row = { id: ORDER, user_id: USER, merchant: "platform", kind: "plan", item_id, status: "paid", total_halalas: 34040, paid_at: "2026-12-10T08:00:00Z", fulfilled_at: "2026-12-10T08:00:01Z", moyasar_payment_id: "pay_c", live: true, metadata: {} };
  const { client, log } = fakeDb((q) => {
    events.push(q.table);
    if (q.filters.some(([k]) => k === "contains")) return { data: [] }; // no later order credited this one
    if (q.table === "payment_orders") return { data: row };
    if (q.table === "subscriptions") return { data: { id: "s", status: "active" } };
    if (q.table === "points_lots" || q.table === "points_ledger" || q.table === "ai_runs" || q.table === "full_text_reads") return { data: [] };
    if (q.table === "claim_payment_refund") return { data: { token: "t", state: "processing", method: "refund", actor_id: "a" } };
    if (q.table === "founder_revoke") return revokeError ? { error: { code: "57014" } } : { data: "revoked" };
    if (q.table === "finish_payment_refund") return { data: { done: true, tier: "free" } };
    if (q.table === "founder_sync_continuity") return { data: { checked: 0, moved: 0, lapsed: [] } };
    return {};
  });
  const gw = { mode: "live", fetchPayment: async () => ({ ok: true, data: pay() }), refund: async () => ({ ok: true, data: pay({ status: "refunded", refunded: 34040 }) }), void: async () => { throw new Error("not a void"); } };
  const deps = { admin: client, now: () => NOW, gateway: async () => gw as unknown as MoyasarClient, syncTier: async () => {}, notify: async () => {} };
  return { deps, events, log };
}
test("a full refund takes the seat back BEFORE the order closes, then the plan; the status of another plan's refund follows its plan", async () => {
  const f = refund("client-founder-2026");
  assert.equal((await refundOrderWith(f.deps, ORDER, "admin", true, { reason: "طلب العميل بعد مراجعة الإدارة" })).status, 200);
  assert.ok(f.events.indexOf("founder_revoke") > 0 && f.events.indexOf("founder_revoke") < f.events.indexOf("finish_payment_refund"));
  assert.deepEqual(args(f.log, "founder_revoke"), { p_order: ORDER, p_reason: "refund" });

  const renewal = refund("ind-ai");
  assert.equal((await refundOrderWith(renewal.deps, ORDER, "admin", true, { reason: "طلب العميل بعد مراجعة الإدارة" })).status, 200);
  assert.equal(renewal.events.includes("founder_revoke"), false, "an ordinary plan has no seat");
  assert.ok(renewal.events.indexOf("founder_sync_continuity") > renewal.events.indexOf("finish_payment_refund"));
});
test("a seat that could not be taken back leaves the refund open for a retry", async () => {
  const f = refund("business-founder-2026", true);
  assert.equal((await refundOrderWith(f.deps, ORDER, "admin", true, { reason: "طلب العميل بعد مراجعة الإدارة" })).status, 503);
  assert.equal(f.events.includes("finish_payment_refund"), false);
});
test("the admin is told the refund ends the founder status", () => {
  const d = refundDecision({ status: "paid", kind: "plan", item_id: "client-founder-2026", paid_at: "2026-12-10T08:00:00Z" }, NOW, { pointsUsedFromOrderLot: 0, planPointsUsedPct: 0 });
  assert.ok(d?.reverse.includes("revoke_founder") && d.reverse.includes("cancel_plan"));
  assert.ok(d?.warnings.some((w) => w.includes("صفة المؤسس")));
  const plain = refundDecision({ status: "paid", kind: "plan", item_id: "ind-ai", paid_at: "2026-12-10T08:00:00Z" }, NOW, { pointsUsedFromOrderLot: 0, planPointsUsedPct: 0 });
  assert.deepEqual(plain?.warnings, []);
});
