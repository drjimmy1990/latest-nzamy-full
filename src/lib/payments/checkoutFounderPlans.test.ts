/**
 * checkoutFounderPlans.test.ts — release 30 track A (owner v9, 16 Dec 2026,
 * file 10 §2–3 / §5) through startCheckoutWith: the founder 15 % of a client
 * founder and a company founder (one discount, never two), and the checkout of
 * the two founder plans themselves.
 *
 * Run: node --test src/lib/payments/checkoutFounderPlans.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { PAYABLE_ITEMS } from "./catalog.ts";
import { checkoutItemNotes, couponFieldShown } from "./checkoutView.ts";
import { fakeDb, has, RANKS, type FakeHandler, type FakeQuery } from "./fakeDb.test-helper.ts";
import {
  AUDIENCE_REFUSED_AR,
  CHECKOUT_FAILED_AR,
  FOUNDER_ALREADY_MEMBER_AR,
  FOUNDER_CLOSED_AR,
  FOUNDER_FULL_AR,
  FOUNDER_NO_COUPON_AR,
  startCheckoutWith,
  type CheckoutDeps,
  type CheckoutInput,
} from "./checkoutCore.ts";
import { readTopupTerms } from "./annualTopupDiscount.ts";
import { FOUNDER_DISCOUNT_FAILED_AR } from "./founderDiscount.ts";
import { ALREADY_ENTITLED_CODE } from "./alreadyEntitled.ts";
import { UPGRADE_DOWNGRADE_AR } from "./upgradeProration.ts";
import { CHECKOUT_CAPTCHA_CODE } from "./checkoutCaptcha.ts";
import { FOUNDER_SEAT_HOLD_MS } from "./checkoutRules.ts";

const NOW = new Date("2027-01-05T08:00:00.000Z");
const USER = "00000000-0000-0000-0000-00000000u001";
const NEW_ORDER = "00000000-0000-0000-0000-0000000b0001";

function moyasar(ok = true) {
  const intents: Array<{ amountHalalas: number }> = [];
  const client = {
    async listPaymentsByOrder() {
      return { ok: true as const, data: [] };
    },
    async createIntent(i: { amountHalalas: number }) {
      intents.push(i);
      return ok
        ? { ok: true as const, data: { id: "pi_new", clientSecret: "cs", expiresAt: null } }
        : { ok: false as const, status: 500, type: "api_error" };
    },
    async cancelIntent(id: string) {
      return { ok: true as const, data: { id, status: "canceled" } };
    },
  } as unknown as CheckoutDeps["client"];
  return { client, intents };
}

/** A yearly ind-ai row a paid order bought (a paid ind-ai order, or a client founder order). */
const IND_AI = {
  id: "sub-ai", plan_id: "ind-ai", tier: "ai", status: "active", billing_cycle: "yearly",
  started_at: "2026-12-20T00:00:00.000Z", current_period_start: "2026-12-20T00:00:00.000Z", current_period_end: "2027-12-20T00:00:00.000Z",
  metadata: { order_id: "ord-ai", method: "moyasar" },
};
/** The live settings of 17 Dec 2026. */
const LIVE_SETTINGS: Record<string, unknown> = {
  founder_topup_discount_bps: 1500,
  annual_topup_discount_pct: { "ind-ai": { "topup-100": 5, "topup-250": 15 } },
  topup_bonus_pct: { "topup-250": 20, "topup-500": 40, "topup-1000": 50 },
  founder_bonus_rule: { mode: "higher_only" },
};
const seat = (campaign: string, over: Record<string, unknown> = {}) => ({
  id: "seat", campaign_id: campaign, status: "active",
  activated_at: "2026-12-20T00:00:00.000Z", ends_at: "2027-12-20T00:00:00.000Z", ...over,
});

const eq = (q: FakeQuery, col: string) =>
  (q.filters as Array<[string, string, unknown]>).find(([op, c]) => op === "eq" && c === col)?.[2];
const inList = (q: FakeQuery, col: string) =>
  (q.filters as Array<[string, string, unknown]>).find(([op, c]) => op === "in" && c === col)?.[2] as unknown[] | undefined;

