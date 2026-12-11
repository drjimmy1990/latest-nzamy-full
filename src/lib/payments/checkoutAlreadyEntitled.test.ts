/**
 * checkoutAlreadyEntitled.test.ts — what POST /api/v1/payments/checkout
 * refuses to sell while the account holds the same thing for FREE.
 *
 * D2 (owner emergency package 2026-12-07). Live case: DRASHRAF99 granted lib-q2
 * at 0 SAR (receipt NZ-2026-000006), and 3.2 s later the same item got a real
 * Moyasar order (7b98d78b, initiated).
 *
 * Owner reply 2026-12-08, Section 1:
 *   - decision 1 (the LAWYER30 free month): a paid LONGER library pass (lib-q1,
 *     lib-q2, lib-annual) or the founder membership may be bought at any time
 *     of the free month; the same length (lib-m1) or a shorter one stays
 *     refused, except in its last 7 days (the existing renewal window);
 *   - decision 2: a PAID subscription may still be renewed early (stacked);
 *   - decision 3: grants from the admin, invites or the founder offer block a
 *     duplicate purchase exactly like a coupon grant — an upgrade (a longer
 *     library pass, a higher plan) and top-ups stay open.
 *
 * Refused: 409 {code: already_entitled, already_entitled: true}, nothing
 * written, no intent.
 *
 * L-08 (owner package 12-10; his directive of 2026-12-09, line 35) replaces
 * decision 1 for LIBRARY passes: a subscriber with a running grant (a code,
 * LAWYER30, the founder year, the admin…) may buy a pass of the SAME length
 * or longer, and it stacks after the current end. Only a SHORTER pass stays
 * refused («مساويةً في المستوى أو أطول»). Plans are unchanged.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { fakeDb, has, RANKS, type FakeHandler, type FakeQuery } from "./fakeDb.test-helper.ts";
import { startCheckoutWith, CHECKOUT_FAILED_AR, type CheckoutDeps, type CheckoutInput } from "./checkoutCore.ts";
import {
  ALREADY_ENTITLED_CODE,
  RENEWAL_WINDOW_DAYS,
  alreadyEntitledLibraryAr,
  freeLibraryHolds,
  grantLengthDays,
  grantedPlanHeld,
  isGrantedLibraryRow,
  isPaidPlanRow,
  libraryPassAtLeastOnSale,
  libraryPurchaseBlockedBy,
  libraryPurchaseRefusedBy,
  longerLibraryPassOnSale,
  purchaseStanding,
} from "./alreadyEntitled.ts";
import { PAYABLE_ITEMS } from "./catalog.ts";
import { LAWS_OFFER_ITEM_ID } from "../campaigns/lawsOfferStage.ts";
import { FOUNDER_TERMS_VERSION } from "../founder/founderTerms.ts";

const NOW = new Date("2026-12-07T10:00:00.000Z");
const DAY = 86_400_000;
const USER = "00000000-0000-0000-0000-00000000u001";
const NEW_ORDER = "00000000-0000-0000-0000-0000000b0001";
const GRANT = "00000000-0000-0000-0000-0000000a0001";
const REDEMPTION = "00000000-0000-0000-0000-0000000d0001";

const at = (days: number) => new Date(NOW.getTime() + days * DAY).toISOString();

function moyasar() {
  const intents: unknown[] = [];
  const client = {
    async listPaymentsByOrder() {
      return { ok: true as const, data: [] };
    },
    async createIntent(i: unknown) {
      intents.push(i);
      return { ok: true as const, data: { id: "pi_new", clientSecret: "cs", expiresAt: null } };
    },
    async cancelIntent(id: string) {
      return { ok: true as const, data: { id, status: "canceled" } };
    },
  } as unknown as CheckoutDeps["client"];
  return { client, intents };
}

type Grant = { id: string; plan_ref: string; source: string; starts_at: string; ends_at: string; revoked_at?: string | null };

function db(
  opts: {
    userType?: string;
    grants?: Grant[] | { code: string };
    subs?: unknown[];
  } = {},
  over?: FakeHandler,
) {
  return fakeDb((q) => {
    const r = over?.(q);
    if (r) return r;
    if (q.table === "profiles") return { data: { user_type: opts.userType ?? "lawyer" } };
    if (q.table === "library_access_grants") {
      return Array.isArray(opts.grants) || opts.grants === undefined ? { data: opts.grants ?? [] } : { error: opts.grants };
    }
    if (q.table === "subscriptions") return { data: opts.subs ?? [] };
    if (q.table === "payment_orders" && q.op === "select") return { data: [] };
    if (q.table === "payment_orders" && q.op === "insert") return { data: { id: NEW_ORDER } };
    if (q.table === "payment_orders" && q.op === "update") return { data: [{ id: NEW_ORDER }] };
    return { data: null };
  });
}

const input = (over: Partial<CheckoutInput> = {}): CheckoutInput => ({
  vatPercent: 15,
  user: { id: USER, email: "buyer@example.test" },
  itemId: "lib-q2",
  billing: "once",
  origin: "https://nezamy.sa",
  publishableKey: "pk_test_x",
  ...over,
});

const inserts = (log: FakeQuery[]) => log.filter((q) => q.table === "payment_orders" && q.op === "insert");

/** The live DRASHRAF99 grant: lib-q2, source admin (coupon_redeem_grant_library), 180 days from now. */
const freeGrant = (over: Partial<Grant> = {}): Grant => ({
  id: GRANT,
  plan_ref: "lib-q2",
  source: "admin",
  starts_at: at(0),
  ends_at: at(180),
  revoked_at: null,
  ...over,
});

