/**
 * refundBundleSeats.test.ts — release 32 fix round (M5, 19 Dec 2026): the refund
 * review of a firm bundle tells the admin about the library seats this account
 * bought at the bundle's price while the bundle ran: they stay after the refund.
 * Information only: nothing is blocked, and no figure is printed on a guess.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { fakeDb, type FakeHandler, type FakeQuery } from "./fakeDb.test-helper.ts";
import { refundOrderWith } from "./refundCore.ts";
import { quoteLibrarySeatsOrder } from "./librarySeatCheckout.ts";
import { REFUND_BUNDLE_SEATS_UNREAD_AR } from "./refundBundleSeats.ts";

const USER = "00000000-0000-0000-0000-00000000b0b1";
const START = "2026-12-21T08:00:00.000Z", END = "2027-12-21T08:00:00.000Z";
const bundle = {
  id: "bundle", user_id: USER, merchant: "platform", kind: "plan", item_id: "firm-bundle-5", status: "paid", live: true as boolean | null,
  net_halalas: 1249500, total_halalas: 1436925, refunded_halalas: 0, paid_at: START, fulfilled_at: START, moyasar_payment_id: "pay", metadata: {},
};

/** An extra-seat order as the checkout stores it (checkoutCore 2s). */
function seatOrder(held: number, count: number, rate: "firm_bundle" | "ladder" = "firm_bundle", over: Record<string, unknown> = {}) {
  const q = quoteLibrarySeatsOrder(held, count, undefined, 15, rate);
  assert.ok(q.ok);
  return {
    id: `seats-${held}`, live: true, net_halalas: q.quote.netHalalas,
    metadata: { library_seats: { entity_kind: "firm", entity_id: "f", count, first_position: q.firstPosition, last_position: q.lastPosition, lines: q.lines, ...(rate === "firm_bundle" ? { rate } : {}) } },
    ...over,
  };
}

async function review(opts: { order?: Partial<typeof bundle>; bundleSeats?: number; seatOrders?: unknown; first?: FakeHandler } = {}) {
  const order = { ...bundle, ...opts.order };
  const log: FakeQuery[] = [];
  const db = fakeDb((q) => {
    log.push(q);
    const forced = opts.first?.(q);
    if (forced) return forced;
    if (q.filters.some(([k]) => k === "contains")) return { data: [] };
    if (q.table === "payment_orders" && q.filters.some(([op, c, v]) => op === "eq" && c === "kind" && v === "seats")) return { data: opts.seatOrders ?? [] };
    if (q.table === "payment_orders") return { data: order };
    if (q.table === "subscriptions") return { data: { id: "s", status: "active" } };
    if (q.table === "library_seats") return { data: Array.from({ length: opts.bundleSeats ?? 1 }, (_, i) => ({ id: `ls${i}`, starts_at: START, ends_at: END })) };
    return { data: [] };
  });
  const r = await refundOrderWith({
    admin: db.client, now: () => new Date("2026-12-23T08:00:00.000Z"),
    gateway: async () => { throw new Error("no gateway in a review"); }, syncTier: async () => {}, notify: async () => {},
  } as unknown as Parameters<typeof refundOrderWith>[0], "bundle", "admin", false);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const warnings = (r.body as { warnings: string[] }).warnings;
  const reads = log.filter((q) => q.table === "payment_orders" && q.filters.some(([op, c, v]) => op === "eq" && c === "kind" && v === "seats"));
  return { warnings, reads };
}

test("the reviewer's figures: 14 seats cost 35,000 less than without the bundle, 5 cost 17,000 less", async () => {
  const fourteen = await review({ seatOrders: [seatOrder(1, 14)] });
  assert.deepEqual(fourteen.warnings, [
    "اشترى هذا الحساب مقاعد مكتبة بسعر الباقة أثناء سريانها، وعددها ١٤، ولا يلغيها استرداد الباقة. ثمنها ٢٧٬٨٦٠ ر.س، وسعرها بلا هذه الباقة ٦٢٬٨٦٠ ر.س، فهو أقل بمبلغ ٣٥٬٠٠٠ ر.س، وكل ذلك قبل الضريبة.",
  ]);
  const five = await review({ seatOrders: [seatOrder(1, 5)] });
  assert.match(five.warnings[0], /وعددها ٥،.*ثمنها ٩٬٩٥٠ ر\.س، وسعرها بلا هذه الباقة ٢٦٬٩٥٠ ر\.س، فهو أقل بمبلغ ١٧٬٠٠٠ ر\.س/);
  // only this account's paid seat orders, opened while the bundle ran
  const [read] = five.reads;
  for (const f of [["eq", "user_id", USER], ["eq", "status", "paid"], ["gt", "created_at", "2026-12-21T07:59:59.999Z"], ["lt", "created_at", END]]) {
    assert.ok(read.filters.some((g) => JSON.stringify(g) === JSON.stringify(f)), f.join(" "));
  }
});

