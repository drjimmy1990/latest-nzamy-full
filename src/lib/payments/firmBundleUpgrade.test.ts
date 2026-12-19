/**
 * firmBundleUpgrade.test.ts — owner v10, 19 Dec 2026 (R30 Q10, row 5.11): a
 * firm on a PLAIN office plan that buys the bundle of that same plan starts
 * the bundle the day it pays, with the unused part of the plain plan off the
 * price — as the move to the fifteen-user bundle already did. The checkout
 * decides and freezes the credit; the fulfilment follows the order. Every
 * other purchase on the same plan (a renewal, bundle → plain, a granted plan)
 * still waits for the running one to end, with no credit.
 *
 * Run: node --test src/lib/payments/firmBundleUpgrade.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { fakeDb, has, RANKS, type FakeQuery } from "./fakeDb.test-helper.ts";
import { paymentResultView } from "./resultView.ts";
import { startCheckoutWith, type CheckoutDeps, type CheckoutInput } from "./checkoutCore.ts";
import { grantPurchase, type GrantLibraryFn } from "./grantPurchase.ts";
import { validateCouponWith } from "./couponServer.ts";
import { billingDateAr } from "./billingView.ts";
import { at, firmWorld } from "./firmWorld.test-helper.ts";
import {
  samePlanCreditedIds,
  upgradeDecision,
  creditAtPrice,
  upgradeStartsTodayAr,
  upgradeWaitsLineAr,
  UPGRADE_FAILED_AR,
  UPGRADE_NO_COUPON_AR,
  UPGRADE_PENDING_AR,
  type HeldPlanRow,
  type SourceOrderRow,
} from "./upgradeProration.ts";

const DAY = 86_400_000;
const USER = "00000000-0000-0000-0000-00000000b0b1";
const FIRM = "00000000-0000-0000-0000-00000000e001";
const NEW_ORDER = "00000000-0000-0000-0000-00000000b0c1";
const START = Date.parse("2026-01-01T00:00:00.000Z");
const END = Date.parse("2027-01-01T00:00:00.000Z"); // 365 days
const NOW = new Date(START + 182.5 * DAY); // 183 started days left
const iso = (ms: number) => new Date(ms).toISOString();

const row = (over: Partial<HeldPlanRow> = {}): HeldPlanRow => ({
  id: "sub-1", plan_id: "firm-basic", tier: "corp", status: "active",
  started_at: iso(START), current_period_start: iso(START), current_period_end: iso(END),
  metadata: { order_id: "ord-1", method: "moyasar", replaced_ids: [] }, ...over,
});
const order = (over: Partial<SourceOrderRow> = {}): SourceOrderRow => ({
  id: "ord-1", user_id: USER, kind: "plan", item_id: "firm-basic", billing: "yearly",
  status: "paid", live: true, net_halalas: 841500, metadata: {}, ...over,
});
const decide = (rows: HeldPlanRow[], orders: SourceOrderRow[], over: { itemId?: string | null; tier?: string; now?: Date; earlier?: HeldPlanRow[] } = {}) =>
  upgradeDecision({
    userId: USER, tier: over.tier ?? "corp", itemId: over.itemId === undefined ? "firm-bundle-5" : over.itemId,
    now: over.now ?? NOW, ranks: RANKS, rows,
    orders: new Map(orders.map((o) => [o.id, o])),
    earlier: new Map((over.earlier ?? []).map((r) => [r.id, r])),
  });

// ── the decision ────────────────────────────────────────────────────────────

test("plain firm-basic → firm-bundle-5: the unused days of what was paid are credited, never more than was paid", () => {
  // 841,500 × 183 / 365 = 421,902.7… → 421,902
  const d = decide([row()], [order()]);
  assert.equal(d.kind, "credit");
  if (d.kind !== "credit") return;
  assert.equal(d.creditHalalas, 421902);
  assert.equal(d.key, "sub-1");
  assert.equal(d.parts[0].samePlan, true);
  // the day it was bought: the whole payment, and not one halala above it
  const same = decide([row()], [order()], { now: new Date(START + 3_600_000) });
  assert.equal(same.kind === "credit" ? same.creditHalalas : -1, 841500);
  // firm-enterprise → firm-bundle-15 is the same move
  const big = decide([row({ plan_id: "firm-enterprise", tier: "enterprise" })], [order({ item_id: "firm-enterprise", net_halalas: 1266500 })], { itemId: "firm-bundle-15", tier: "enterprise" });
  assert.equal(big.kind === "credit" ? big.creditHalalas : -1, Math.floor((1266500 * 183) / 365));
});

test("who must NOT get it: a bundle renewed, bundle → plain, a plain renewal, another family, an unnamed item", () => {
  const bundleOrder = order({ item_id: "firm-bundle-5", net_halalas: 1249500 });
  assert.deepEqual(decide([row()], [bundleOrder]), { kind: "none" }, "the same bundle again is a renewal");
  assert.deepEqual(decide([row()], [{ ...bundleOrder, live: false }]), { kind: "none" }, "a test-mode bundle is still a bundle");
  assert.deepEqual(decide([row()], [bundleOrder], { itemId: "firm-basic" }), { kind: "none" }, "bundle → plain waits for its end");
  assert.deepEqual(decide([row()], [order()], { itemId: "firm-basic" }), { kind: "none" }, "a plain renewal stacks");
  assert.deepEqual(decide([row()], [order()], { itemId: null }), { kind: "none" });
  const pro = row({ plan_id: "lawyer-pro", tier: "pro" });
  assert.deepEqual(decide([pro], [order({ item_id: "lawyer-pro", net_halalas: 399000 })], { itemId: "lawyer-bundle", tier: "pro" }), { kind: "none" }, "the lawyer bundle is not in this rule");
});

test("no credit without a live paid order of this firm for that very plan: the bundle then waits, as before", () => {
  for (const o of [
    order({ status: "refunded" }), order({ live: false }), order({ live: null }), order({ user_id: "someone-else" }),
    order({ metadata: { already_entitled: true } }), order({ net_halalas: 0 }), order({ kind: "seats" }),
    order({ item_id: "firm-enterprise" }), order({ item_id: null }),
  ]) assert.deepEqual(decide([row()], [o]), { kind: "none" }, JSON.stringify(o));
  // granted by the team, a code or an invitation: nothing was paid
  assert.deepEqual(decide([row({ metadata: {} })], [order()]), { kind: "none" });
  assert.deepEqual(decide([row({ metadata: { order_id: "redemption-1", method: "coupon" } })], [order()]), { kind: "none" });
  // unusable dates: no days can be counted
  assert.deepEqual(decide([row({ current_period_start: null, started_at: null })], [order()]), { kind: "none" });
});

test("a plain plan renewed early: what is left of the running period AND the paid next one, each once", () => {
  const next = row({
    id: "sub-2", started_at: iso(START + 100 * DAY), current_period_start: iso(END), current_period_end: iso(END + 365 * DAY),
    metadata: { order_id: "ord-2", method: "moyasar", replaced_ids: ["sub-1"] },
  });
  const first = row({ status: "cancelled" });
  const orders = [order(), order({ id: "ord-2", net_halalas: 990000 })];
  const d = decide([next], orders, { earlier: [first] });
  assert.equal(d.kind, "credit");
  if (d.kind !== "credit") return;
  assert.equal(d.creditHalalas, 421902 + 990000);
  assert.equal(d.key, "sub-2", "the running row alone: every upgrade from it shares one key (one credit at a time)");
  assert.deepEqual(d.parts.map((p) => [p.subscriptionId, p.remainingDays]), [["sub-1", 183], ["sub-2", 365]]);
  // the first period over: the next one alone (its started days are not credited)
  const later = decide([next], orders, { earlier: [first], now: new Date(END + 10 * DAY) });
  assert.equal(later.kind === "credit" ? later.key : "", "sub-2");
  assert.equal(later.kind === "credit" ? later.creditHalalas : -1, Math.floor((990000 * 355) / 365));
  // the period running now is a bundle, a gift, or cannot be found: the new bundle waits, nothing is lost
  assert.deepEqual(decide([next], [order({ item_id: "firm-bundle-5" }), orders[1]], { earlier: [first] }), { kind: "none" });
  assert.deepEqual(decide([next], orders, { earlier: [row({ status: "cancelled", metadata: {} })] }), { kind: "none" });
  assert.deepEqual(decide([next], orders), { kind: "none" });
});

test("the move to the fifteen-user bundle is unchanged: the lower plan credited, no same-plan mark", () => {
  const d = decide([row()], [order()], { itemId: "firm-bundle-15", tier: "enterprise" });
  assert.equal(d.kind === "credit" ? d.creditHalalas : -1, 421902);
  assert.equal(d.kind === "credit" ? "samePlan" in d.parts[0] : true, false);
});

// ── the checkout ────────────────────────────────────────────────────────────

interface World {
  subs: HeldPlanRow[];
  orders: SourceOrderRow[];
  earlierErr?: boolean;
  /** Open orders that already credit a plan: their proration key → the row. */
  openByKey?: Record<string, { created_at: string; moyasar_payment_id?: string | null }>;
  openErr?: boolean;
}