/** The LAWYER30 month: lib-m1, source campaign_trial, 30 days, day 5 of it. */
const lawyer30 = (over: Partial<Grant> = {}): Grant => freeGrant({ plan_ref: "lib-m1", source: "campaign_trial", starts_at: at(-5), ends_at: at(25), ...over });

function assertRefused(r: Awaited<ReturnType<typeof startCheckoutWith>>, log: FakeQuery[], intents: unknown[], label: string) {
  assert.equal(r.status, 409, label);
  const body = r.body as { error: string; code?: string; already_entitled?: boolean };
  assert.equal(body.code, ALREADY_ENTITLED_CODE, label);
  assert.equal(body.already_entitled, true, label);
  assert.match(body.error, /مفعّل/, `${label}: a clear Arabic message`);
  assert.equal(inserts(log).length, 0, `${label}: no order`);
  assert.equal(intents.length, 0, `${label}: no intent`);
}

async function buy(grants: Grant[], itemId: string, extra: Partial<CheckoutInput> = {}, userType?: string) {
  const { client: admin, log } = db({ grants, userType });
  const m = moyasar();
  const r = await startCheckoutWith({ admin, client: m.client, now: () => NOW, ranks: RANKS }, input({ itemId, ...extra }));
  return { r, log, intents: m.intents };
}

// ── the library: who granted it ──────────────────────────────────────────────

/** A sale went through: one order for the item, one intent. */
function assertSold(r: Awaited<ReturnType<typeof startCheckoutWith>>, log: FakeQuery[], intents: unknown[], itemId: string, label: string) {
  assert.equal(r.status, 200, label);
  assert.equal(inserts(log).length, 1, `${label}: one order`);
  assert.equal((inserts(log)[0].payload as { item_id: string }).item_id, itemId, label);
  assert.equal(intents.length, 1, `${label}: one intent`);
}

test("L-08: the D2 grant (lib-q2, 180 days) — the same pass is sold now (it stacks after the grant); a shorter one is still refused, no order, no intent", async () => {
  {
    const { r, log, intents } = await buy([freeGrant()], "lib-q2");
    assertSold(r, log, intents, "lib-q2", "the same length");
    const read = log.find((q) => q.table === "library_access_grants")!;
    assert.ok(has(read, "eq", "user_id", USER) && has(read, "is", "revoked_at", null));
    assert.match(read.columns ?? "", /plan_ref/, "the founder year is told apart by its plan_ref");
  }
  const { r, log, intents } = await buy([freeGrant()], "lib-q1");
  assertRefused(r, log, intents, "lib-q1 (90) under 180 days");
  assert.equal(log.filter((q) => q.table === "coupon_redemptions").length, 0, "decision 3: every non-purchase grant counts, linked or not");
});