interface DbOpts {
  subs?: Array<Record<string, unknown>>;
  seats?: Array<Record<string, unknown>>;
  seatsErr?: string;
  orders?: unknown[];
  settings?: Record<string, unknown>;
  sale?: unknown;
  saleErr?: string;
  coupon?: Record<string, unknown>;
}

function db(userType: string, opts: DbOpts = {}, over?: FakeHandler) {
  return fakeDb((q) => {
    const r = over?.(q);
    if (r) return r;
    if (q.table === "profiles") return { data: { user_type: userType } };
    if (q.table === "platform_settings") {
      const key = eq(q, "key") as string;
      const all = opts.settings ?? LIVE_SETTINGS;
      return Object.hasOwn(all, key) ? { data: { value: all[key] } } : { data: null };
    }
    if (q.table === "founder_seats") {
      if (opts.seatsErr) return { error: { code: opts.seatsErr } };
      const one = eq(q, "campaign_id");
      const many = inList(q, "campaign_id");
      const status = eq(q, "status");
      return {
        data: (opts.seats ?? []).filter(
          (s) => (one === undefined || s.campaign_id === one) && (!many || many.includes(s.campaign_id)) && (status === undefined || s.status === status),
        ),
      };
    }
    if (q.table === "subscriptions") {
      const cycle = eq(q, "billing_cycle");
      const plans = inList(q, "plan_id");
      return { data: (opts.subs ?? []).filter((s) => (cycle === undefined || s.billing_cycle === cycle) && (!plans || plans.includes(s.plan_id))) };
    }
    if (q.table === "founder_plan_seats") return opts.saleErr ? { error: { code: opts.saleErr } } : { data: opts.sale ?? [] };
    if (q.table === "coupons") return { data: opts.coupon ?? null };
    if (q.table === "coupon_usage") return { data: [] };
    if (q.table === "payment_orders" && q.op === "select" && has(q, "in", "id")) return { data: opts.orders ?? [] };
    if (q.table === "payment_orders" && q.op === "select") return { data: [] };
    if (q.table === "payment_orders" && q.op === "insert") return { data: { id: NEW_ORDER } };
    if (q.table === "payment_orders" && q.op === "update") return { data: [{ id: NEW_ORDER }] };
    return { data: null };
  });
}

const input = (over: Partial<CheckoutInput> = {}): CheckoutInput => ({
  vatPercent: 15,
  user: { id: USER, email: "buyer@example.test" },
  itemId: "topup-250",
  billing: "once",
  origin: "https://nezamy.sa",
  publishableKey: "pk_test_x",
  ...over,
});

type Order = { kind: string; item_id: string; billing: string; net_halalas: number; total_halalas: number; metadata: Record<string, unknown> };
const inserted = (log: FakeQuery[]) => log.find((q) => q.table === "payment_orders" && q.op === "insert")?.payload as Order | undefined;
const cancelled = (log: FakeQuery[]) =>
  log.filter((q) => q.table === "payment_orders" && q.op === "update" && (q.payload as { status?: string }).status === "cancelled");
/** The price reductions an order froze: at most ONE of these may be there. */
const reductions = (o: Order) => ["founder_discount", "annual_discount", "coupon", "launch"].filter((k) => k in o.metadata);

// ── the 15 %: once, whatever else runs ──────────────────────────────────────

test("a client founder buying topup-250 pays 15 % less ONCE, not 30 %; topup-100 gets the founder's 15 % instead of the subscriber's 5 %", async () => {
  for (const [pack, net, points, bonus, kept] of [
    // a tie between the two 15 % goes to the subscriber's discount, which keeps the bonus points
    ["topup-250", 21250, 300, 50, "annual_discount"],
    ["topup-100", 8500, 100, 0, "founder_discount"],
  ] as const) {
    const { client: admin, log } = db("individual", { subs: [IND_AI], seats: [seat("client-founder-2026")] });
    const m = moyasar();
    const r = await startCheckoutWith({ admin, client: m.client, now: () => NOW, ranks: RANKS }, input({ itemId: pack }));
    assert.equal(r.status, 200, pack);
    const o = inserted(log)!;
    assert.equal(o.net_halalas, net, `${pack}: the net before VAT`);
    assert.equal(o.total_halalas, net + Math.round(net * 0.15), `${pack}: VAT on the reduced net`);
    assert.equal(m.intents[0].amountHalalas, o.total_halalas, `${pack}: what Moyasar charges`);
    assert.deepEqual(reductions(o), [kept], `${pack}: exactly one reduction is frozen in the order`);
    assert.deepEqual([(o.metadata.topup as { points: number }).points, (o.metadata.topup as { bonus_points: number }).bonus_points], [points, bonus], pack);
  }
});