function checkoutDb(w: World) {
  return fakeDb((q) => {
    if (q.table === "profiles") return { data: { user_type: "firm" } };
    if (q.table === "library_seat_entity_of") return { data: [{ entity_kind: "firm", entity_id: FIRM }] };
    if (q.table === "library_seat_reserve") return { data: "reserved" };
    if (q.table === "subscriptions") {
      if (has(q, "in", "id")) {
        if (w.earlierErr) return { error: { code: "57014" } };
        const ids = q.filters.find(([op, c]) => op === "in" && c === "id")?.[2] as string[];
        return { data: w.subs.filter((s) => ids.includes(s.id)) };
      }
      return { data: w.subs.filter((s) => s.status === "active") };
    }
    if (q.table === "payment_orders" && q.op === "select" && has(q, "in", "id")) {
      const ids = q.filters.find(([op, c]) => op === "in" && c === "id")?.[2] as string[];
      return { data: w.orders.filter((o) => ids.includes(o.id)) };
    }
    if (q.table === "payment_orders" && q.op === "select" && has(q, "eq", "metadata->proration->>key")) {
      if (w.openErr) return { error: { code: "57014" } };
      const key = q.filters.find(([op, c]) => op === "eq" && c === "metadata->proration->>key")?.[2] as string;
      const open = w.openByKey?.[key];
      return { data: open ? [{ id: "ord-open", item_id: "firm-enterprise", status: "initiated", moyasar_intent_id: "pi_0", moyasar_payment_id: null, ...open }] : [] };
    }
    if (q.table === "payment_orders" && q.op === "select") return { data: [] };
    if (q.table === "payment_orders" && q.op === "insert") return { data: { id: NEW_ORDER } };
    if (q.table === "payment_orders" && q.op === "update") return { data: [{ id: NEW_ORDER }] };
    if (q.table === "founder_seats") return { data: [] };
    return { data: null };
  });
}