test("decision 3 + L-08: a grant from the admin, an invite, a request or the founder offer refuses a SHORTER pass exactly like a coupon grant", async () => {
  const cases: Array<[string, Grant, string]> = [
    ["admin grant (no coupon behind it)", freeGrant({ source: "admin", plan_ref: "lib-q2" }), "lib-q1"],
    ["admin library_days code (lib-admin, 90 days)", freeGrant({ source: "admin", plan_ref: "lib-admin", ends_at: at(90) }), "lib-m1"],
    ["library invitation code (90 days)", freeGrant({ source: "invite_code", plan_ref: "lib-invite", ends_at: at(90) }), "lib-m1"],
    ["colleague invite (90 days)", freeGrant({ source: "colleague_invite", plan_ref: "lib-trial", ends_at: at(90) }), "lib-m1"],
    ["founder invite trial", freeGrant({ source: "founder_campaign", plan_ref: "lib-trial", ends_at: at(90) }), "lib-m1"],
    ["approved library request", freeGrant({ source: "request", plan_ref: "lib-q2" }), "lib-q1"],
    // founder_activate writes the membership's library year as source 'purchase', plan lib-founder
    ["the founder membership's library year", freeGrant({ source: "purchase", plan_ref: "lib-founder", ends_at: at(365) }), "lib-q2"],
  ];
  for (const [label, grant, itemId] of cases) {
    const { r, log, intents } = await buy([grant], itemId);
    assertRefused(r, log, intents, label);
  }
});

test("L-08: every kind of running grant sells a pass of the SAME length (it stacks after the grant)", async () => {
  const cases: Array<[string, Grant, string]> = [
    ["admin grant lib-q2 (180)", freeGrant({ source: "admin", plan_ref: "lib-q2" }), "lib-q2"],
    ["admin library_days code (lib-admin, 90 days)", freeGrant({ source: "admin", plan_ref: "lib-admin", ends_at: at(90) }), "lib-q1"],
    ["library invitation code (30 days)", freeGrant({ source: "invite_code", plan_ref: "lib-invite", ends_at: at(30) }), "lib-m1"],
    ["colleague invite (30 days)", freeGrant({ source: "colleague_invite", plan_ref: "lib-trial", ends_at: at(30) }), "lib-m1"],
    ["founder invite trial (90 days)", freeGrant({ source: "founder_campaign", plan_ref: "lib-trial", ends_at: at(90) }), "lib-q1"],
    ["approved library request (180)", freeGrant({ source: "request", plan_ref: "lib-q2" }), "lib-q2"],
    ["the founder membership's library year (365)", freeGrant({ source: "purchase", plan_ref: "lib-founder", ends_at: at(365) }), "lib-annual"],
    ["the LAWYER30 month (30), on day 5", lawyer30(), "lib-m1"],
  ];
  for (const [label, grant, itemId] of cases) {
    const { r, log, intents } = await buy([grant], itemId);
    assertSold(r, log, intents, itemId, label);
  }
});

test("decision 3 kept: a shorter pass is refused (a lower plan) — lib-m1 / lib-q1 under a 180-day grant, every shorter pass under the founder year", async () => {
  for (const itemId of ["lib-m1", "lib-q1"]) {
    const { r, log, intents } = await buy([freeGrant()], itemId);
    assertRefused(r, log, intents, itemId);
  }
  for (const itemId of ["lib-m1", "lib-q1", "lib-q2"]) {
    const { r, log, intents } = await buy([freeGrant({ source: "purchase", plan_ref: "lib-founder", ends_at: at(365) })], itemId);
    assertRefused(r, log, intents, `founder year: ${itemId}`);
  }
  // L-08: the founder's own year length is sold (it starts when the founder year ends)
  const { r, log, intents } = await buy([freeGrant({ source: "purchase", plan_ref: "lib-founder", ends_at: at(365) })], "lib-annual");
  assertSold(r, log, intents, "lib-annual", "founder year: lib-annual");
});

test("decision 3: an upgrade stays open — a longer pass than the granted one is sold at once", async () => {
  const cases: Array<[string, Grant, string]> = [
    ["admin lib-q2 → lib-annual", freeGrant(), "lib-annual"],
    ["invite 30 days → lib-q1", freeGrant({ source: "invite_code", plan_ref: "lib-invite", ends_at: at(30) }), "lib-q1"],
    ["colleague trial 14 days → lib-m1 (30)", freeGrant({ source: "colleague_invite", plan_ref: "lib-trial", ends_at: at(14) }), "lib-m1"],
  ];
  for (const [label, grant, itemId] of cases) {
    const { r, log, intents } = await buy([grant], itemId);
    assert.equal(r.status, 200, label);
    assert.equal(inserts(log).length, 1, label);
    assert.equal((inserts(log)[0].payload as { item_id: string }).item_id, itemId, label);
    assert.equal(intents.length, 1, label);
  }
});