test("without the seat the subscriber's own terms are unchanged (5 % on topup-100)", async () => {
  const { client: admin, log } = db("individual", { subs: [IND_AI] });
  await startCheckoutWith({ admin, client: moyasar().client, now: () => NOW, ranks: RANKS }, input({ itemId: "topup-100" }));
  assert.equal(inserted(log)!.net_halalas, 9500);
  assert.deepEqual(reductions(inserted(log)!), ["annual_discount"]);
});

test("a company founder (owner v10, R30 Q6): 15 % off a point pack AND its bonus points", async () => {
  const seats = [seat("business-founder-2026")];
  const plain = db("corporate", { seats, settings: { ...LIVE_SETTINGS, topup_bonus_pct: {} } });
  await startCheckoutWith({ admin: plain.client, client: moyasar().client, now: () => NOW, ranks: RANKS }, input({ itemId: "topup-500" }));
  assert.equal(inserted(plain.log)!.net_halalas, 42500);
  assert.deepEqual(reductions(inserted(plain.log)!), ["founder_discount"]);

  const live = db("corporate", { seats });
  await startCheckoutWith({ admin: live.client, client: moyasar().client, now: () => NOW, ranks: RANKS }, input({ itemId: "topup-500" }));
  assert.equal(inserted(live.log)!.net_halalas, 42500);
  assert.equal(inserted(live.log)!.total_halalas, 48875, "VAT on the reduced net");
  assert.deepEqual(reductions(inserted(live.log)!), ["founder_discount"], "one price reduction, whatever else he holds");
  assert.deepEqual(inserted(live.log)!.metadata.topup, { base_points: 500, bonus_pct: 40, bonus_points: 200, points: 700 });

  // a company founder who also bought the yearly library (10 %): the larger one, 15 %, not 25 %
  const pass = { starts_at: "2026-12-20T00:00:00.000Z", ends_at: "2027-12-20T00:00:00.000Z" };
  const settings = { ...LIVE_SETTINGS, annual_topup_discount_pct: { "lib-annual": { "topup-500": 10 } } };
  const both = db("corporate", { seats, settings }, (q) => (q.table === "library_access_grants" && has(q, "eq", "source", "purchase") ? { data: [pass] } : undefined));
  await startCheckoutWith({ admin: both.client, client: moyasar().client, now: () => NOW, ranks: RANKS }, input({ itemId: "topup-500" }));
  assert.equal(inserted(both.log)!.net_halalas, 42500);
  assert.deepEqual(reductions(inserted(both.log)!), ["founder_discount"]);
});

test("R30 Q6 is the company founder's alone: the client founder, the advocate founder and a company whose status ended do not get the 15 % with the bonus", async () => {
  const run = async (who: string, itemId: string, opts: DbOpts, at = NOW) => {
    const { client: admin, log } = db(who, opts);
    const r = await startCheckoutWith({ admin, client: moyasar().client, now: () => at, ranks: RANKS }, input({ itemId }));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const o = inserted(log)!;
    return [o.net_halalas, (o.metadata.topup as { points: number }).points, reductions(o)];
  };
  // the live rule (higher_only): the bonus is worth more than the 15 %, so the price is the listed one
  assert.deepEqual(await run("individual", "topup-250", { seats: [seat("client-founder-2026")] }), [25000, 300, []]);
  assert.deepEqual(await run("lawyer", "topup-500", { seats: [seat("founder-2026")] }), [50000, 700, []]);
  for (const over of [{ status: "lapsed" }, { status: "revoked" }, { status: "reserved" }, { ends_at: null }]) {
    assert.deepEqual(await run("corporate", "topup-500", { seats: [seat("business-founder-2026", over)] }), [50000, 700, []], JSON.stringify(over));
  }
  assert.deepEqual(await run("corporate", "topup-500", { seats: [seat("business-founder-2026")] }, new Date("2027-12-27T00:00:00Z")), [50000, 700, []], "after the 7 days of grace");
  assert.deepEqual(await run("corporate", "topup-500", {}), [50000, 700, []], "a company without the plan");
  // the admin's global switch still rules the two others
  const settings = { ...LIVE_SETTINGS, founder_bonus_rule: { mode: "both" } };
  assert.deepEqual(await run("lawyer", "topup-500", { seats: [seat("founder-2026")], settings }), [42500, 700, ["founder_discount"]]);
});