function pay(w: World, over: Partial<CheckoutInput> = {}) {
  const fake = checkoutDb(w);
  const intents: number[] = [];
  const client = {
    async listPaymentsByOrder() { return { ok: true as const, data: [] }; },
    async createIntent(i: { amountHalalas: number }) { intents.push(i.amountHalalas); return { ok: true as const, data: { id: "pi_1", clientSecret: "cs", expiresAt: null } }; },
    async cancelIntent(id: string) { return { ok: true as const, data: { id, status: "canceled" } }; },
  } as unknown as CheckoutDeps["client"];
  const reply = startCheckoutWith({ admin: fake.client, client, now: () => NOW, ranks: RANKS }, {
    vatPercent: 15, user: { id: USER, email: "buyer@example.test" }, itemId: "firm-bundle-5", billing: "yearly",
    origin: "https://nezamy.sa", publishableKey: "pk_test_x", ...over,
  });
  return { fake, intents, reply };
}
type Inserted = { net_halalas: number; vat_halalas: number; total_halalas: number; metadata: Record<string, unknown> };
const inserted = (log: FakeQuery[]) => log.find((q) => q.table === "payment_orders" && q.op === "insert")?.payload as Inserted | undefined;

test("checkout: the credit comes off the bundle before VAT and is frozen on the order", async () => {
  const { fake, intents, reply } = pay({ subs: [row()], orders: [order()] });
  const r = await reply;
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const o = inserted(fake.log)!;
  // 1,249,500 − 421,902 = 827,598; VAT 124,139.7 → 124,140
  assert.deepEqual([o.net_halalas, o.vat_halalas, o.total_halalas], [827598, 124140, 951738]);
  assert.deepEqual(intents, [951738]);
  assert.deepEqual(o.metadata.proration, {
    credit_halalas: 421902, list_net_halalas: 1249500, key: "sub-1",
    from: [{ subscription_id: "sub-1", order_id: "ord-1", paid_net_halalas: 841500, same_plan: true, period_days: 365, remaining_days: 183, credit_halalas: 421902 }],
  });
  assert.deepEqual([...samePlanCreditedIds(o.metadata)], ["sub-1"]);
  if (r.status === 200) assert.equal((r.body as { quote: { prorationCredit?: number } }).quote.prorationCredit, 421902);
});

