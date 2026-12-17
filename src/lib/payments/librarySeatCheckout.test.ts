/**
 * librarySeatCheckout.test.ts — release 30 track B (owner v9, 16 Dec 2026:
 * decision 3, file 08, OWN16-15): the extra named library seats and the firm
 * bundles through startCheckoutWith. The server prices the seats from the
 * positions the entity holds; the browser sends only the count.
 *
 * Run: node --test src/lib/payments/librarySeatCheckout.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { fakeDb, RANKS, type FakeHandler, type FakeQuery } from "./fakeDb.test-helper.ts";
import { startCheckoutWith, type CheckoutDeps, type CheckoutInput } from "./checkoutCore.ts";
import { parseCheckoutBody } from "./checkoutRules.ts";
import {
  LIBRARY_SEATS_CHANGED_AR,
  LIBRARY_SEATS_FREE_REFUSED_AR,
  LIBRARY_SEATS_NO_COUPON_AR,
  LIBRARY_SEATS_NO_ENTITY_AR,
  LIBRARY_SEATS_PENDING_AR,
  LIBRARY_SEATS_UNAVAILABLE_AR,
  quoteLibrarySeatsOrder,
  seatReserveRefusal,
} from "./librarySeatCheckout.ts";
import { LIBRARY_SEAT_ABOVE_MAX_AR } from "../pricing/librarySeats.ts";

const NOW = new Date("2027-01-05T08:00:00.000Z");
const USER = "00000000-0000-0000-0000-00000000b0b1";
const ENTITY = "00000000-0000-0000-0000-00000000e001";
const NEW_ORDER = "00000000-0000-0000-0000-00000000b0c1";

function moyasar() {
  const intents: Array<{ amountHalalas: number; description: string }> = [];
  const client = {
    async listPaymentsByOrder() { return { ok: true as const, data: [] }; },
    async createIntent(i: { amountHalalas: number; description: string }) {
      intents.push(i);
      return { ok: true as const, data: { id: "pi_seat", clientSecret: "cs", expiresAt: null } };
    },
    async cancelIntent(id: string) { return { ok: true as const, data: { id, status: "canceled" } }; },
  } as unknown as CheckoutDeps["client"];
  return { client, intents };
}

interface Opts {
  entity?: { entity_kind: string; entity_id: string } | null;
  entityErr?: string;
  held?: number;
  heldErr?: string;
  reserve?: string;
  reserveErr?: string;
}

function db(userType: string, opts: Opts = {}, over?: FakeHandler) {
  return fakeDb((q) => {
    const r = over?.(q);
    if (r) return r;
    if (q.table === "profiles") return { data: { user_type: userType } };
    if (q.table === "library_seat_entity_of") {
      if (opts.entityErr) return { error: { code: opts.entityErr } };
      return { data: opts.entity === undefined ? [{ entity_kind: "business", entity_id: ENTITY }] : opts.entity ? [opts.entity] : [] };
    }
    if (q.table === "library_seats_held") return opts.heldErr ? { error: { code: opts.heldErr } } : { data: opts.held ?? 0 };
    if (q.table === "library_seat_reserve") return opts.reserveErr ? { error: { code: opts.reserveErr } } : { data: opts.reserve ?? "reserved" };
    if (q.table === "platform_settings") return { data: null };
    if (q.table === "subscriptions") return { data: [] };
    if (q.table === "founder_seats") return { data: [] };
    if (q.table === "payment_orders" && q.op === "select") return { data: [] };
    if (q.table === "payment_orders" && q.op === "insert") return { data: { id: NEW_ORDER } };
    if (q.table === "payment_orders" && q.op === "update") return { data: [{ id: NEW_ORDER }] };
    return { data: null };
  });
}

const input = (over: Partial<CheckoutInput> = {}): CheckoutInput => ({
  vatPercent: 15,
  user: { id: USER, email: "buyer@example.test" },
  itemId: "library-seats",
  billing: "yearly",
  seatCount: 5,
  origin: "https://nezamy.sa",
  publishableKey: "pk_test_x",
  ...over,
});

const run = (userType: string, opts: Opts, over: Partial<CheckoutInput> = {}, handler?: FakeHandler) => {
  const fake = db(userType, opts, handler);
  const m = moyasar();
  const deps: CheckoutDeps = { admin: fake.client, client: m.client, now: () => NOW, ranks: RANKS };
  return { fake, m, reply: startCheckoutWith(deps, input(over)) };
};

type Order = { kind: string; item_id: string; net_halalas: number; vat_halalas: number; total_halalas: number; metadata: Record<string, unknown> };
const inserted = (log: FakeQuery[]) => log.find((q) => q.table === "payment_orders" && q.op === "insert")?.payload as Order | undefined;
const cancelledOrders = (log: FakeQuery[]) =>
  log.filter((q) => q.table === "payment_orders" && q.op === "update" && (q.payload as { status?: string }).status === "cancelled");

test("the body: a seat count is an integer 1–99, kept apart from the item; absent for every other item", () => {
  assert.deepEqual(parseCheckoutBody({ itemId: "library-seats", billing: "yearly", seatCount: 3 }), { ok: true, itemId: "library-seats", billing: "yearly", seatCount: 3 });
  assert.deepEqual(parseCheckoutBody({ itemId: "lib-annual", billing: "yearly" }), { ok: true, itemId: "lib-annual", billing: "yearly" });
  for (const bad of [0, -1, 1.5, "3", 100, Number.NaN]) {
    assert.deepEqual(parseCheckoutBody({ itemId: "library-seats", billing: "yearly", seatCount: bad }), { ok: false });
  }
});

test("the quote: 5 seats for an entity with none = 26,950 SAR + VAT; 15 = 66,850; 2 then 3 = 5", () => {
  const five = quoteLibrarySeatsOrder(0, 5, undefined, 15);
  assert.ok(five.ok);
  assert.equal(five.ok && five.quote.netHalalas, 2_695_000);
  assert.equal(five.ok && five.quote.vatHalalas, 404_250);
  assert.equal(five.ok && five.quote.totalHalalas, 3_099_250);
  const fifteen = quoteLibrarySeatsOrder(0, 15, undefined, 15);
  assert.equal(fifteen.ok && fifteen.quote.netHalalas, 6_685_000);
  const two = quoteLibrarySeatsOrder(0, 2, undefined, 15);
  const three = quoteLibrarySeatsOrder(2, 3, undefined, 15);
  assert.equal((two.ok ? two.quote.netHalalas : 0) + (three.ok ? three.quote.netHalalas : 0), 2_695_000);
  assert.deepEqual(quoteLibrarySeatsOrder(14, 2, undefined, 15), { ok: false, reason: "above_online_max" });
  assert.deepEqual(quoteLibrarySeatsOrder(0, 0, undefined, 15), { ok: false, reason: "bad_count" });
  // no VAT before registration (vatPercentFor)
  const noVat = quoteLibrarySeatsOrder(0, 1, undefined, 0);
  assert.equal(noVat.ok && noVat.quote.vatHalalas, 0);
});

test("checkout: the server prices from the positions held; the order freezes the entity, count and positions", async () => {
  const { fake, m, reply } = run("corporate", { held: 1 });
  const r = await reply;
  assert.equal(r.status, 200);
  const order = inserted(fake.log);
  assert.ok(order);
  assert.equal(order.kind, "seats");
  assert.equal(order.item_id, "library-seats");
  // positions 2–6: 4 × 4,990 + 3,990
  assert.equal(order.net_halalas, (4 * 4990 + 3990) * 100);
  assert.deepEqual(order.metadata.library_seats, {
    entity_kind: "business", entity_id: ENTITY, count: 5, first_position: 2, last_position: 6,
    lines: [{ position: 2, sar: 4990 }, { position: 3, sar: 4990 }, { position: 4, sar: 4990 }, { position: 5, sar: 4990 }, { position: 6, sar: 3990 }],
  });
  const rpc = fake.log.find((q) => q.table === "library_seat_reserve");
  assert.deepEqual(rpc?.payload, { p_order: NEW_ORDER });
  assert.equal(m.intents[0].amountHalalas, order.total_halalas);
  assert.match(m.intents[0].description, /٥ مقاعد للمكتبة بالاسم/);
});

test("checkout: no coupon, no other billing, no count, above 15 — refused before any write", async () => {
  const coupon = await run("corporate", {}, { couponCode: "SAVE10" }).reply;
  assert.deepEqual(coupon, { status: 400, body: { error: LIBRARY_SEATS_NO_COUPON_AR } });
  const monthly = await run("corporate", {}, { billing: "monthly" }).reply;
  assert.equal(monthly.status, 400);
  const none = run("corporate", {}, { seatCount: undefined });
  assert.equal((await none.reply).status, 400);
  assert.equal(inserted(none.fake.log), undefined);
  const above = run("corporate", { held: 12 }, { seatCount: 4 });
  const ar = await above.reply;
  assert.equal(ar.status, 409);
  assert.equal((ar.body as { error: string }).error, LIBRARY_SEAT_ABOVE_MAX_AR);
  assert.equal(inserted(above.fake.log), undefined);
});

test("checkout: who may buy — the four entity types; a lawyer or a person is refused by the audience", async () => {
  for (const t of ["firm", "corporate", "government", "ngo"]) assert.equal((await run(t, {}).reply).status, 200, t);
  for (const t of ["lawyer", "individual", "micro"]) assert.equal((await run(t, {}).reply).status, 403, t);
});

test("checkout: no entity profile yet, or the SQL not run yet — a clear refusal, nothing written", async () => {
  const noEntity = run("corporate", { entity: null });
  assert.deepEqual(await noEntity.reply, { status: 403, body: { error: LIBRARY_SEATS_NO_ENTITY_AR } });
  assert.equal(inserted(noEntity.fake.log), undefined);
  for (const code of ["PGRST202", "42883"]) {
    const missing = run("corporate", { entityErr: code });
    assert.deepEqual(await missing.reply, { status: 503, body: { error: LIBRARY_SEATS_UNAVAILABLE_AR } });
    assert.equal(inserted(missing.fake.log), undefined);
  }
  const heldFails = run("corporate", { heldErr: "57014" });
  assert.equal((await heldFails.reply).status, 503);
  assert.equal(inserted(heldFails.fake.log), undefined);
});

test("checkout: the reservation decides; a refusal cancels the order before any intent", async () => {
  for (const [answer, status, error] of [
    ["pending", 409, LIBRARY_SEATS_PENDING_AR],
    ["changed", 409, LIBRARY_SEATS_CHANGED_AR],
    ["above_limit", 409, LIBRARY_SEAT_ABOVE_MAX_AR],
  ] as const) {
    const r = run("corporate", { reserve: answer });
    assert.deepEqual(await r.reply, { status, body: { error } });
    assert.equal(cancelledOrders(r.fake.log).length, 1, answer);
    assert.equal(r.m.intents.length, 0, answer);
  }
  for (const opts of [{ reserve: "not_owner" }, { reserve: "invalid" }, { reserveErr: "PGRST202" }, { reserveErr: "XX000" }]) {
    const r = run("corporate", opts);
    assert.equal((await r.reply).status, 503);
    assert.equal(cancelledOrders(r.fake.log).length, 1);
    assert.equal(r.m.intents.length, 0);
  }
  assert.equal(seatReserveRefusal("reserved"), null);
});

test("firm bundle: needs the firm's profile, freezes its seat count, reserves its positions", async () => {
  const firm = { entity_kind: "firm", entity_id: ENTITY };
  const ok = run("firm", { entity: firm }, { itemId: "firm-bundle-5", billing: "quarterly", seatCount: undefined });
  assert.equal((await ok.reply).status, 200);
  const order = inserted(ok.fake.log);
  assert.equal(order?.kind, "plan");
  assert.equal(order?.net_halalas, 356_200);
  assert.deepEqual(order?.metadata.library_seats, { entity_kind: "firm", entity_id: ENTITY, count: 1 });
  assert.ok(ok.fake.log.some((q) => q.table === "library_seat_reserve"));
  assert.match(ok.m.intents[0].description, /مقعد مكتبة واحد بالاسم/);

  const fifteen = run("firm", { entity: firm }, { itemId: "firm-bundle-15", billing: "yearly", seatCount: undefined });
  assert.equal((await fifteen.reply).status, 200);
  assert.deepEqual(inserted(fifteen.fake.log)?.metadata.library_seats, { entity_kind: "firm", entity_id: ENTITY, count: 2 });
  assert.equal(inserted(fifteen.fake.log)?.net_halalas, 2_286_500);

  const noFirm = run("firm", { entity: null }, { itemId: "firm-bundle-5", billing: "yearly", seatCount: undefined });
  assert.deepEqual(await noFirm.reply, { status: 403, body: { error: LIBRARY_SEATS_NO_ENTITY_AR } });
  const missing = run("firm", { entityErr: "PGRST202" }, { itemId: "firm-bundle-5", billing: "yearly", seatCount: undefined });
  assert.deepEqual(await missing.reply, { status: 503, body: { error: LIBRARY_SEATS_UNAVAILABLE_AR } });
  // only a firm account buys a firm bundle
  assert.equal((await run("lawyer", {}, { itemId: "firm-bundle-5", billing: "yearly", seatCount: undefined }).reply).status, 403);
  // an ordinary firm plan is untouched by the seat code
  const plain = run("firm", { entity: null }, { itemId: "firm-basic", billing: "yearly", seatCount: undefined });
  assert.equal((await plain.reply).status, 200);
  assert.equal(plain.fake.log.some((q) => q.table === "library_seat_entity_of" || q.table === "library_seat_reserve"), false);
  assert.equal(inserted(plain.fake.log)?.metadata.library_seats, undefined);
});

test("firm bundle: a code that would make it free is refused — its seats need a paid order", async () => {
  const COUPON = {
    id: "00000000-0000-0000-0000-0000000c0b01", code: "FREE100", active: true, discount_type: "percentage", discount_value: 100,
    max_discount_pct: 100, min_order_amount: 0, used_count: 0, max_uses: null, excluded_kinds: [], eligible_user_types: [],
    metadata: { allowed_items: ["firm-bundle-5"] },
  };
  const r = run("firm", { entity: { entity_kind: "firm", entity_id: ENTITY } }, { itemId: "firm-bundle-5", billing: "yearly", seatCount: undefined, couponCode: "FREE100" }, (q) => {
    if (q.table === "coupons") return { data: COUPON };
    if (q.table === "coupon_usage" || q.table === "coupon_redemptions") return { data: [] };
    return undefined;
  });
  assert.deepEqual(await r.reply, { status: 400, body: { error: LIBRARY_SEATS_FREE_REFUSED_AR } });
  assert.equal(inserted(r.fake.log), undefined);
  assert.equal(r.fake.log.some((q) => q.op === "rpc" && /redeem|activate/.test(q.table)), false);
});

test("wiring: the checkout route hands the parsed seat count to startCheckoutWith", async () => {
  const { readFileSync } = await import("node:fs");
  const route = readFileSync(new URL("../../app/api/v1/payments/checkout/route.ts", import.meta.url), "utf8");
  assert.match(route, /seatCount: parsed\.seatCount \?\? null,/);
});