test("the founder's campaign cannot be read while his discount is weighed: «failed», never a guess", async () => {
  const { client: admin } = db("corporate", { seatsErr: "XX000" });
  assert.equal(await readTopupTerms(admin, { userId: USER, packId: "topup-500", netHalalas: 50000, points: 500, founderHalalas: 7500, now: NOW }), "failed");
});

const COUPON = (pct: number) => ({
  id: "00000000-0000-0000-0000-0000000c0050", code: "OFFER", active: true, discount_type: "percentage", discount_value: pct,
  max_discount_pct: pct, min_order_amount: 0, used_count: 0, max_uses: null, excluded_kinds: [], eligible_user_types: [], metadata: { allowed_items: ["lib-annual"] },
});

test("acceptance 5: a public offer above 15 % wins alone; one below it loses alone — always before VAT", async () => {
  for (const [pct, net, kept] of [
    [25, 524250, "coupon"],
    [10, 594150, "founder_discount"],
  ] as const) {
    const { client: admin, log } = db("corporate", { seats: [seat("business-founder-2026")], coupon: COUPON(pct) });
    const r = await startCheckoutWith(
      { admin, client: moyasar().client, now: () => NOW, ranks: RANKS },
      input({ itemId: "lib-annual", couponCode: "OFFER" }),
    );
    assert.equal(r.status, 200, `${pct}%: ${JSON.stringify(r.body)}`);
    assert.equal(inserted(log)!.net_halalas, net, `${pct}%`);
    assert.deepEqual(reductions(inserted(log)!), [kept], `${pct}%`);
  }
});

test("the 15 % is for extra services, not for the yearly plan itself: a client founder renews ind-ai at its price", async () => {
  // 3 days before the end of the plan: the renewal is sold
  const now = new Date("2027-12-17T08:00:00.000Z");
  const { client: admin, log } = db("individual", { subs: [IND_AI], seats: [seat("client-founder-2026")] });
  const r = await startCheckoutWith({ admin, client: moyasar().client, now: () => now, ranks: RANKS }, input({ itemId: "ind-ai", billing: "yearly" }));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(inserted(log)!.net_halalas, 36500);
  assert.deepEqual(reductions(inserted(log)!), []);
});

test("the status ends with the plan: the discount runs to 7 days after the seat's end, and never for a seat that is not active", async () => {
  const cases: Array<[string, Record<string, unknown>, string, boolean]> = [
    ["inside the year", {}, "2027-06-01T00:00:00Z", true],
    ["inside the 7 days of grace", {}, "2027-12-26T23:59:59Z", true],
    ["after the grace", {}, "2027-12-27T00:00:00Z", false],
    ["renewed to 2028", { ends_at: "2028-12-20T00:00:00.000Z" }, "2028-06-01T00:00:00Z", true],
    ["no end date on the seat", { ends_at: null }, "2027-06-01T00:00:00Z", false],
    ["lapsed", { status: "lapsed" }, "2027-06-01T00:00:00Z", false],
    ["refunded", { status: "revoked" }, "2027-06-01T00:00:00Z", false],
    ["only reserved", { status: "reserved" }, "2027-06-01T00:00:00Z", false],
  ];
  for (const [what, over, at, due] of cases) {
    const { client: admin, log } = db("individual", { seats: [seat("client-founder-2026", over)] });
    await startCheckoutWith({ admin, client: moyasar().client, now: () => new Date(at), ranks: RANKS }, input({ itemId: "topup-100" }));
    assert.equal(inserted(log)!.net_halalas, due ? 8500 : 10000, what);
  }
});