test("checkout: the same bundle again, or a firm with no plan, pays the full price with no credit", async () => {
  for (const w of [{ subs: [row()], orders: [order({ item_id: "firm-bundle-5" })] }, { subs: [], orders: [] }]) {
    const { fake, reply } = pay(w);
    assert.equal((await reply).status, 200);
    assert.equal(inserted(fake.log)?.net_halalas, 1249500);
    assert.equal("proration" in inserted(fake.log)!.metadata, false);
  }
});

test("checkout: a code never joins the credit; a failed read writes nothing", async () => {
  const code = pay({ subs: [row()], orders: [order()] }, { couponCode: "SAVE10" });
  assert.deepEqual(await code.reply, { status: 400, body: { error: UPGRADE_NO_COUPON_AR } });
  const next = row({ id: "sub-2", current_period_start: iso(END), current_period_end: iso(END + 365 * DAY), metadata: { order_id: "ord-2", replaced_ids: ["sub-1"] } });
  const blind = pay({ subs: [next, row({ status: "cancelled" })], orders: [order(), order({ id: "ord-2" })], earlierErr: true });
  assert.deepEqual(await blind.reply, { status: 503, body: { error: UPGRADE_FAILED_AR } });
  for (const p of [code, blind]) {
    assert.equal(inserted(p.fake.log), undefined);
    assert.equal(p.intents.length, 0);
  }
});

// Fix round, L1 (it replaces the 409 of this rule's first version): when what is left of the plain plan covers the
// whole price there is nothing to charge, so the bundle is sold as before the rule — full price, after the plain plan
test("a bundle whose price the plain plan already covers: full price, no credit, and it waits for the plain plan with its seat", async () => {
  const w = firmWorld();
  const first = await w.buy("firm-basic", 0);
  const b = await w.buy("firm-bundle-5", 2, { billing: "quarterly" });
  assert.deepEqual([b.status, b.net, b.credit, "proration" in b.order!.metadata!], [200, 356200, 0, false]);
  assert.deepEqual(b.grant, { ok: true, alreadyEntitled: false });
  assert.equal(b.row!.current_period_start, first.row!.current_period_end, "no day of the plain plan is lost");
  assert.deepEqual(w.seats.map((s) => s.starts), [first.row!.current_period_end], "the named seat starts with it");
  // renewed early: 16,783.89 left against 12,495 → after the second year; on day 250 it fits again and starts that day
  const r = firmWorld();
  await r.buy("firm-basic", 0);
  const second = await r.buy("firm-basic", 1);
  const waits = await r.buy("firm-bundle-5", 2);
  assert.deepEqual([waits.status, waits.net, waits.credit, waits.row!.current_period_start], [200, 1249500, 0, second.row!.current_period_end]);
  const l = firmWorld();
  await l.buy("firm-basic", 0);
  await l.buy("firm-basic", 1);
  const fits = await l.buy("firm-bundle-5", 250);
  assert.deepEqual([fits.credit, fits.row!.current_period_start], [1106630, at(250).toISOString()]);
});