// ── decision 1: the LAWYER30 free month ─────────────────────────────────────

test("L-08 (replaces decision 1): during the LAWYER30 month the same 30-day pass (lib-m1) is sold — it starts when the free month ends", async () => {
  const { r, log, intents } = await buy([lawyer30()], "lib-m1");
  assertSold(r, log, intents, "lib-m1", "lib-m1 on day 5");
});

test("decision 1: during the LAWYER30 month a LONGER pass (quarter, half-year, year) is sold at any time, before the last 7 days", async () => {
  for (const itemId of ["lib-q1", "lib-q2", "lib-annual"]) {
    const { r, log, intents } = await buy([lawyer30()], itemId);
    assert.equal(r.status, 200, itemId);
    assert.equal(inserts(log).length, 1, itemId);
    assert.equal(intents.length, 1, itemId);
  }
});

test("decision 1: the founder membership is sold during the LAWYER30 month (the library gate never reads it)", async () => {
  const { client: admin, log } = db({ grants: [lawyer30()] });
  const m = moyasar();
  const r = await startCheckoutWith(
    { admin, client: m.client, now: () => NOW, ranks: RANKS, onSale: true, reserveFounderSeat: async () => "reserved" },
    input({ itemId: "lawyer-founder-2026", billing: "once", founderConsent: { accepted: true, version: FOUNDER_TERMS_VERSION } }),
  );
  assert.equal(r.status, 200);
  assert.equal(inserts(log).length, 1);
  assert.equal((inserts(log)[0].payload as { kind: string }).kind, "membership");
  assert.equal(log.filter((q) => q.table === "library_access_grants").length, 0);
});

test("decision 1 kept: inside the last 7 days the free grant may be renewed with the same pass (stacked after it)", async () => {
  for (const daysLeft of [RENEWAL_WINDOW_DAYS, 3, 0.5]) {
    const { r, log } = await buy([freeGrant({ ends_at: at(daysLeft) })], "lib-q2");
    assert.equal(r.status, 200, `${daysLeft} days left`);
    assert.equal(inserts(log).length, 1);
  }
  // the LAWYER30 month on its day-23 follow-up (7 days left): the paid month may be bought
  const { r } = await buy([lawyer30({ starts_at: at(-23), ends_at: at(7) })], "lib-m1");
  assert.equal(r.status, 200);
});

test("L-08: the refusal says only a SHORTER pass is refused and what is open — the same length or longer now (stacked), or renewing in the last 7 days; no «same or longer» line when none is sold", async () => {
  const grant90 = freeGrant({ plan_ref: "lib-admin", ends_at: at(90) });
  const { r } = await buy([grant90], "lib-m1");
  const text = (r.body as { error: string }).error;
  assert.equal(text, alreadyEntitledLibraryAr(at(90), true));
  assert.match(text, /أقصر/);
  assert.match(text, /بالمدة نفسها أو أطول/);
  assert.doesNotMatch(text, /بالمدة نفسها أو أقصر/, "the old «same or shorter» sentence is gone");
  // the founder year: lib-annual (365) is on sale, so the line is said
  const founder = await buy([freeGrant({ source: "purchase", plan_ref: "lib-founder", ends_at: at(365) })], "lib-q2");
  assert.equal((founder.r.body as { error: string }).error, alreadyEntitledLibraryAr(at(365), true));
  // a 400-day admin grant: nothing as long is sold — only the renewal line
  const long = await buy([freeGrant({ plan_ref: "lib-admin", ends_at: at(400) })], "lib-annual");
  const longText = (long.r.body as { error: string }).error;
  assert.equal(longText, alreadyEntitledLibraryAr(at(400), false));
  assert.doesNotMatch(longText, /أطول/);
  assert.match(longText, /السبعة الأخيرة/);
});

// ── decision 2: a PAID pass renews early ────────────────────────────────────

test("decision 2: a PAID library pass with months left may be renewed early with the same, a shorter or a longer pass (stacking is deliberate)", async () => {
  const paid = freeGrant({ source: "purchase", plan_ref: "lib-q2", starts_at: at(-10), ends_at: at(170) });
  for (const itemId of ["lib-m1", "lib-q1", "lib-q2", "lib-annual"]) {
    const { r, log } = await buy([paid], itemId);
    assert.equal(r.status, 200, itemId);
    assert.equal(inserts(log).length, 1, itemId);
  }
});