test("an unreadable seat is 503, never the full price to a founder; a lawyer founder's terms are unchanged", async () => {
  const broken = db("individual", { seatsErr: "XX000" });
  const r = await startCheckoutWith({ admin: broken.client, client: moyasar().client, now: () => NOW, ranks: RANKS }, input({ itemId: "topup-100" }));
  assert.deepEqual(r, { status: 503, body: { error: FOUNDER_DISCOUNT_FAILED_AR } });
  assert.equal(inserted(broken.log), undefined);

  for (const [itemId, billing, net] of [["topup-500", "once", 42500], ["lawyer-pro", "yearly", 339150], ["lib-q1", "once", 169150]] as const) {
    const { client: admin, log } = db("lawyer", { seats: [seat("founder-2026")], settings: { founder_topup_discount_bps: 1500 } });
    await startCheckoutWith({ admin, client: moyasar().client, now: () => NOW, ranks: RANKS }, input({ itemId, billing }));
    assert.equal(inserted(log)!.net_halalas, net, itemId);
    assert.deepEqual(reductions(inserted(log)!), ["founder_discount"], itemId);
  }
});

// ── buying a founder plan: a seat or no sale ────────────────────────────────

const CLIENT_INPUT = { itemId: "client-founder-2026", billing: "yearly" } as const;
const BUSINESS_INPUT = { itemId: "business-founder-2026", billing: "yearly" } as const;
const sale = (id: string, over: Record<string, unknown> = {}) => [
  { campaign_id: id, state: "open", capacity: 496, active: 3, reserved: 1, seats_left: 492, starts_on: "2026-12-17", ends_on: "2027-01-25", ...over },
];

/** A founder-plan checkout with the seat RPC answering `answer` (or throwing). */
async function buy(
  who: string,
  what: Partial<CheckoutInput>,
  opts: DbOpts & { answer?: string | Error; human?: boolean; intentOk?: boolean; over?: FakeHandler } = {},
) {
  const { client: admin, log } = db(who, opts, opts.over);
  const m = moyasar(opts.intentOk ?? true);
  const reserved: Array<[string, string]> = [];
  const released: string[] = [];
  const reply = await startCheckoutWith(
    {
      admin,
      client: m.client,
      now: () => NOW,
      ranks: RANKS,
      verifyHuman: async () => opts.human ?? true,
      reserveFounderSeat: async (u, o) => {
        reserved.push([u, o]);
        if (opts.answer instanceof Error) throw opts.answer;
        return opts.answer ?? "reserved";
      },
      releaseFounderSeat: async (o) => {
        released.push(o);
      },
    },
    input(what),
  );
  return { reply, log, intents: m.intents, reserved, released };
}

test("acceptance 2: an individual buys the client founder plan at 340.40, with a seat reserved before the payment opens", async () => {
  const r = await buy("individual", CLIENT_INPUT, { sale: sale("client-founder-2026") });
  assert.equal(r.reply.status, 200, JSON.stringify(r.reply.body));
  const o = inserted(r.log)!;
  assert.deepEqual([o.kind, o.item_id, o.billing, o.net_halalas, o.total_halalas], ["plan", "client-founder-2026", "yearly", 29600, 34040]);
  assert.deepEqual(reductions(o), [], "its price is the one reduction: nothing else is added");
  assert.deepEqual(r.reserved, [[USER, NEW_ORDER]]);
  assert.equal(r.intents[0].amountHalalas, 34040);
  if (r.reply.status === 200) assert.equal(r.reply.body.saveCard, false, "the card is not kept: the price is for the first year");
  // review H1: the form learns how long the seat is held, so it renews the hold before it can end
  if (r.reply.status === 200) assert.equal(r.reply.body.seatHoldMs, FOUNDER_SEAT_HOLD_MS);
});

test("a company buys the company founder plan at 24,260.40", async () => {
  const r = await buy("corporate", BUSINESS_INPUT, { sale: sale("business-founder-2026", { capacity: 9, seats_left: 6 }) });
  assert.equal(r.reply.status, 200, JSON.stringify(r.reply.body));
  const o = inserted(r.log)!;
  assert.deepEqual([o.kind, o.item_id, o.net_halalas, o.total_halalas], ["plan", "business-founder-2026", 2109600, 2426040]);
});

