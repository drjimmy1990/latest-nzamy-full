import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getBillingWith, deleteCardWith, readReceiptWith, readOrderAsStaffWith, CARD_MODE_MISMATCH_AR, logBillingError } from "./billingCore.ts";
import { fakeDb, has } from "./fakeDb.test-helper.ts";

const USER = "user-a";
const CARD = "00000000-0000-0000-0000-000000000001";
// What the user's RLS client may read (granted to authenticated) …
const visible = { id: CARD, merchant: "platform", status: "active" };
// … and what only the service client may read.
const secret = { token: "token-secret", live: false };
type DeleteReply = { ok: true; data: null } | { ok: false; status: number; type: string; message: string };
const gw = (deleteToken: (id: string) => Promise<DeleteReply>, mode: "test" | "live" = "test") =>
  async () => ({ mode, deleteToken });
const errors = (t: TestContext) => t.mock.method(console, "error", () => {});
const logged = (m: ReturnType<typeof errors>) => m.mock.calls.map(c => c.arguments.map(String).join(" ")).join("\n");

test("billing reads the user's own rows through the RLS client, never selecting a token or metadata", async () => {
  const db = fakeDb(q => q.table === "points_balance" ? { data: 300 } : { data: [] });
  const r = await getBillingWith(db.client, USER);
  assert.equal(r.status, 200);
  for (const q of db.log.filter(q => q.op === "select")) {
    assert.ok(has(q, "eq", "user_id", USER));
    assert.ok(q.columns && !q.columns.includes("*") && !/\b(token|metadata)\b/.test(q.columns));
  }
  assert.deepEqual(db.log.find(q => q.table === "points_balance")?.payload, { p_user: USER });
  assert.equal((r.body as { pointsBalance: number }).pointsBalance, 300);
});
test("the billing route and page pass the RLS client (createClient), never the service client", () => {
  for (const file of ["src/app/api/v1/billing/route.ts", "src/app/dashboard/billing/page.tsx"]) {
    const src = readFileSync(file, "utf8");
    assert.ok(!src.includes("createServiceClient"), file);
    assert.match(src, /getBillingWith\(supabase,/, file);
  }
});
test("missing billing schema returns unavailable, never invents a zero balance", async (t) => {
  const log = errors(t);
  const db = fakeDb(() => ({ error: { code: "42P01" } }));
  assert.equal((await getBillingWith(db.client, USER)).status, 503);
  assert.match(logged(log), /42P01/);
});
test("card delete: another user's or absent card is 404 from the RLS read, with no service read and no gateway call", async () => {
  const rls = fakeDb(() => ({ data: null }));
  const admin = fakeDb(() => ({ data: secret }));
  let calls = 0;
  const r = await deleteCardWith({ rls: rls.client, admin: admin.client, gateway: async () => { calls++; return null; } }, USER, CARD);
  assert.equal(r.status, 404);
  assert.equal(calls, 0);
  assert.equal(admin.log.length, 0);
  assert.equal(rls.log[0].table, "payment_methods");
  assert.ok(has(rls.log[0], "eq", "user_id", USER) && has(rls.log[0], "eq", "id", CARD));
  assert.ok(rls.log[0].columns && !/\b(token|live)\b/.test(rls.log[0].columns), "the RLS read selects only granted columns");
});
test("card delete: RLS read, then the service token read, then the gateway, then the service update", async () => {
  const events: string[] = [];
  const rls = fakeDb(q => { events.push(`rls:${q.op}`); return { data: visible }; });
  const admin = fakeDb(q => { events.push(`service:${q.op}`); return { data: q.op === "select" ? secret : [{ id: CARD }] }; });
  const r = await deleteCardWith({ rls: rls.client, admin: admin.client, gateway: gw(async id => { assert.equal(id, secret.token); events.push("gateway"); return { ok: true, data: null }; }) }, USER, CARD);
  assert.equal(r.status, 200);
  assert.deepEqual(events, ["rls:select", "service:select", "gateway", "service:update"]);
  assert.equal(admin.log[0].columns, "token,live");
  for (const q of admin.log) assert.ok(has(q, "eq", "user_id", USER) && has(q, "eq", "id", CARD));
  assert.deepEqual(admin.log[1].payload, { status: "deleted" });
  assert.ok(!JSON.stringify(r.body).includes(secret.token));
});
test("gateway failure leaves the local card unchanged", async () => {
  const rls = fakeDb(() => ({ data: visible }));
  const admin = fakeDb(() => ({ data: secret }));
  const r = await deleteCardWith({ rls: rls.client, admin: admin.client, gateway: gw(async () => ({ ok: false, status: 500, type: "http_error", message: "unavailable" })) }, USER, CARD);
  assert.equal(r.status, 502);
  assert.ok(!admin.log.some(q => q.op === "update"));
});
test("a card saved in another mode (legacy null, or the other gateway mode) gets the specific 409, never a token sent", async () => {
  for (const [live, mode] of [[null, "test"], [false, "live"], [true, "test"]] as const) {
    const rls = fakeDb(() => ({ data: visible }));
    const admin = fakeDb(() => ({ data: { ...secret, live } }));
    let calls = 0;
    const r = await deleteCardWith({ rls: rls.client, admin: admin.client, gateway: gw(async () => { calls++; return { ok: true, data: null }; }, mode) }, USER, CARD);
    assert.equal(r.status, 409);
    assert.deepEqual(r.body, { error: CARD_MODE_MISMATCH_AR });
    assert.equal(calls, 0);
    assert.ok(!admin.log.some(q => q.op === "update"));
  }
  assert.equal(CARD_MODE_MISMATCH_AR, "لا يمكن حذف هذه البطاقة من هنا لأنها حُفظت في وضع مختلف؛ تواصل مع الدعم");
});
test("another merchant's card never reaches the token read or the gateway", async () => {
  const rls = fakeDb(() => ({ data: { ...visible, merchant: "office" } }));
  const admin = fakeDb(() => ({ data: secret }));
  let calls = 0;
  const r = await deleteCardWith({ rls: rls.client, admin: admin.client, gateway: gw(async () => { calls++; return { ok: true, data: null }; }) }, USER, CARD);
  assert.equal(r.status, 503);
  assert.equal(calls, 0);
  assert.equal(admin.log.length, 0);
});
test("a remotely missing token allows retry after local status persistence failed", async () => {
  const rls = fakeDb(() => ({ data: visible }));
  const admin = fakeDb(q => ({ data: q.op === "select" ? secret : [{ id: CARD }] }));
  const r = await deleteCardWith({ rls: rls.client, admin: admin.client, gateway: gw(async () => ({ ok: false, status: 404, type: "not_found", message: "absent" })) }, USER, CARD);
  assert.equal(r.status, 200);
});
test("token deleted at the gateway but the local update failed: an error log with the card id, never the token", async (t) => {
  const log = errors(t);
  for (const failure of [{ error: { code: "08006" } }, { data: [] }]) {
    const rls = fakeDb(() => ({ data: visible }));
    const admin = fakeDb(q => q.op === "select" ? { data: secret } : failure);
    const r = await deleteCardWith({ rls: rls.client, admin: admin.client, gateway: gw(async () => ({ ok: true, data: null })) }, USER, CARD);
    assert.equal(r.status, 503);
  }
  const text = logged(log);
  assert.equal(log.mock.calls.filter(c => String(c.arguments[0]).includes("local update failed")).length, 2, "logged on every occurrence");
  assert.ok(text.includes(CARD));
  assert.ok(!text.includes(secret.token));
});
test("card lookup failures and thrown errors are logged once by code", async (t) => {
  const log = errors(t);
  for (let i = 0; i < 2; i++) {
    const rls = fakeDb(() => ({ error: { code: "TEST_LOOKUP_1" } }));
    assert.equal((await deleteCardWith({ rls: rls.client, admin: fakeDb(() => ({})).client, gateway: async () => null }, USER, CARD)).status, 503);
  }
  const boom = { from() { throw new Error("TEST_THROW_1"); } } as unknown as Parameters<typeof deleteCardWith>[0]["rls"];
  assert.equal((await deleteCardWith({ rls: boom, admin: boom, gateway: async () => null }, USER, CARD)).status, 503);
  const text = logged(log);
  assert.equal(text.split("TEST_LOOKUP_1").length - 1, 1, "log once by code");
  assert.match(text, /card_delete_exception/);
  logBillingError("TEST_ROUTE_1");
  logBillingError("TEST_ROUTE_1");
  assert.equal(logged(log).split("TEST_ROUTE_1").length - 1, 1);
});
test("receipt: the order through RLS, then only metadata->payment_method, ->coupon, ->founder_discount, ->annual_discount and ->seller_snapshot through the service client", async () => {
  const rls = fakeDb(() => ({ data: { id: CARD, status: "paid" } }));
  const admin = fakeDb(q => ({ data: q.table === "payment_orders" ? { payment_method: { last_four: "1111", type: "creditcard" } } : { value: {} } }));
  const result = await readReceiptWith(rls.client, admin.client, USER, CARD);
  assert.equal(rls.log.length, 1);
  assert.equal(rls.log[0].table, "payment_orders");
  assert.ok(has(rls.log[0], "eq", "user_id", USER) && has(rls.log[0], "eq", "id", CARD));
  assert.ok(rls.log[0].columns && !/\bmetadata\b/.test(rls.log[0].columns));
  const meta = admin.log.find(q => q.table === "payment_orders");
  // L-09 (v3 12-11) + owner v9: the order's discount (coupon / founder / yearly subscriber) beside the card digits, never the whole metadata
  // release 30 (track B): + the count of named library seats an extra-seat order bought
  assert.equal(meta?.columns, "payment_method:metadata->payment_method,coupon:metadata->coupon,founder_discount:metadata->founder_discount,annual_discount:metadata->annual_discount,seller_snapshot:metadata->seller_snapshot,seat_count:metadata->library_seats->count,bank_reference:metadata->>bank_reference_typed");
  assert.ok(meta && has(meta, "eq", "user_id", USER) && has(meta, "eq", "id", CARD));
  assert.ok(admin.log.some(q => q.table === "platform_settings"));
  assert.ok(result.order);
  assert.equal(result.order.last_four, "1111");
  assert.ok(!JSON.stringify(result).includes("creditcard"));
});
test("L-09: the receipt carries the order's discount as numbers and the code only — never the coupon id or other metadata", async () => {
  const COUPON_ID = "33333333-3333-4333-8333-333333333333";
  const rls = fakeDb(() => ({ data: { id: CARD, status: "paid", net_halalas: 341100 } }));
  const admin = fakeDb(q => ({
    data: q.table === "payment_orders"
      ? { payment_method: { last_four: "1111" }, coupon: { id: COUPON_ID, code: "TESTCODE10", discount_halalas: 37900, list_net_halalas: 379000 }, user_email: "x@example.test" }
      : { value: {} },
  }));
  const r = await readReceiptWith(rls.client, admin.client, USER, CARD);
  assert.deepEqual(r.discount, { kind: "coupon", code: "TESTCODE10", listNetHalalas: 379000, discountHalalas: 37900 });
  assert.ok(r.order && !("coupon" in r.order) && !("founder_discount" in r.order), "the discount never rides on the order object");
  assert.ok(!JSON.stringify(r).includes(COUPON_ID) && !JSON.stringify(r).includes("x@example.test"));
  // a failed masked read: no discount (and the receipt still shows)
  const broken = fakeDb(q => q.table === "payment_orders" ? { error: { code: "TEST_META_2" } } : { data: { value: {} } });
  const quiet = console.error;
  console.error = () => {};
  try {
    const b = await readReceiptWith(rls.client, broken.client, USER, CARD);
    assert.ok(b.order);
    assert.equal(b.discount, null);
  } finally {
    console.error = quiet;
  }
  // the staff invoice reads it in its one service query
  const staff = fakeDb(q => ({
    data: q.table === "payment_orders"
      ? { id: CARD, status: "paid", net_halalas: 322150, founder_discount: { pct: 15, discount_halalas: 56850, list_net_halalas: 379000 }, coupon: null }
      : { value: {} },
  }));
  const s = await readOrderAsStaffWith(staff.client, CARD);
  assert.deepEqual(s.discount, { kind: "founder", code: null, listNetHalalas: 379000, discountHalalas: 56850 });
  assert.ok(s.order && !("coupon" in s.order) && !("founder_discount" in s.order));
  assert.match(staff.log.find(x => x.table === "payment_orders")?.columns ?? "", /,coupon:metadata->coupon,founder_discount:metadata->founder_discount,annual_discount:metadata->annual_discount,seller_snapshot:metadata->seller_snapshot,seat_count:metadata->library_seats->count,bank_reference:metadata->>bank_reference_typed$/);
});
test("r33: a bank-transfer renewal's receipt carries the transfer's reference, for the customer and for staff", async () => {
  const rls = fakeDb(() => ({ data: { id: CARD, status: "paid" } }));
  const rows = (extra: object) => fakeDb(q => ({ data: q.table === "payment_orders" ? { id: CARD, status: "paid", ...extra } : { value: {} } }));
  assert.equal((await readReceiptWith(rls.client, rows({ bank_reference: "FT-1" }).client, USER, CARD)).order?.bank_reference, "FT-1");
  assert.equal((await readOrderAsStaffWith(rows({ bank_reference: "FT-1" }).client, CARD)).order?.bank_reference, "FT-1");
  for (const none of [{}, { bank_reference: null }, { bank_reference: " " }]) {
    const a = await readReceiptWith(rls.client, rows(none).client, USER, CARD);
    const b = await readOrderAsStaffWith(rows(none).client, CARD);
    assert.ok(a.order && b.order && !("bank_reference" in a.order) && !("bank_reference" in b.order));
  }
});
test("receipt: an absent order stops at the RLS read; a failed card-details read degrades, not fails", async (t) => {
  const log = errors(t);
  const absent = fakeDb(() => ({ data: null }));
  const unused = fakeDb(() => ({}));
  assert.equal((await readReceiptWith(absent.client, unused.client, USER, CARD)).order, null);
  assert.equal(unused.log.length, 0);
  const rls = fakeDb(() => ({ data: { id: CARD, status: "paid" } }));
  const admin = fakeDb(q => q.table === "payment_orders" ? { error: { code: "TEST_META_1" } } : { data: { value: {} } });
  const r = await readReceiptWith(rls.client, admin.client, USER, CARD);
  assert.ok(r.order && !r.unavailable);
  assert.equal(r.order.last_four, null);
  assert.match(logged(log), /TEST_META_1/);
  const broken = fakeDb(() => ({ error: { code: "TEST_ORDER_1" } }));
  assert.equal((await readReceiptWith(broken.client, unused.client, USER, CARD)).unavailable, true);
  assert.match(logged(log), /TEST_ORDER_1/);
});

test("Task F fix round 1: billing attaches each top-up's credited points from its purchase lot, best-effort", async (t) => {
  const TOP = "00000000-0000-0000-0000-0000000000aa";
  const PLAN = "00000000-0000-0000-0000-0000000000bb";
  const rows = [{ id: TOP, item_id: "topup-1000", status: "paid" }, { id: PLAN, item_id: "lawyer-pro", status: "paid" }];
  const db = fakeDb(q => {
    if (q.table === "points_balance") return { data: 0 };
    if (q.table === "payment_orders") return { data: rows };
    if (q.table === "points_lots" && q.columns === "order_id,points_total") return { data: [{ order_id: TOP, points_total: 1250 }] };
    return { data: [] };
  });
  const r = await getBillingWith(db.client, USER);
  assert.equal(r.status, 200);
  const orders = (r.body as { orders: Array<{ id: string; credited_points?: number }> }).orders;
  assert.equal(orders.find(o => o.id === TOP)?.credited_points, 1250);
  assert.ok(!("credited_points" in (orders.find(o => o.id === PLAN) ?? {})));
  const lotQ = db.log.find(q => q.table === "points_lots" && q.columns === "order_id,points_total");
  assert.ok(lotQ && has(lotQ, "eq", "user_id", USER) && has(lotQ, "eq", "source", "purchase"));
  assert.ok(lotQ.filters.some(f => f[0] === "in" && f[1] === "order_id" && JSON.stringify(f[2]) === JSON.stringify([TOP])), "only top-up orders are looked up");

  // the lot read failing never fails the page: the order keeps the book label
  errors(t);
  const broken = fakeDb(q => {
    if (q.table === "points_balance") return { data: 0 };
    if (q.table === "payment_orders") return { data: rows };
    if (q.table === "points_lots" && q.columns === "order_id,points_total") return { error: { code: "42703" } };
    return { data: [] };
  });
  const r2 = await getBillingWith(broken.client, USER);
  assert.equal(r2.status, 200);
  assert.ok((r2.body as { orders: object[] }).orders.every(o => !("credited_points" in o)));
});
test("Task F fix round 1: a top-up receipt reads the points its lot credited; other receipts never query lots", async () => {
  const rls = fakeDb(q => ({ data: q.table === "points_lots" ? [{ order_id: CARD, points_total: 1250 }] : { id: CARD, item_id: "topup-1000", status: "paid" } }));
  const admin = fakeDb(q => ({ data: q.table === "payment_orders" ? { payment_method: { last_four: "1111" } } : { value: {} } }));
  const result = await readReceiptWith(rls.client, admin.client, USER, CARD);
  assert.equal(result.order?.credited_points, 1250);
  const lotQ = rls.log.find(q => q.table === "points_lots");
  assert.ok(lotQ && has(lotQ, "eq", "user_id", USER) && has(lotQ, "eq", "source", "purchase"));
  assert.ok(!admin.log.some(q => q.table === "points_lots"), "the lot is read through RLS, not the service client");
});

test("l7: the lots carry their wallet; before 20261127_40 (42703) they are read again without it, never a failed page", async () => {
  const LOT = { id: "lot-1", source: "plan", points_total: 300, points_left: 300, expires_at: "2027-11-20T00:00:00.000Z", created_at: "2026-11-20T00:00:00.000Z" };
  const withWallet = fakeDb(q => {
    if (q.table === "points_balance") return { data: 300 };
    if (q.table === "points_lots") return { data: [{ ...LOT, wallet_scope: "library_agent" }] };
    return { data: [] };
  });
  const r = await getBillingWith(withWallet.client, USER);
  assert.equal(r.status, 200);
  assert.equal((r.body as { lots: Array<{ wallet_scope?: string }> }).lots[0].wallet_scope, "library_agent");
  assert.match(withWallet.log.find(q => q.table === "points_lots")?.columns ?? "", /,wallet_scope$/);

  const before = fakeDb(q => {
    if (q.table === "points_balance") return { data: 300 };
    if (q.table === "points_lots") return q.columns?.includes("wallet_scope") ? { error: { code: "42703" } } : { data: [LOT] };
    return { data: [] };
  });
  const r2 = await getBillingWith(before.client, USER);
  assert.equal(r2.status, 200);
  assert.equal((r2.body as { lots: unknown[] }).lots.length, 1);
});

// Review note S1-d: the invoice shows the seller it was issued with
// (metadata.seller_snapshot, 20270106_20), today's settings only without one.
const SNAP_A = { company: { legal_name_ar: "شركة أ", cr_number: "1010000001", vat_number: "300000000000003", address_ar: "الرياض" }, taken_at: "2026-12-11T10:00:00Z" };
const NOW_B = { legal_name_ar: "شركة ب", cr_number: "1010000002", vat_number: "300000000000013", address_ar: "جدة" };
test("S1-d: the user's receipt shows the order's seller snapshot, not today's billing_company", async () => {
  const rls = fakeDb(() => ({ data: { id: CARD, status: "paid" } }));
  const admin = fakeDb(q => ({ data: q.table === "payment_orders" ? { payment_method: { last_four: "1111" }, seller_snapshot: SNAP_A } : { value: NOW_B } }));
  const r = await readReceiptWith(rls.client, admin.client, USER, CARD);
  assert.deepEqual(r.company, SNAP_A.company);
  assert.ok(r.order && !("seller_snapshot" in r.order), "the snapshot never rides on the order object");
  // issued with no seller data: stays without one
  const none = fakeDb(q => ({ data: q.table === "payment_orders" ? { seller_snapshot: { company: null, taken_at: "x" } } : { value: NOW_B } }));
  assert.equal((await readReceiptWith(rls.client, none.client, USER, CARD)).company, null);
});
test("S1-d: an invoice with no snapshot (issued before 20270106_20) shows today's billing_company, as before", async () => {
  const rls = fakeDb(() => ({ data: { id: CARD, status: "paid" } }));
  const admin = fakeDb(q => ({ data: q.table === "payment_orders" ? { payment_method: null, seller_snapshot: null } : { value: NOW_B } }));
  assert.deepEqual((await readReceiptWith(rls.client, admin.client, USER, CARD)).company, NOW_B);
});
test("S1-d: the staff invoice shows the order's seller snapshot too, read in the same service query", async () => {
  const admin = fakeDb(q => ({ data: q.table === "payment_orders" ? { id: CARD, status: "paid", payment_method: { last_four: "2222" }, seller_snapshot: SNAP_A } : { value: NOW_B } }));
  const r = await readOrderAsStaffWith(admin.client, CARD);
  assert.deepEqual(r.company, SNAP_A.company);
  assert.equal(r.order?.last_four, "2222");
  assert.ok(r.order && !("seller_snapshot" in r.order) && !("payment_method" in r.order));
  const q = admin.log.find(x => x.table === "payment_orders");
  assert.match(q?.columns ?? "", /,seller_snapshot:metadata->seller_snapshot,seat_count:metadata->library_seats->count,bank_reference:metadata->>bank_reference_typed$/);
  const before = fakeDb(x => ({ data: x.table === "payment_orders" ? { id: CARD, status: "paid", seller_snapshot: null } : { value: NOW_B } }));
  assert.deepEqual((await readOrderAsStaffWith(before.client, CARD)).company, NOW_B);
});