test("creditAtPrice: one riyal left is a charge, less waits; a credit that a lower plan is part of is refused, never dropped", () => {
  const own = decide([row()], [order()]);
  assert.ok(own.kind === "credit" && own.waitsUntil === iso(END));
  if (own.kind !== "credit") return;
  assert.equal(creditAtPrice(own, 421902 + 100), "applies");
  assert.equal(creditAtPrice(own, 421902 + 99), "waits");
  // the grant would cancel the lower plan, so its days cannot be left out of the price
  const lower = row({ id: "sub-0", plan_id: "lawyer-pro", tier: "pro", metadata: { order_id: "ord-0" } });
  const mixed = decide([row(), lower], [order(), order({ id: "ord-0", item_id: "lawyer-pro", net_halalas: 399000 })]);
  assert.ok(mixed.kind === "credit" && mixed.parts.length === 2 && mixed.waitsUntil === undefined);
  if (mixed.kind === "credit") assert.equal(creditAtPrice(mixed, 356200), "too_big");
  const higher = decide([row()], [order()], { itemId: "firm-bundle-15", tier: "enterprise" });
  if (higher.kind === "credit") assert.equal(creditAtPrice(higher, 1000), "too_big");
  assert.equal(higher.kind, "credit");
});

test("a bundle that waits credits nothing, so a code is judged on its own — in the preview as at the checkout", async () => {
  for (const [billing, refused] of [["quarterly", false], ["yearly", true]] as const) {
    const w = firmWorld();
    await w.buy("firm-basic", 0);
    const sold = await w.checkout("firm-bundle-5", 2, { billing, couponCode: "SAVE10" });
    assert.notEqual(sold.status, 200);
    assert.equal(sold.error === UPGRADE_NO_COUPON_AR, refused, `checkout ${billing}: ${sold.error}`);
    const preview = await validateCouponWith({ admin: w.client(2), now: () => at(2), ranks: RANKS } as Parameters<typeof validateCouponWith>[0], { userId: USER, code: "SAVE10", itemId: "firm-bundle-5", billing, vatPercent: 15 });
    assert.equal((preview.body as { error?: string }).error === UPGRADE_NO_COUPON_AR, refused, `preview ${billing}`);
  }
});