test("only its own account type may buy each: refused before any order", async () => {
  for (const [who, what] of [
    ["corporate", CLIENT_INPUT], ["lawyer", CLIENT_INPUT], ["firm", CLIENT_INPUT], ["provider", CLIENT_INPUT],
    ["individual", BUSINESS_INPUT], ["firm", BUSINESS_INPUT], ["lawyer", BUSINESS_INPUT], ["micro", BUSINESS_INPUT],
  ] as const) {
    const r = await buy(who, what, { sale: [...sale("client-founder-2026"), ...sale("business-founder-2026")] });
    assert.deepEqual(r.reply, { status: 403, body: { error: AUDIENCE_REFUSED_AR } }, `${who} ${what.itemId}`);
    assert.equal(inserted(r.log), undefined);
    assert.equal(r.reserved.length, 0);
  }
});

test("acceptance 6: no sale before it opens, after it ends, while paused — or before the database knows the campaign (never a 500)", async () => {
  const cases: Array<[string, DbOpts]> = [
    ["not open yet", { sale: sale("client-founder-2026", { state: "pre" }) }],
    ["ended", { sale: sale("client-founder-2026", { state: "ended" }) }],
    ["paused", { sale: sale("client-founder-2026", { state: "paused" }) }],
    ["closed (no campaign setting)", { sale: sale("client-founder-2026", { state: "closed" }) }],
    ["the answer names another campaign only", { sale: sale("business-founder-2026") }],
    ["the function does not exist yet", { saleErr: "PGRST202" }],
    ["the function does not exist yet (Postgres)", { saleErr: "42883" }],
  ];
  for (const [what, opts] of cases) {
    const r = await buy("individual", CLIENT_INPUT, opts);
    assert.deepEqual(r.reply, { status: 410, body: { error: FOUNDER_CLOSED_AR } }, what);
    assert.equal(inserted(r.log), undefined, `${what}: no order`);
    assert.equal(r.intents.length, 0, `${what}: no payment`);
  }
  const broken = await buy("individual", CLIENT_INPUT, { saleErr: "XX000" });
  assert.deepEqual(broken.reply, { status: 503, body: { error: CHECKOUT_FAILED_AR } });
  assert.equal(inserted(broken.log), undefined);
});

test("the seat decides, not the page: a refused or failed reservation closes the order and opens no payment", async () => {
  for (const [answer, status, error] of [
    ["full", 409, FOUNDER_FULL_AR],
    ["closed", 410, FOUNDER_CLOSED_AR],
    ["paused", 410, FOUNDER_CLOSED_AR],
    ["already_member", 409, FOUNDER_ALREADY_MEMBER_AR],
    ["not_eligible", 403, AUDIENCE_REFUSED_AR],
    ["something new", 503, CHECKOUT_FAILED_AR],
  ] as const) {
    const r = await buy("individual", CLIENT_INPUT, { sale: sale("client-founder-2026"), answer });
    assert.deepEqual(r.reply, { status, body: { error } }, answer);
    assert.equal(cancelled(r.log).length, 1, `${answer}: the order is closed`);
    assert.equal(r.intents.length, 0, `${answer}: no payment`);
    assert.deepEqual(r.released, [], `${answer}: nothing was reserved`);
  }
  const threw = await buy("individual", CLIENT_INPUT, { sale: sale("client-founder-2026"), answer: new Error("22023") });
  assert.deepEqual(threw.reply, { status: 503, body: { error: CHECKOUT_FAILED_AR } });
  assert.equal(cancelled(threw.log).length, 1);
  assert.deepEqual(threw.released, [NEW_ORDER], "a reservation that may have landed is freed");
  assert.equal(threw.intents.length, 0);
});

test("a full campaign still asks the database: the buyer may be holding the last seat himself", async () => {
  const r = await buy("individual", CLIENT_INPUT, { sale: sale("client-founder-2026", { state: "full", seats_left: 0 }) });
  assert.equal(r.reply.status, 200);
  assert.equal(r.reserved.length, 1);
});

test("the payment provider refuses: the order is closed and the seat is free again", async () => {
  const r = await buy("individual", CLIENT_INPUT, { sale: sale("client-founder-2026"), intentOk: false });
  assert.equal(r.reply.status, 503);
  assert.equal(cancelled(r.log).length, 1);
  assert.deepEqual(r.released, [NEW_ORDER]);
});