test("revoked or ended free grants, and a free grant stacked after a paid one (not running yet), refuse nothing", async () => {
  const cases: Array<[string, Grant[]]> = [
    ["revoked free grant", [freeGrant({ revoked_at: at(-1) })]],
    ["ended free grant", [freeGrant({ starts_at: at(-200), ends_at: at(-20) })]],
  ];
  for (const [label, grants] of cases) {
    const { r, log } = await buy(grants, "lib-q2");
    assert.equal(r.status, 200, label);
    assert.equal(inserts(log).length, 1, label);
  }
});

test("review I1: a 30-day gift stacked after a paid annual pass does not block renewing it for months", async () => {
  const paid: Grant = { ...freeGrant({ source: "purchase", plan_ref: "lib-annual", starts_at: at(-30), ends_at: at(335) }), id: "g-paid" };
  const gift = freeGrant({ plan_ref: "lib-admin", starts_at: at(335), ends_at: at(365) });
  for (const itemId of ["lib-annual", "lib-q2", "lib-m1"]) {
    const { r, log } = await buy([paid, gift], itemId);
    assert.equal(r.status, 200, itemId);
    assert.equal(inserts(log).length, 1, itemId);
  }
  // a 90-day gift once it runs (the paid pass over): a shorter pass is refused, «until» its end;
  // L-08: the same 90 days are sold (stacked after it)
  const running = freeGrant({ plan_ref: "lib-admin", starts_at: at(-1), ends_at: at(89) });
  const { r, log, intents } = await buy([running], "lib-m1");
  assertRefused(r, log, intents, "running gift");
  const same = await buy([running], "lib-q1");
  assertSold(same.r, same.log, same.intents, "lib-q1", "running gift: the same 90 days");
});

test("a failed grant read is 503 (never a guess), nothing written; a missing table reads as no grant", async () => {
  {
    const { r, log, intents } = await buy([], "lib-q2");
    assert.equal(r.status, 200);
    assert.equal(inserts(log).length, 1);
    assert.equal(intents.length, 1);
  }
  {
    const { client: admin, log } = db({ grants: { code: "57014" } });
    const m = moyasar();
    const r = await startCheckoutWith({ admin, client: m.client, now: () => NOW }, input());
    assert.deepEqual(r, { status: 503, body: { error: CHECKOUT_FAILED_AR } });
    assert.equal(inserts(log).length, 0);
    assert.equal(m.intents.length, 0);
  }
  {
    const { client: admin } = db({ grants: { code: "42P01" } });
    const r = await startCheckoutWith({ admin, client: moyasar().client, now: () => NOW }, input());
    assert.equal(r.status, 200);
  }
});

test("a top-up is sold while a free library grant runs — the grants are never read", async () => {
  const { client: admin, log } = db({ userType: "individual", grants: [freeGrant()] });
  const m = moyasar();
  const r = await startCheckoutWith({ admin, client: m.client, now: () => NOW, ranks: RANKS }, input({ itemId: "topup-100", billing: "once" }));
  assert.equal(r.status, 200);
  assert.equal(inserts(log).length, 1);
  assert.equal(m.intents.length, 1);
  assert.equal(log.filter((q) => q.table === "library_access_grants").length, 0);
});

test("a plan (and the ERP + library bundle) passes 3a while a free library grant runs — the grants are never read", async () => {
  for (const itemId of ["lawyer-pro", "lawyer-bundle"]) {
    const { client: admin, log } = db({ grants: [lawyer30()] });
    const r = await startCheckoutWith({ admin, client: moyasar().client, now: () => NOW, ranks: RANKS }, input({ itemId, billing: "yearly" }));
    assert.equal(r.status, 200, itemId);
    assert.equal(inserts(log).length, 1, itemId);
    assert.ok(log.some((q) => q.table === "subscriptions" && q.op === "select"), "step 3a ran");
    assert.equal(log.filter((q) => q.table === "library_access_grants").length, 0, itemId);
  }
});

// ── plans ────────────────────────────────────────────────────────────────────

const couponRow = (over: Record<string, unknown> = {}) => ({
  id: "sub-coupon",
  plan_id: "lawyer-pro",
  tier: "pro",
  status: "active",
  started_at: at(0),
  current_period_start: at(0),
  current_period_end: at(365),
  metadata: { order_id: REDEMPTION, method: "coupon", coupon_redemption_id: REDEMPTION },
  ...over,
});
/** grant_plan_subscription's stamp on a paid row (20261025_10). */
const PAID_META = { order_id: "ord-paid", method: "moyasar", replaced_ids: [] };