test("two orders on the 15-user bundle (two seats of its own): their places without the bundle are counted on", async () => {
  const { warnings } = await review({ order: { item_id: "firm-bundle-15" }, bundleSeats: 2, seatOrders: [seatOrder(2, 1), seatOrder(3, 2)] });
  // 3 × 1,990 = 5,970 against places 1 to 3: 6,990 + 2 × 4,990 = 16,970
  assert.match(warnings[0], /وعددها ٣،.*ثمنها ٥٬٩٧٠ ر\.س، وسعرها بلا هذه الباقة ١٦٬٩٧٠ ر\.س، فهو أقل بمبلغ ١١٬٠٠٠ ر\.س/);
});

test("no warning: no seats bought, seats at the ladder price, test-mode seats, the seats SQL not run, any other plan", async () => {
  assert.deepEqual((await review()).warnings, []);
  assert.deepEqual((await review({ seatOrders: [seatOrder(0, 3, "ladder")] })).warnings, []);
  assert.deepEqual((await review({ seatOrders: [seatOrder(1, 3, "firm_bundle", { live: false })] })).warnings, []);
  assert.deepEqual((await review({ first: (q) => (q.table === "library_seats" ? { error: { code: "42P01" } } : undefined), seatOrders: [seatOrder(1, 3)] })).warnings, []);
  const plain = await review({ order: { item_id: "firm-basic" }, seatOrders: [seatOrder(1, 3)] });
  assert.deepEqual([plain.warnings, plain.reads.length], [[], 0]);
});

test("what cannot be read is said without a figure, and the review still answers", async () => {
  const meta = (change: Record<string, unknown>) => {
    const o = seatOrder(1, 3);
    return { ...o, metadata: { library_seats: { ...o.metadata.library_seats, ...change } } };
  };
  const cases: Record<string, Parameters<typeof review>[0]> = {
    "the seat orders": { first: (q) => (q.table === "payment_orders" && q.filters.some(([, c, v]) => c === "kind" && v === "seats") ? { error: { code: "57014" } } : undefined) },
    "the bundle's seats": { seatOrders: [seatOrder(1, 3)], first: (q) => (q.table === "library_seats" ? { error: { code: "57014" } } : undefined) },
    "a read that throws": { first: (q) => { if (q.table === "payment_orders" && q.filters.some(([, c, v]) => c === "kind" && v === "seats")) throw new Error("socket"); return undefined; } },
    "no period": { seatOrders: [seatOrder(1, 3)], first: (q) => (q.table === "library_seats" ? { data: [{ id: "x", starts_at: null, ends_at: END }] } : undefined) },
    "no seat data": { seatOrders: [{ id: "x", live: true, net_halalas: 199000, metadata: {} }] },
    "lines and count differ": { seatOrders: [meta({ count: 4 })] },
    "the price differs from the lines": { seatOrders: [{ ...seatOrder(1, 3), net_halalas: 1 }] },
    "a place that is not one": { seatOrders: [meta({ lines: [{ position: 1, sar: 1990 }, { position: 2, sar: 1990 }, { position: 3, sar: 1990 }] })] },
    "one good order and one unreadable": { seatOrders: [seatOrder(1, 3), { id: "x", live: true, net_halalas: 199000, metadata: { library_seats: null } }] },
  };
  for (const [name, opts] of Object.entries(cases)) {
    const { warnings } = await review(opts);
    assert.deepEqual(warnings, [REFUND_BUNDLE_SEATS_UNREAD_AR], name);
  }
  assert.doesNotMatch(REFUND_BUNDLE_SEATS_UNREAD_AR, /[0-9٠-٩]/);
});

// Release 33 (owner v10, R30 Q9): a seat renewed while the bundle ran
test("a renewal counts only what this bundle took off it; one that kept its own price is not the bundle's", async () => {
  const renewal = (sar: number, extra: Record<string, unknown>) => ({
    id: "renewal", live: true, net_halalas: sar * 100,
    metadata: { library_seats: { entity_kind: "firm", entity_id: "f", count: 1, first_position: 1, last_position: 1, lines: [{ position: 1, sar }], renews_seat_id: "s", ...extra } },
  });
  const lowered = await review({ seatOrders: [renewal(1990, { rate: "firm_bundle", kept_sar: 4990 })] });
  assert.match(lowered.warnings[0], /وعددها ١،.*ثمنها ١٬٩٩٠ ر\.س، وسعرها بلا هذه الباقة ٤٬٩٩٠ ر\.س، فهو أقل بمبلغ ٣٬٠٠٠ ر\.س/);
  assert.deepEqual((await review({ seatOrders: [renewal(1990, {})] })).warnings, []);
});