test("no code and no robot on a founder plan: refused before anything is read", async () => {
  const code = await buy("individual", { ...CLIENT_INPUT, couponCode: "OFFER" }, { sale: sale("client-founder-2026"), coupon: COUPON(25) });
  assert.deepEqual(code.reply, { status: 400, body: { error: FOUNDER_NO_COUPON_AR } });
  assert.equal(code.log.length, 0);
  const robot = await buy("individual", CLIENT_INPUT, { sale: sale("client-founder-2026"), human: false });
  assert.equal(robot.reply.status, 403);
  assert.equal((robot.reply.body as { code?: string }).code, CHECKOUT_CAPTCHA_CODE);
  assert.equal(robot.log.length, 0);
});

test("an active plan is never lost or given twice", async () => {
  // a paid ind-ai that runs: the founder year is sold at its own price, no credit, and starts after it (the grant stacks)
  const paid = await buy("individual", CLIENT_INPUT, {
    sale: sale("client-founder-2026"),
    subs: [IND_AI],
    orders: [{ id: "ord-ai", user_id: USER, kind: "plan", item_id: "ind-ai", status: "paid", live: true, net_halalas: 36500, metadata: {} }],
  });
  assert.equal(paid.reply.status, 200, JSON.stringify(paid.reply.body));
  assert.equal(inserted(paid.log)!.net_halalas, 29600);
  assert.equal(paid.reply.status === 200 && paid.reply.body.seatHoldMs, FOUNDER_SEAT_HOLD_MS);
  assert.equal("proration" in inserted(paid.log)!.metadata, false);

  // the same plan given free (a code, the admin): what an ind-ai buyer is told today
  const free = await buy("individual", CLIENT_INPUT, {
    sale: sale("client-founder-2026"),
    subs: [{ ...IND_AI, metadata: { source: "admin_grant" } }],
  });
  assert.equal(free.reply.status, 409);
  assert.equal((free.reply.body as { code?: string }).code, ALREADY_ENTITLED_CODE);
  assert.equal(inserted(free.log), undefined);

  // a company on a higher plan: refused before any order
  const higher = await buy("corporate", BUSINESS_INPUT, {
    sale: sale("business-founder-2026", { capacity: 9, seats_left: 9 }),
    subs: [{ ...IND_AI, plan_id: "corporate-corp", tier: "corp" }],
  });
  assert.deepEqual(higher.reply, { status: 409, body: { error: UPGRADE_DOWNGRADE_AR } });
});

// ── the /checkout screen ────────────────────────────────────────────────────

test("/checkout: what each founder plan gives, no code box, the Turnstile check, and a closed sale said before any form", () => {
  for (const id of ["client-founder-2026", "business-founder-2026"]) {
    const item = PAYABLE_ITEMS[id];
    assert.equal(couponFieldShown(item, true), false, id);
    const notes = checkoutItemNotes(item, { billing: "yearly" }).join("\n");
    assert.match(notes, /١٥٪ قبل الضريبة/, id);
    assert.match(notes, /الأقل سعراً وحده/, `${id}: never two discounts`);
    assert.match(notes, /للسنة الأولى/, `${id}: the price is not promised for a renewal`);
    assert.doesNotMatch(notes, /تأمين|تغطية|تعويض|ربعي|مدى الحياة/, id);
  }
  assert.match(checkoutItemNotes(PAYABLE_ITEMS["client-founder-2026"], { billing: "yearly" }).join("\n"), /٦٠ سؤالاً و٥ عقود مبسّطة \(قيد التفعيل\)/);
  assert.match(checkoutItemNotes(PAYABLE_ITEMS["business-founder-2026"], { billing: "yearly" }).join("\n"), /الاحترافية/);

  const page = readFileSync(new URL("../../app/checkout/page.tsx", import.meta.url), "utf8");
  assert.match(page, /captchaRequired=\{item\.kind === "membership" \|\| isFounderPlan\(item\)\}/);
  const saleGate = page.indexOf("readFounderPlanSeats(");
  assert.ok(saleGate > page.indexOf("if (!user) redirect(") && saleGate < page.indexOf("<MoyasarCheckout"), "the sale is read for a signed-in buyer, before the form");
});