async function buyPlan(subs: unknown[], itemId: string, billing: CheckoutInput["billing"]) {
  const { client: admin, log } = db({ subs });
  const m = moyasar();
  const r = await startCheckoutWith({ admin, client: m.client, now: () => NOW, ranks: RANKS }, input({ itemId, billing }));
  return { r, log, intents: m.intents };
}

test("D2: the plan a free-plan code granted (same plan, coupon row) → 409 already_entitled, any billing", async () => {
  for (const billing of ["quarterly", "semiannual", "yearly"] as const) {
    const { r, log, intents } = await buyPlan([couponRow()], "lawyer-pro", billing);
    assertRefused(r, log, intents, `lawyer-pro ${billing}`);
  }
});

test("decision 3: a plan the admin granted (grantEntitlement, admin subscriptions, an approved request) or a row with no payment behind it refuses the same plan", async () => {
  const metas: Array<[string, Record<string, unknown> | null]> = [
    ["admin_grant (grantEntitlement)", { method: "admin_grant", granted_by: "admin-1" }],
    ["admin_assignment (POST /admin/subscriptions)", { method: "admin_assignment", assigned_by: "admin-1" }],
    ["no metadata at all", null],
  ];
  for (const [label, metadata] of metas) {
    for (const billing of ["quarterly", "yearly"] as const) {
      const { r, log, intents } = await buyPlan([couponRow({ metadata })], "lawyer-pro", billing);
      assertRefused(r, log, intents, `${label} / ${billing}`);
    }
  }
});

test("decision 3 kept: an upgrade from a granted plan (a higher rank, or the bundle that adds the library) and its last 7 days stay open", async () => {
  {
    const lower = couponRow({ plan_id: "ind-ai", tier: "ai", metadata: { method: "admin_grant" } });
    const { r } = await buyPlan([lower], "lawyer-pro", "yearly");
    assert.equal(r.status, 200, "a higher rank (no credit: nothing was paid)");
  }
  {
    const { r } = await buyPlan([couponRow({ metadata: { method: "admin_grant" } })], "lawyer-bundle", "yearly");
    assert.equal(r.status, 200, "the bundle is not the plan held");
  }
  {
    const { r } = await buyPlan([couponRow({ metadata: { method: "admin_grant" }, current_period_end: at(5) })], "lawyer-pro", "yearly");
    assert.equal(r.status, 200, "renewal window");
  }
});

test("decision 2: a PAID plan renews early — the same plan, any billing, months before its end", async () => {
  for (const billing of ["quarterly", "semiannual", "yearly"] as const) {
    const { r, log } = await buyPlan([couponRow({ id: "sub-paid", metadata: PAID_META, current_period_end: at(300) })], "lawyer-pro", billing);
    assert.equal(r.status, 200, billing);
    assert.equal(inserts(log).length, 1, billing);
  }
  // an order id with no method (rows written before the stamp carried one) is a paid row too
  const { r } = await buyPlan([couponRow({ metadata: { order_id: "ord-paid" } })], "lawyer-pro", "yearly");
  assert.equal(r.status, 200);
});

test("review I1 (plans): a free plan row stacked after a paid plan does not block renewing the paid plan", async () => {
  const paid = couponRow({ id: "sub-paid", started_at: at(-100), current_period_start: at(-100), current_period_end: at(200), metadata: PAID_META });
  const gift = couponRow({ started_at: at(200), current_period_start: at(200), current_period_end: at(290), metadata: { method: "admin_grant" } });
  const { r, log } = await buyPlan([paid, gift], "lawyer-pro", "yearly");
  assert.equal(r.status, 200);
  assert.equal(inserts(log).length, 1);
});

// ── the pure rules ───────────────────────────────────────────────────────────