test("the buyer reads the true start date and no credit when the bundle waits", async () => {
  assert.equal(
    upgradeWaitsLineAr("2027-12-21T08:00:00.000Z"),
    `المتبقي من باقتك الحالية يغطي سعر هذه الباقة كاملًا، فلا يُخصم من السعر شيء، وتبدأ الباقة ومقعد المكتبة بالاسم بعد انتهاء باقتك الحالية في ${billingDateAr("2027-12-21T08:00:00.000Z")}`,
  );
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../../app/checkout/page.tsx", import.meta.url), "utf8");
  assert.match(page, /const fit = creditAtPrice\(upgradeCredit, /);
  assert.match(page, /if \(fit === "too_big"\) upgradeRefusal = UPGRADE_CREDIT_TOO_BIG_AR;/);
  assert.match(page, /\{upgradeWaitsLineAr\(bundleWaitsUntil\)\}/);
});

test("checkout: the periods behind a renewed plain plan are read by the buyer's own ids only", async () => {
  const next = row({ id: "sub-2", current_period_start: iso(END), current_period_end: iso(END + 365 * DAY), metadata: { order_id: "ord-2", replaced_ids: ["sub-1"] } });
  const w = { subs: [next, row({ status: "cancelled" })], orders: [order({ net_halalas: 100000 }), order({ id: "ord-2", net_halalas: 100000 })] };
  const { fake, reply } = pay(w);
  assert.equal((await reply).status, 200);
  const frozen = inserted(fake.log)?.metadata.proration as { key: string; from: Array<{ subscription_id: string }> };
  assert.equal(frozen.key, "sub-2");
  assert.deepEqual(frozen.from.map((p) => p.subscription_id), ["sub-1", "sub-2"]);
  const read = fake.log.find((q) => q.table === "subscriptions" && has(q, "in", "id"));
  assert.ok(read && has(read, "eq", "user_id", USER));
  // a move to a higher plan credits both periods too (fix round, M1); a renewal of the plain plan makes no such read
  const higher = pay(w, { itemId: "firm-bundle-15" });
  assert.equal((await higher.reply).status, 200);
  const both = inserted(higher.fake.log)?.metadata.proration as { key: string; from: Array<{ subscription_id: string }> };
  assert.deepEqual([both.key, both.from.map((p) => p.subscription_id)], ["sub-2", ["sub-1", "sub-2"]]);
  const other = pay(w, { itemId: "firm-basic" });
  await other.reply;
  assert.equal(other.fake.log.some((q) => q.table === "subscriptions" && has(q, "in", "id")), false);
});

test("checkout: the days of a renewed plan's first period are never credited twice — an earlier open upgrade blocks, an abandoned one is closed", async () => {
  const next = row({ id: "sub-2", current_period_start: iso(END), current_period_end: iso(END + 365 * DAY), metadata: { order_id: "ord-2", replaced_ids: ["sub-1"] } });
  const base = { subs: [next, row({ status: "cancelled" })], orders: [order({ net_halalas: 100000 }), order({ id: "ord-2", net_halalas: 100000 })] };
  const fresh = pay({ ...base, openByKey: { "sub-1": { created_at: iso(NOW.getTime() - 60_000) } } });
  assert.deepEqual(await fresh.reply, { status: 409, body: { error: UPGRADE_PENDING_AR } });
  const blind = pay({ ...base, openErr: true });
  assert.equal((await blind.reply).status, 503);
  for (const p of [fresh, blind]) {
    assert.equal(inserted(p.fake.log), undefined);
    assert.equal(p.intents.length, 0);
  }
  const old = pay({ ...base, openByKey: { "sub-1": { created_at: iso(NOW.getTime() - 40 * DAY) } } });
  assert.equal((await old.reply).status, 200);
  assert.ok(old.fake.log.some((q) => q.table === "payment_orders" && q.op === "update" && has(q, "eq", "id", "ord-open") && (q.payload as { status?: string }).status === "cancelled"));
});

// ── the fulfilment ──────────────────────────────────────────────────────────

const noLibrary: GrantLibraryFn = async () => ({ ok: false, error: "no personal library pass here" });

/** The account's rows as they are when the order is fulfilled; the grant writes its row as the SQL does. */
function grantDb(active: HeldPlanRow[], orders: SourceOrderRow[] = [order(), order({ id: "ord-2" })]) {
  let granted: { current_period_start: string; current_period_end: string } | null = null;
  return fakeDb((q) => {
    if (q.table === "subscriptions" && q.op === "select" && has(q, "eq", "metadata->>order_id")) return { data: granted ? [{ id: "sub-new", ...granted }] : [] };
    if (q.table === "subscriptions" && q.op === "select") return { data: active };
    if (q.table === "grant_plan_subscription") {
      const p = q.payload as { p_period_start: string; p_period_end: string; p_running: Array<{ id: string }> };
      // the SQL's stale check: every running row must be named, or 40001
      const running = active.filter((r) => Date.parse(r.current_period_end as string) > NOW.getTime()).map((r) => r.id).sort();
      if (JSON.stringify(p.p_running.map((r) => r.id).sort()) !== JSON.stringify(running)) return { error: { code: "40001", message: "grant_plan_stale" } };
      granted = { current_period_start: p.p_period_start, current_period_end: p.p_period_end };
      return { data: { inserted: true, current_period_end: p.p_period_end } };
    }
    if (q.table === "library_seat_fulfil") return { data: "created" };
    // the grant reads the credited orders once more (fix round, M2 — upgradeCreditRecheck.test.ts)
    if (q.table === "payment_orders") return { data: orders };
    return { data: null };
  });
}
const paid = (metadata: Record<string, unknown>, over: { item_id?: string; billing?: string } = {}) =>
  ({ id: NEW_ORDER, user_id: USER, kind: "plan", item_id: "firm-bundle-5", billing: "yearly", metadata, ...over });
const grants = (log: FakeQuery[]) => log.filter((q) => q.table === "grant_plan_subscription").map((q) => q.payload as Record<string, unknown>);
const seats = (log: FakeQuery[]) => log.filter((q) => q.table === "library_seat_fulfil").map((q) => q.payload as Record<string, unknown>);

test("what the checkout credits is what the fulfilment starts today — and nothing else is", async () => {
  const next = row({ id: "sub-2", current_period_start: iso(END), current_period_end: iso(END + 365 * DAY), metadata: { order_id: "ord-2", replaced_ids: ["sub-1"] } });
  const worlds: Array<[string, World, Partial<CheckoutInput>]> = [
    ["plain → bundle", { subs: [row()], orders: [order()] }, {}],
    ["plain renewed early → bundle", { subs: [next, row({ status: "cancelled" })], orders: [order({ net_halalas: 100000 }), order({ id: "ord-2", net_halalas: 100000 })] }, {}],
    ["bundle → the same bundle", { subs: [row()], orders: [order({ item_id: "firm-bundle-5" })] }, {}],
    ["bundle → plain", { subs: [row()], orders: [order({ item_id: "firm-bundle-5" })] }, { itemId: "firm-basic" }],
    ["plain → plain", { subs: [row()], orders: [order()] }, { itemId: "firm-basic" }],
    ["plain of a test payment → bundle", { subs: [row()], orders: [order({ live: false })] }, {}],
  ];
  for (const [name, w, over] of worlds) {
    const { fake, reply } = pay(w, over);
    assert.equal((await reply).status, 200, name);
    const o = inserted(fake.log)!;
    const active = w.subs.filter((s) => s.status === "active");
    const g = grantDb(active);
    const r = await grantPurchase({ admin: g.client, grantLibrary: noLibrary, ranks: RANKS }, paid(o.metadata, { item_id: over.itemId ?? "firm-bundle-5" }), { now: NOW });
    assert.deepEqual(r, { ok: true, alreadyEntitled: false }, name);
    const startsToday = grants(g.log)[0].p_period_start === NOW.toISOString();
    assert.equal(startsToday, "proration" in o.metadata, name);
    assert.equal(startsToday, name.startsWith("plain") && name.endsWith("→ bundle") && !name.includes("test"), name);
    if (!startsToday) assert.equal(grants(g.log)[0].p_period_start, active[0].current_period_end, name);
  }
});

const CREDITED = { proration: { credit_halalas: 1, list_net_halalas: 2, key: "sub-1", from: [{ subscription_id: "sub-1", order_id: "ord-1", same_plan: true }] } };

test("a quarterly bundle over a yearly plain plan is granted today although the plain plan would have ended later; its seat starts today too", async () => {
  const g = grantDb([row()]);
  const r = await grantPurchase({ admin: g.client, grantLibrary: noLibrary, ranks: RANKS }, paid(CREDITED, { billing: "quarterly" }), { now: NOW });
  assert.deepEqual(r, { ok: true, alreadyEntitled: false });
  const [p] = grants(g.log);
  assert.equal(p.p_period_start, NOW.toISOString());
  assert.ok(Date.parse(p.p_period_end as string) < END, "shorter than what was left");
  assert.deepEqual(p.p_running, [{ id: "sub-1", tier: "corp", current_period_end: iso(END) }], "the database still checks every running row");
  assert.equal(seats(g.log)[0].p_starts, NOW.toISOString());
  assert.equal(seats(g.log)[0].p_ends, p.p_period_end);
});

test("a repeated webhook or a second fulfilment changes nothing", async () => {
  const g = grantDb([row()]);
  const deps = { admin: g.client, grantLibrary: noLibrary, ranks: RANKS };
  await grantPurchase(deps, paid(CREDITED), { now: NOW });
  const again = await grantPurchase(deps, paid(CREDITED), { now: new Date(NOW.getTime() + 5 * DAY) });
  assert.deepEqual(again, { ok: true, alreadyEntitled: false });
  assert.equal(grants(g.log).length, 1);
  assert.deepEqual(seats(g.log)[1], seats(g.log)[0], "the same seat for the same period");
});

test("an order that credited nothing on the same plan (opened before this rule) still waits for the running plan", async () => {
  const lower = { proration: { credit_halalas: 1, key: "sub-1", from: [{ subscription_id: "sub-1", order_id: "ord-1" }] } };
  // a proration that names no order is no longer granted on trust (upgradeCreditRecheck.test.ts)
  for (const metadata of [{}, { proration: null }, lower]) {
    const g = grantDb([row()]);
    const r = await grantPurchase({ admin: g.client, grantLibrary: noLibrary, ranks: RANKS }, paid(metadata as Record<string, unknown>), { now: NOW });
    assert.deepEqual(r, { ok: true, alreadyEntitled: false });
    assert.equal(grants(g.log)[0].p_period_start, iso(END));
  }
});

test("the credited plan was renewed or replaced before this order was fulfilled: nothing granted, the order waits for a refund review", async () => {
  // the renewal's row still covers the days this order already credited: granting would give them twice
  const renewed = row({ id: "sub-9", current_period_start: iso(END), current_period_end: iso(END + 365 * DAY), metadata: { order_id: "ord-9", replaced_ids: ["sub-1"] } });
  const g = grantDb([renewed]);
  const r = await grantPurchase({ admin: g.client, grantLibrary: noLibrary, ranks: RANKS }, paid(CREDITED), { now: NOW });
  assert.deepEqual(r, { ok: true, alreadyEntitled: true, creditChanged: true });
  assert.equal(grants(g.log).length, 0);
  assert.equal(seats(g.log).length, 0);
  // it simply ended (a licence approved later): the bundle starts the day it is activated
  const ended = grantDb([]);
  assert.deepEqual(await grantPurchase({ admin: ended.client, grantLibrary: noLibrary, ranks: RANKS }, paid(CREDITED), { now: NOW }), { ok: true, alreadyEntitled: false });
  assert.equal(grants(ended.log)[0].p_period_start, NOW.toISOString());
});

test("a higher plan running is never replaced by a credited bundle", async () => {
  const g = grantDb([row(), row({ id: "sub-ent", plan_id: "firm-enterprise", tier: "enterprise" })]);
  const r = await grantPurchase({ admin: g.client, grantLibrary: noLibrary, ranks: RANKS }, paid(CREDITED), { now: NOW });
  assert.deepEqual(r, { ok: true, alreadyEntitled: true });
  assert.equal(grants(g.log).length, 0);
});

test("a bundle paid and left for a refund review: the notice never says the running plan covers what was bought (it has no library seat)", () => {
  for (const id of ["firm-bundle-5", "firm-bundle-15"]) {
    const v = paymentResultView(
      { outcome: "already_done", reason: "already_entitled", receiptNumber: "NZ-2026-000009" },
      { id: NEW_ORDER, kind: "plan", item_id: id, billing: "yearly", status: "paid", receipt_number: null },
    );
    assert.equal(v.tone, "review");
    assert.match(v.body, /ولم نغيّر اشتراكك الحالي\. رقم الإيصال: NZ-2026-000009\. ستراجع الإدارة الدفعة لاسترداد المبلغ\.$/);
    assert.doesNotMatch(v.body, /يشمل ما اشتريته/);
  }
});

test("wiring: the checkout, its page and the code preview all ask with the item being bought", async () => {
  const { readFileSync } = await import("node:fs");
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.match(src("./checkoutCore.ts"), /readHeldPlans\(admin, \{ userId: user\.id, tier: q\.item\.tier, itemId: q\.item\.id, now, ranks: deps\.ranks \}\)/);
  assert.match(src("./couponServer.ts"), /readUpgrade\(admin, \{ userId: input\.userId, tier: q\.item\.tier, itemId: q\.item\.id, now, ranks: deps\.ranks \}\)/);
  // the buyer is told before paying when the bundle and its seat start
  assert.equal(upgradeStartsTodayAr(true), "وتبدأ الباقة ومقعد المكتبة بالاسم من يوم الدفع");
  assert.equal(upgradeStartsTodayAr(false), "وتبدأ الباقة الجديدة من اليوم");
  assert.match(src("../../app/checkout/page.tsx"), /\{upgradeStartsTodayAr\(creditStartsSeat\)\}/);
  assert.match(src("../../app/checkout/page.tsx"), /creditStartsSeat = upgradeCredit\.parts\.some\(\(p\) => p\.samePlan === true\);/);
  assert.match(src("./fulfillCore.ts"), /firmBundle: isFirmBundle\(order\.item_id\),/);
  assert.match(src("../../app/checkout/page.tsx"), /readUpgrade\(await createServiceClient\(\), \{ userId: user\.id, tier: item\.tier, itemId: item\.id, now: new Date\(\), ranks: TIER_RANK \}\)/);
});
