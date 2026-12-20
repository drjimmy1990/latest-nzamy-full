/**
 * librarySeatRenewal.test.ts — release 33, track A (owner v10, 19 Dec 2026, R30
 * Q9: «تثبيت سعر المقعد الإضافي عند تجديده»): an extra library seat is renewed at
 * the price it was bought at, for its holder. The browser names the seat only;
 * the database says whether it is due and what it cost (20270122_11).
 *
 * Run: node --test src/lib/payments/librarySeatRenewal.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { fakeDb, has, RANKS, type FakeQuery } from "./fakeDb.test-helper.ts";
import { startCheckoutWith, type CheckoutDeps, type CheckoutInput } from "./checkoutCore.ts";
import { parseCheckoutBody } from "./checkoutRules.ts";
import { checkoutRequestBody } from "./checkoutView.ts";
import { LIBRARY_SEATS_BAD_COUNT_AR, LIBRARY_SEATS_PENDING_AR, LIBRARY_SEATS_READ_FAILED_AR, librarySeatCheckoutNotes } from "./librarySeatCheckout.ts";
import { SEAT_RENEWAL_CHANGED_AR, SEAT_RENEWAL_UNAVAILABLE_AR, parseRenewSeatQuery, quoteSeatRenewal } from "./librarySeatRenewal.ts";
import { grantPurchase, type GrantLibraryFn } from "./grantPurchase.ts";
import { readManagedSeats } from "./librarySeatManage.ts";
import { paymentResultView } from "./resultView.ts";
import { librarySeatsCheckoutHref, librarySeatsPaidNoticeAr } from "../pricing/librarySeats.ts";

const NOW = new Date("2027-12-01T08:00:00.000Z");
const USER = "00000000-0000-0000-0000-00000000b0b1";
const ENTITY = "00000000-0000-0000-0000-00000000e001";
const ORDER = "00000000-0000-0000-0000-00000000b0c1";
const SEAT = "00000000-0000-0000-0000-0000000005e1";

type Row = { seat_id: string; state: string; position: number; price_sar: number | null; ends_at: string; opens_on: string; closes_on: string };
const row = (over: Partial<Row> = {}): Row => ({
  seat_id: SEAT, state: "due", position: 2, price_sar: 4990, ends_at: "2028-01-05T08:00:00+00:00", opens_on: "2027-11-06", closes_on: "2028-02-04", ...over,
});
interface Opts { kind?: string; rows?: Row[]; rowsErr?: string; bundle?: boolean; bundleErr?: string; reserve?: string }

function run(opts: Opts = {}, over: Partial<CheckoutInput> = {}) {
  const intents: Array<{ amountHalalas: number }> = [];
  const fake = fakeDb((q) => {
    if (q.table === "profiles") return { data: { user_type: opts.kind === "firm" ? "firm" : "corporate" } };
    if (q.table === "library_seat_entity_of") return { data: [{ entity_kind: opts.kind ?? "business", entity_id: ENTITY }] };
    if (q.table === "library_seat_renewals") return opts.rowsErr ? { error: { code: opts.rowsErr } } : { data: opts.rows ?? [row()] };
    if (q.table === "library_seats_held") return { data: 9 };
    if (q.table === "library_seats") return opts.bundleErr ? { error: { code: opts.bundleErr } } : { data: opts.bundle ? [{ order_id: "b", starts_at: "2027-06-01T00:00:00.000Z" }] : [] };
    if (q.table === "payment_orders" && q.op === "select" && has(q, "in", "id")) return { data: [{ id: "b", status: "paid", live: true, metadata: {} }] };
    if (q.table === "library_seat_reserve") return { data: opts.reserve ?? "reserved" };
    if (q.table === "payment_orders" && q.op === "insert") return { data: { id: ORDER } };
    if (q.table === "payment_orders" && q.op === "update") return { data: [{ id: ORDER }] };
    if (q.table === "payment_orders" || q.table === "subscriptions" || q.table === "founder_seats") return { data: [] };
    return { data: null };
  });
  const client = {
    async listPaymentsByOrder() { return { ok: true as const, data: [] }; },
    async createIntent(i: { amountHalalas: number }) { intents.push(i); return { ok: true as const, data: { id: "pi", clientSecret: "cs", expiresAt: null } }; },
    async cancelIntent(id: string) { return { ok: true as const, data: { id, status: "canceled" } }; },
  } as unknown as CheckoutDeps["client"];
  const reply = startCheckoutWith({ admin: fake.client, client, now: () => NOW, ranks: RANKS }, {
    vatPercent: 15, user: { id: USER, email: "buyer@example.test" }, itemId: "library-seats", billing: "yearly", seatCount: 1, renewSeatId: SEAT,
    origin: "https://nezamy.sa", publishableKey: "pk_test_x", ...over,
  });
  return { fake, intents, reply };
}
type Order = { net_halalas: number; vat_halalas: number; total_halalas: number; metadata: { library_seats: Record<string, unknown> } };
const inserted = (log: FakeQuery[]) => log.find((q) => q.table === "payment_orders" && q.op === "insert")?.payload as Order | undefined;

test("the body names the seat by its id only; a bad id refuses it; the form sends it back unchanged", () => {
  const base = { itemId: "library-seats", billing: "yearly" as const, seatCount: 1 };
  assert.deepEqual(parseCheckoutBody({ ...base, renewSeatId: SEAT }), { ok: true, ...base, renewSeatId: SEAT });
  assert.deepEqual(parseCheckoutBody(base), { ok: true, ...base });
  for (const bad of ["x", 7, {}, `${SEAT}0`]) assert.deepEqual(parseCheckoutBody({ ...base, renewSeatId: bad }), { ok: false });
  assert.deepEqual(checkoutRequestBody("library-seats", "yearly", null, null, null, 1, SEAT), { ...base, renewSeatId: SEAT });
  assert.equal(librarySeatsCheckoutHref(1, SEAT), `/checkout?item=library-seats&billing=yearly&seats=1&renew=${SEAT}`);
  assert.deepEqual([parseRenewSeatQuery(undefined), parseRenewSeatQuery(SEAT), parseRenewSeatQuery("x"), parseRenewSeatQuery([SEAT])], [null, SEAT, "bad", "bad"]);
});

test("a renewal is charged what the seat was bought at, at its own place — not the next place's price", async () => {
  const r = run();
  assert.equal((await r.reply).status, 200);
  const order = inserted(r.fake.log);
  // nine seats are held: a new seat would be the tenth, at 3,990
  assert.deepEqual([order?.net_halalas, order?.vat_halalas, order?.total_halalas], [499_000, 74_850, 573_850]);
  assert.deepEqual(order?.metadata.library_seats, {
    entity_kind: "business", entity_id: ENTITY, count: 1, first_position: 2, last_position: 2, lines: [{ position: 2, sar: 4990 }], renews_seat_id: SEAT,
  });
  assert.equal(r.intents[0].amountHalalas, 573_850);
  assert.deepEqual(r.fake.log.find((q) => q.table === "library_seat_renewals")?.payload, { p_kind: "business", p_entity: ENTITY });
});

test("a seat bought at the bundle's 1,990 is renewed at 1,990, with or without the bundle running", async () => {
  for (const bundle of [true, false]) {
    const r = run({ kind: "firm", bundle, rows: [row({ price_sar: 1990 })] });
    assert.equal((await r.reply).status, 200);
    assert.equal(inserted(r.fake.log)?.net_halalas, 199_000);
    // kept, not given by a bundle that runs now: the bundle's refund review must not count it
    assert.equal(inserted(r.fake.log)?.metadata.library_seats.rate, undefined);
  }
});

test("a firm whose bundle runs now never pays more to renew than for a new seat (1,990)", async () => {
  const r = run({ kind: "firm", bundle: true, rows: [row({ price_sar: 4990 })] });
  assert.equal((await r.reply).status, 200);
  assert.equal(inserted(r.fake.log)?.net_halalas, 199_000);
  assert.equal(inserted(r.fake.log)?.metadata.library_seats.rate, "firm_bundle");
  assert.equal(inserted(r.fake.log)?.metadata.library_seats.kept_sar, 4990);
  const failed = run({ kind: "firm", bundleErr: "57014" });
  assert.deepEqual(await failed.reply, { status: 503, body: { error: LIBRARY_SEATS_READ_FAILED_AR } });
  assert.equal(inserted(failed.fake.log), undefined);
});

test("fix round (I6): after the bundle the seat returns to the price it was bought at; one bought at 1,990 stays there", () => {
  const seat = (keptSar: number) => [{ seatId: SEAT, state: "due", position: 2, keptSar, endsAt: "2028-01-05T08:00:00Z", opensOn: "", closesOn: "" }];
  const price = (keptSar: number, onBundle: boolean) => { const q = quoteSeatRenewal(seat(keptSar), SEAT, { onBundle }); return q.ok ? [q.lines[0].sar, q.meta.kept_sar ?? null] : null; };
  // the database answers 4,990 again after a year at 1,990 (r33a_seat_renewal.test.sql K3)
  assert.deepEqual(price(4990, true), [1990, 4990]);
  assert.deepEqual(price(4990, false), [4990, null]);
  assert.deepEqual([price(1990, true), price(1990, false)], [[1990, null], [1990, null]]);
  const note = (lowered: boolean) => librarySeatCheckoutNotes({ id: "library-seats", kind: "seats" }, { billing: "yearly", entityKind: "firm", lines: [{ position: 2, sar: 1990 }], renewal: { endsAt: "2028-01-05T08:00:00Z", lowered } }).join(" ");
  assert.match(note(true), /وإن جُدّد بعد انتهاء الباقة عاد إلى السعر الذي اشتُري به/);
  assert.doesNotMatch(note(false), /عاد إلى/);
});

test("not due, not his, no price, two seats, the SQL not run: a clear refusal and nothing written", async () => {
  for (const state of ["too_early", "too_late", "renewed", "closed", "bundle", "no_price", "odd"]) {
    const r = run({ rows: [row({ state, price_sar: state === "no_price" ? null : 4990 })] });
    const a = await r.reply;
    assert.equal(a.status, 409, state);
    assert.match(String((a.body as { error: string }).error), /[؀-ۿ]/, state);
    assert.equal(inserted(r.fake.log), undefined, state);
  }
  const stranger = run({ rows: [row({ seat_id: ORDER })] });
  assert.equal((await stranger.reply).status, 409);
  for (const price_sar of [null, 0, 12.5]) assert.equal((await run({ rows: [row({ price_sar })] }).reply).status, 409, String(price_sar));
  assert.deepEqual(await run({}, { seatCount: 2 }).reply, { status: 400, body: { error: LIBRARY_SEATS_BAD_COUNT_AR } });
  for (const code of ["PGRST202", "42883"]) assert.deepEqual(await run({ rowsErr: code }).reply, { status: 503, body: { error: SEAT_RENEWAL_UNAVAILABLE_AR } });
  assert.deepEqual(await run({ rowsErr: "57014" }).reply, { status: 503, body: { error: LIBRARY_SEATS_READ_FAILED_AR } });
});

test("the reservation decides under the lock: renewed meanwhile, or another order open — cancelled before any intent", async () => {
  for (const [reserve, error] of [["not_renewable", SEAT_RENEWAL_CHANGED_AR], ["pending", LIBRARY_SEATS_PENDING_AR]] as const) {
    const r = run({ reserve });
    assert.deepEqual(await r.reply, { status: 409, body: { error } });
    assert.equal(r.intents.length, 0);
  }
});

const noLibrary: GrantLibraryFn = async () => ({ ok: false, error: "none" });
const renewalOrder = { id: ORDER, user_id: USER, kind: "seats", item_id: "library-seats", billing: "yearly", metadata: { library_seats: { count: 1, renews_seat_id: SEAT } } };
test("fulfilment: a second payment for a renewed seat goes to the refund review, never to an endless retry", async () => {
  const grant = (answer: string) => grantPurchase({ admin: fakeDb((q) => (q.table === "library_seat_fulfil" ? { data: answer } : { data: null })).client, grantLibrary: noLibrary, ranks: RANKS }, renewalOrder, { now: NOW });
  assert.deepEqual(await grant("created"), { ok: true, alreadyEntitled: false });
  assert.deepEqual(await grant("already"), { ok: true, alreadyEntitled: false });
  assert.deepEqual(await grant("renewed"), { ok: true, alreadyEntitled: true });
  assert.equal((await grant("invalid")).ok, false);
});

test("the words after paying: renewed and still his; a second payment says it added nothing", () => {
  const ok = librarySeatsPaidNoticeAr({ count: 1, receiptNumber: "NZ-9", entityKind: "business", renewal: true });
  assert.match(ok.title, /جُدّد/);
  assert.doesNotMatch(ok.body, /غير مسندة بعد/);
  const order = { id: ORDER, kind: "seats", item_id: "library-seats", billing: "yearly", status: "paid", receipt_number: "NZ-9", seat_count: 1, seat_entity: "business", seat_renewal: SEAT };
  assert.equal(paymentResultView({ outcome: "granted" }, order).title, ok.title);
  const twice = paymentResultView({ outcome: "already_done", reason: "already_entitled" }, order);
  assert.match(twice.body, /جُدّد هذا المقعد بدفعة أخرى/);
  assert.equal(twice.tone, "review");
  assert.equal(paymentResultView({ outcome: "failed", reason: "declined" }, { ...order, status: "pending" }).retryHref, librarySeatsCheckoutHref(1, SEAT));
});

test("before paying: the price and why, the day the new year starts, the holder stays", () => {
  const notes = librarySeatCheckoutNotes({ id: "library-seats", kind: "seats" }, { billing: "yearly", entityKind: "business", lines: [{ position: 2, sar: 4990 }], renewal: { endsAt: "2028-01-05T08:00:00Z", lowered: false } });
  const text = notes.join("\n");
  assert.match(text, /تجديد المقعد رقم ٢: ٤٬٩٩٠ ر\.س قبل الضريبة/);
  assert.match(text, /٥ يناير ٢٠٢٨/);
  assert.match(text, /لصاحبه/);
  assert.doesNotMatch(text, /غير مسندة/);
});

test("the seats screen gets the due seats with the checkout's price, from the server, for the buyer only", async () => {
  const db = (opts: { owner?: string; err?: string } = {}) => fakeDb((q) => {
    if (q.table === "library_seat_managed_entity") return { data: [{ entity_kind: "business", entity_id: ENTITY, owner_user_id: opts.owner ?? USER }] };
    if (q.table === "library_seats_overview") return { data: { seats: [] } };
    if (q.table === "library_seat_renewals") return opts.err ? { error: { code: opts.err } } : { data: [row(), row({ seat_id: ORDER, state: "too_early" }), row({ seat_id: ENTITY, state: "no_price", price_sar: null })] };
    return { data: null };
  });
  const r = await readManagedSeats(db().client, USER);
  assert.deepEqual(r.body.renewals, [{ seatId: SEAT, priceSar: 4990, closesOn: "2028-02-04" }, { seatId: ENTITY, priceSar: null, closesOn: "2028-02-04" }]);
  assert.deepEqual((await readManagedSeats(db({ err: "PGRST202" }).client, USER)).body.renewals, []);
  assert.equal((await readManagedSeats(db({ err: "57014" }).client, USER)).body.renewals, null);
  // a managing partner manages the seats; he buys nothing
  assert.deepEqual((await readManagedSeats(db({ owner: ORDER }).client, USER)).body.renewals, []);
  const ui = readFileSync(new URL("../../components/payments/LibrarySeatsManager.tsx", import.meta.url), "utf8");
  assert.match(ui, /librarySeatsCheckoutHref\(1, seat\.id\)/);
  assert.match(ui, /formatSarAmount\(due\.priceSar, "ar"\)\} ر\.س قبل الضريبة/);
  const page = readFileSync(new URL("../../app/checkout/page.tsx", import.meta.url), "utf8");
  assert.match(page, /renewSeatId=\{renewSeatId\}/);
  assert.match(readFileSync(new URL("../../app/api/v1/payments/checkout/route.ts", import.meta.url), "utf8"), /renewSeatId: parsed\.renewSeatId \?\? null/);
  assert.match(readFileSync(new URL("../../app/payments/result/page.tsx", import.meta.url), "utf8"), /seat_renewal:metadata->library_seats->>renews_seat_id/);
  assert.match(readFileSync(new URL("./fulfillCore.ts", import.meta.url), "utf8"), /renewal: !!seatsOrder\?\.renews_seat_id, refundReview: granted\.alreadyEntitled/);
});