test("purchaseStanding — the one ordering: library passes by length, plans by rank, the same plan id is the same product", () => {
  const lib = (days: number) => ({ line: "library" as const, days });
  const plan = (planId: string, rank: number) => ({ line: "plan" as const, planId, rank });
  assert.equal(purchaseStanding(lib(90), lib(30)), "higher");
  assert.equal(purchaseStanding(lib(30), lib(30)), "same");
  assert.equal(purchaseStanding(lib(30), lib(180)), "lower");
  assert.equal(purchaseStanding(plan("lawyer-pro", 3), plan("ind-ai", 2)), "higher");
  assert.equal(purchaseStanding(plan("lawyer-pro", 3), plan("lawyer-pro", 3)), "same");
  assert.equal(purchaseStanding(plan("firm-basic", 5), plan("firm-enterprise", 6)), "lower");
  assert.equal(purchaseStanding(plan("lawyer-bundle", 3), plan("lawyer-pro", 3)), "unrelated", "same rank, another product");
  assert.equal(purchaseStanding(lib(365), plan("lawyer-pro", 3)), "unrelated");
  assert.equal(purchaseStanding(plan("lawyer-pro", 3), lib(30)), "unrelated");
  assert.equal(purchaseStanding(lib(Number.NaN), lib(30)), "unrelated", "an unreadable length is never an upgrade");
});

test("the catalogue defines «longer»: the library passes on sale ordered by days are ordered by listed price too", () => {
  const passes = Object.values(PAYABLE_ITEMS).filter((i) => i.kind === "library" && i.onSale && i.id !== LAWS_OFFER_ITEM_ID);
  assert.deepEqual(passes.map((p) => p.id).sort(), ["lib-annual", "lib-m1", "lib-q1", "lib-q2"]);
  const byDays = [...passes].sort((a, b) => (a.libraryDays ?? 0) - (b.libraryDays ?? 0)).map((p) => p.id);
  const byPrice = [...passes].sort((a, b) => (a.prices.once ?? 0) - (b.prices.once ?? 0)).map((p) => p.id);
  assert.deepEqual(byDays, ["lib-m1", "lib-q1", "lib-q2", "lib-annual"]);
  assert.deepEqual(byPrice, byDays, "a longer pass must cost more — a price change that breaks this changes what «longer» means");
  assert.equal(longerLibraryPassOnSale(30), true);
  assert.equal(longerLibraryPassOnSale(180), true);
  assert.equal(longerLibraryPassOnSale(365), false);
});

test("isGrantedLibraryRow: every source but a purchase, and the founder membership's year", () => {
  for (const source of ["admin", "request", "invite_code", "colleague_invite", "founder_campaign", "campaign_trial"]) {
    assert.equal(isGrantedLibraryRow({ source, plan_ref: "lib-admin" }), true, source);
  }
  assert.equal(isGrantedLibraryRow({ source: "purchase", plan_ref: "lib-q2" }), false);
  assert.equal(isGrantedLibraryRow({ source: "purchase", plan_ref: "lib-founder" }), true);
});

test("grantLengthDays: the grant's own window in whole days", () => {
  assert.equal(grantLengthDays(at(-5), at(25)), 30);
  assert.equal(grantLengthDays("2026-12-07T09:00:00Z", "2027-06-05T09:00:00Z"), 180);
  assert.equal(grantLengthDays(at(0), at(0.4)), 0);
  assert.equal(grantLengthDays("garbage", at(1)), null);
  assert.equal(grantLengthDays(at(2), at(1)), null);
});

test("freeLibraryHolds + libraryPurchaseBlockedBy: running granted grants past the window; refused when the pass is not longer", () => {
  assert.deepEqual(freeLibraryHolds([freeGrant()], NOW), [{ endsAt: at(180), days: 180 }]);
  assert.deepEqual(freeLibraryHolds([freeGrant({ ends_at: at(7) })], NOW), [], "exactly 7 days left: renewable");
  assert.equal(freeLibraryHolds([freeGrant({ ends_at: at(7.01) })], NOW).length, 1);
  assert.deepEqual(freeLibraryHolds([freeGrant({ source: "purchase" })], NOW), [], "paid");
  assert.deepEqual(freeLibraryHolds([freeGrant({ ends_at: "garbage" })], NOW), []);
  assert.deepEqual(freeLibraryHolds([freeGrant({ starts_at: at(20), ends_at: at(200) })], NOW), [], "stacked, not running yet");
  assert.deepEqual(freeLibraryHolds([freeGrant({ starts_at: "garbage", ends_at: at(200) })], NOW), []);
  assert.deepEqual(freeLibraryHolds([freeGrant({ revoked_at: at(-1) })], NOW), []);

  const holds = freeLibraryHolds([lawyer30()], NOW);
  assert.deepEqual(libraryPurchaseBlockedBy(holds, 30), { endsAt: at(25), days: 30 });
  assert.equal(libraryPurchaseBlockedBy(holds, 90), null);
  assert.equal(libraryPurchaseBlockedBy([], 30), null);
  // two holds: the one that refuses is the one at least as long; «until» its end
  const two = [{ endsAt: at(25), days: 30 }, { endsAt: at(100), days: 180 }];
  assert.deepEqual(libraryPurchaseBlockedBy(two, 90), { endsAt: at(100), days: 180 });
  assert.equal(libraryPurchaseBlockedBy(two, 365), null);
  assert.deepEqual(libraryPurchaseBlockedBy(holds, Number.NaN), { endsAt: at(25), days: 30 }, "an unknown length is refused, never guessed longer");
});

test("L-08 libraryPurchaseRefusedBy (checkout): only a SHORTER pass is refused; the same length and longer are sold; an unknown length is still refused", () => {
  const holds = freeLibraryHolds([lawyer30()], NOW);
  assert.equal(libraryPurchaseRefusedBy(holds, 30), null, "the same 30 days");
  assert.equal(libraryPurchaseRefusedBy(holds, 90), null);
  assert.equal(libraryPurchaseRefusedBy([], 30), null);
  const two = [{ endsAt: at(25), days: 30 }, { endsAt: at(100), days: 180 }];
  assert.deepEqual(libraryPurchaseRefusedBy(two, 90), { endsAt: at(100), days: 180 }, "shorter than the 180-day hold");
  assert.equal(libraryPurchaseRefusedBy(two, 180), null, "the same as the longest hold");
  assert.deepEqual(libraryPurchaseRefusedBy(holds, Number.NaN), { endsAt: at(25), days: 30 }, "never guessed long enough");
  // the supersede after a box activation keeps the older rule (same or shorter): an order
  // opened BEFORE the grant is closed, never paid into a duplicate (review I2 / D2)
  assert.deepEqual(libraryPurchaseBlockedBy(holds, 30), { endsAt: at(25), days: 30 });
});

test("L-08 libraryPassAtLeastOnSale: a pass at least as long as the grant is on sale (the refusal's «same or longer» line)", () => {
  assert.equal(libraryPassAtLeastOnSale(30), true);
  assert.equal(libraryPassAtLeastOnSale(365), true, "lib-annual");
  assert.equal(libraryPassAtLeastOnSale(366), false);
  assert.equal(libraryPassAtLeastOnSale(400), false);
});

test("isPaidPlanRow / grantedPlanHeld: a row is paid only when an order (not a coupon redemption) bought it", () => {
  assert.equal(isPaidPlanRow(couponRow({ metadata: PAID_META })), true);
  assert.equal(isPaidPlanRow(couponRow({ metadata: { order_id: "ord" } })), true);
  assert.equal(isPaidPlanRow(couponRow()), false, "coupon: order_id is the redemption id");
  assert.equal(isPaidPlanRow(couponRow({ metadata: { order_id: REDEMPTION, coupon_redemption_id: REDEMPTION } })), false);
  assert.equal(isPaidPlanRow(couponRow({ metadata: { method: "admin_grant" } })), false);
  assert.equal(isPaidPlanRow(couponRow({ metadata: null })), false);

  const pro = { id: "lawyer-pro", tier: "pro" };
  assert.equal(grantedPlanHeld([couponRow()], pro, RANKS, NOW)?.endsAt, at(365));
  assert.equal(grantedPlanHeld([couponRow({ metadata: { method: "admin_grant" } })], pro, RANKS, NOW)?.endsAt, at(365));
  assert.equal(grantedPlanHeld([couponRow({ current_period_end: at(7) })], pro, RANKS, NOW), null);
  assert.equal(grantedPlanHeld([couponRow({ plan_id: "ind-ai", tier: "ai" })], pro, RANKS, NOW), null, "a lower rank is an upgrade");
  assert.equal(grantedPlanHeld([couponRow({ metadata: PAID_META })], pro, RANKS, NOW), null, "paid");
  assert.equal(grantedPlanHeld([couponRow({ status: "cancelled" })], pro, RANKS, NOW), null);
  assert.equal(grantedPlanHeld([couponRow()], { id: "lawyer-bundle", tier: "pro" }, RANKS, NOW), null, "the bundle adds the library");
  assert.equal(grantedPlanHeld([couponRow({ started_at: at(200), current_period_start: at(200), current_period_end: at(290) })], pro, RANKS, NOW), null);
  assert.equal(grantedPlanHeld([couponRow({ current_period_end: null })], pro, RANKS, NOW), null, "open-ended: upgradeDecision answers it");
});
