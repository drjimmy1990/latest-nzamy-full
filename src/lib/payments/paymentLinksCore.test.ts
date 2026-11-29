/**
 * paymentLinksCore.test.ts — T-L20-08 against a fake service client and a
 * fake Moyasar gateway (never the live API):
 *   (١) create → Moyasar's url, the row stored, success_url carries ref + token;
 *   (٢) sync / webhook → 'paid' applied with the re-fetched amount, currency
 *       and mode; the paid notice once (newly_paid), nothing about subscriptions;
 *   (٣) cancel an open link calls cancelInvoice; a paid one is 409 with no
 *       call; a link paid a moment ago is marked paid, not canceled;
 *   (٤) a link of the other mode is never fetched with this mode's key.
 * The super-admin gate (401/403) is pinned in paymentLinksRoutes.test.ts; the
 * SQL (row lock, receipt once, mismatch refused) in Docker
 * (supabase/tests/rls/l20_admin_payment_links.test.sql).
 *
 * NEGATIVE CONTROL: make cancelPaymentLinkWith skip its re-fetch (call
 * cancelInvoice straight away) → "a link paid a moment ago is marked paid and
 * the cancel is 409" fails.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { fakeDb, type FakeHandler, type FakeQuery } from "./fakeDb.test-helper.ts";
import type { MoyasarInvoice, MoyasarResult } from "./moyasarClient.ts";
import {
  cancelPaymentLinkWith,
  createPaymentLinkWith,
  handleInvoiceEventWith,
  publicTokenMatches,
  resultPageShouldSync,
  syncPaymentLinkWith,
  type CoreDeps,
  type PaymentLinkGateway,
  type PaymentLinkRow,
} from "./paymentLinksCore.ts";
import type { CreateLinkValue } from "./paymentLinks.ts";

const LINK_ID = "00000000-0000-0000-0000-00000000b001";
const ACTOR = "00000000-0000-0000-0000-0000000a2001";
const TOKEN = "0123456789abcdef0123456789abcdef";

const row = (over: Partial<PaymentLinkRow> = {}): PaymentLinkRow => ({
  id: LINK_ID, reference_code: "NZY-PAY-2026-0001", purpose: "consultation", title: "استشارة", description: "استشارة قانونية",
  internal_notes: null, customer_name: "عميل تجريبي", customer_phone: "966500000000", customer_email: null, user_id: null,
  service_request_id: null, subtotal_halalas: 10000, vat_mode: "exclusive", vat_rate: 0.15, vat_halalas: 1500,
  total_halalas: 11500, currency: "SAR", moyasar_invoice_id: "inv_1", moyasar_payment_id: null,
  payment_url: "https://checkout.example.invalid/i/1", mode: "test", status: "initiated", failure_message: null,
  review_note: null, expires_at: null, paid_at: null, receipt_number: null, created_by: ACTOR, canceled_at: null,
  last_synced_at: null, created_at: "2026-11-29T10:00:00Z", ...over,
});
const inv = (over: Partial<MoyasarInvoice> = {}): MoyasarInvoice => ({
  id: "inv_1", status: "initiated", amount: 11500, currency: "SAR", url: "https://checkout.example.invalid/i/1",
  description: null, expiredAt: null, metadata: {}, payments: [], createdAt: null, ...over,
});
const ok = <T>(data: T): MoyasarResult<T> => ({ ok: true, data });

function gateway(over: Partial<PaymentLinkGateway> = {}, mode: "test" | "live" = "test") {
  const calls: Array<[string, unknown]> = [];
  const g: PaymentLinkGateway = {
    mode,
    createInvoice: async (input) => { calls.push(["create", input]); return ok(inv()); },
    fetchInvoice: async (id) => { calls.push(["fetch", id]); return ok(inv()); },
    cancelInvoice: async (id) => { calls.push(["cancel", id]); return ok(inv({ status: "canceled" })); },
    setInvoiceMetadata: async (id, m) => { calls.push(["metadata", { id, m }]); return ok(inv()); },
    ...over,
  };
  return { g, calls };
}

function deps(handler: FakeHandler, g: PaymentLinkGateway | null) {
  const { client, log } = fakeDb(handler);
  const paid: PaymentLinkRow[] = [];
  const d: CoreDeps = { admin: client, gateway: async () => g, onPaid: async (l) => { paid.push(l); }, now: () => new Date("2026-11-29T10:00:00Z") };
  return { d, log, paid };
}

const rpcs = (log: FakeQuery[]) => log.filter((q) => q.op === "rpc");
const VALUE: CreateLinkValue = {
  purpose: "consultation", title: "استشارة", description: "استشارة قانونية", internalNotes: null, customerName: "عميل تجريبي",
  customerPhone: "966500000000", customerEmail: null, userId: null, serviceRequestId: null, amountHalalas: 10000,
  vatMode: "exclusive", expiresInHours: 72,
};

test("(١) create: the row first, then POST /v1/invoices with the total and a success_url carrying ref + token", async () => {
  const { g, calls } = gateway();
  const { d, log } = deps((q) => {
    if (q.table === "admin_payment_links" && q.op === "insert") return { data: { id: LINK_ID, reference_code: "NZY-PAY-2026-0001", public_token: TOKEN } };
    if (q.table === "admin_payment_links" && q.op === "select") return { data: row() };
    return { data: null };
  }, g);
  const r = await createPaymentLinkWith(d, { value: VALUE, actorId: ACTOR, origin: "https://nezamy.sa", vatRegistered: true });
  assert.equal(r.status, 201);
  assert.equal(r.body.payment_url, "https://checkout.example.invalid/i/1");
  assert.equal(r.body.reference_code, "NZY-PAY-2026-0001");

  const insert = log.find((q) => q.op === "insert")!.payload as Record<string, unknown>;
  assert.equal(insert.subtotal_halalas, 10000);
  assert.equal(insert.vat_halalas, 1500);
  assert.equal(insert.total_halalas, 11500);
  assert.equal(insert.mode, "test", "the row takes the gateway's mode");
  assert.equal(insert.created_by, ACTOR);
  assert.equal(insert.expires_at, "2026-12-02T10:00:00.000Z", "72 hours");

  const create = calls.find(([k]) => k === "create")![1] as Record<string, unknown>;
  assert.equal(create.amountHalalas, 11500);
  assert.equal(create.successUrl, `https://nezamy.sa/payments/link-result?ref=NZY-PAY-2026-0001&t=${TOKEN}`);
  assert.match(String(create.description), /NZY-PAY-2026-0001/);
  const update = log.find((q) => q.op === "update")!.payload as Record<string, unknown>;
  assert.deepEqual(update, { moyasar_invoice_id: "inv_1", payment_url: "https://checkout.example.invalid/i/1" });
  const meta = calls.find(([k]) => k === "metadata")![1] as { m: Record<string, unknown> };
  assert.equal(meta.m.source, "admin_payment_link");
  assert.equal(meta.m.link_id, LINK_ID);
  // never a subscription, an order, points or a grant
  assert.deepEqual([...new Set(log.map((q) => q.table))], ["admin_payment_links"]);
});

test("create: no VAT number saved → no VAT; Moyasar refusing → the row 'failed' and a 502; gateway off → 503 with nothing written", async () => {
  {
    const { g } = gateway();
    const { d, log } = deps((q) => (q.op === "insert" ? { data: { id: LINK_ID, reference_code: "NZY-PAY-2026-0001", public_token: TOKEN } } : { data: row() }), g);
    await createPaymentLinkWith(d, { value: VALUE, actorId: ACTOR, origin: "https://nezamy.sa", vatRegistered: false });
    const insert = log.find((q) => q.op === "insert")!.payload as Record<string, unknown>;
    assert.equal(insert.vat_halalas, 0);
    assert.equal(insert.total_halalas, 10000);
  }
  {
    const { g } = gateway({ createInvoice: async () => ({ ok: false, status: 400, type: "invalid_request_error", message: "amount is invalid" }) });
    const { d, log } = deps((q) => (q.op === "insert" ? { data: { id: LINK_ID, reference_code: "NZY-PAY-2026-0001", public_token: TOKEN } } : { data: null }), g);
    const r = await createPaymentLinkWith(d, { value: VALUE, actorId: ACTOR, origin: "https://nezamy.sa", vatRegistered: true });
    assert.equal(r.status, 502);
    assert.equal(r.body.id, LINK_ID);
    const upd = log.find((q) => q.op === "update")!.payload as Record<string, unknown>;
    assert.equal(upd.status, "failed");
    assert.match(String(upd.failure_message), /amount is invalid/);
  }
  {
    const { d, log } = deps(() => ({ data: null }), null);
    const r = await createPaymentLinkWith(d, { value: VALUE, actorId: ACTOR, origin: "https://nezamy.sa", vatRegistered: true });
    assert.equal(r.status, 503);
    assert.equal(log.length, 0);
  }
});

test("create: an invoice for another amount is canceled at Moyasar and never handed out", async () => {
  const { g, calls } = gateway({ createInvoice: async () => ok(inv({ amount: 100 })) });
  const { d, log } = deps((q) => (q.op === "insert" ? { data: { id: LINK_ID, reference_code: "NZY-PAY-2026-0001", public_token: TOKEN } } : { data: null }), g);
  const r = await createPaymentLinkWith(d, { value: VALUE, actorId: ACTOR, origin: "https://nezamy.sa", vatRegistered: true });
  assert.equal(r.status, 502);
  assert.equal("payment_url" in r.body, false);
  assert.ok(calls.some(([k]) => k === "cancel"));
  assert.equal((log.find((q) => q.op === "update")!.payload as Record<string, unknown>).status, "failed");
});

test("(٢) sync of a paid invoice applies 'paid' with Moyasar's amount, currency and the key's mode; the notice once", async () => {
  const paidInvoice = inv({ status: "paid", payments: [{ id: "pay_ok", status: "paid", amount: 11500, currency: "SAR", metadata: {}, source: { type: "mada" }, invoice_id: "inv_1", refunded: 0, captured: 0, createdAt: "2026-11-29T11:00:00Z" }] });
  const { g } = gateway({ fetchInvoice: async () => ok(paidInvoice) });
  let newly = true;
  const { d, log, paid } = deps((q) => {
    if (q.op === "rpc") {
      const answer = newly ? { result: "paid", newly_paid: true, receipt_number: "NZ-2026-000042" } : { result: "already", newly_paid: false };
      newly = false;
      return { data: answer };
    }
    if (q.op === "select") return { data: row() };
    return { data: null };
  }, g);
  const first = await syncPaymentLinkWith(d, LINK_ID, ACTOR);
  assert.equal(first.status, 200);
  assert.equal(first.changed, true);
  const args = rpcs(log)[0];
  assert.equal(args.table, "admin_payment_link_apply");
  assert.deepEqual(args.payload, {
    p_link: LINK_ID, p_status: "paid", p_payment_id: "pay_ok", p_paid_at: "2026-11-29T11:00:00Z",
    p_amount: 11500, p_currency: "SAR", p_mode: "test", p_actor: ACTOR,
  });
  const second = await syncPaymentLinkWith(d, LINK_ID, ACTOR);
  assert.equal(second.changed, false);
  assert.equal(paid.length, 1, "the paid notice goes out once");
  assert.deepEqual([...new Set(log.map((q) => q.table))].sort(), ["admin_payment_link_apply", "admin_payment_links"]);
});

test("sync: a mismatch is a 409 for review; Moyasar's error a 502; a link never sent to Moyasar a 409", async () => {
  {
    const { g } = gateway({ fetchInvoice: async () => ok(inv({ status: "paid", amount: 100 })) });
    const { d, paid } = deps((q) => (q.op === "rpc" ? { data: { result: "mismatch", newly_paid: false } } : { data: row() }), g);
    const r = await syncPaymentLinkWith(d, LINK_ID, ACTOR);
    assert.equal(r.status, 409);
    assert.equal(paid.length, 0);
  }
  {
    const { g } = gateway({ fetchInvoice: async () => ({ ok: false, status: 404, type: "record_not_found", message: "not found" }) });
    const { d, log } = deps(() => ({ data: row() }), g);
    const r = await syncPaymentLinkWith(d, LINK_ID, ACTOR);
    assert.equal(r.status, 502);
    assert.equal(rpcs(log).length, 0, "a 404 is never read as expired or failed");
  }
  {
    const { g, calls } = gateway();
    const { d } = deps(() => ({ data: row({ moyasar_invoice_id: null, status: "failed" }) }), g);
    assert.equal((await syncPaymentLinkWith(d, LINK_ID, ACTOR)).status, 409);
    assert.equal(calls.length, 0);
  }
});

test("l20 fixer (review L-5): a failed ask of Moyasar stamps last_synced_at, so the result page waits 15 s before asking again", async () => {
  const NOW = new Date("2026-11-29T10:00:00Z");
  for (const fetchInvoice of [
    async () => ({ ok: false as const, status: 0, type: "timeout", message: "x" }),
    async () => ({ ok: false as const, status: 500, type: "api_error", message: "x" }),
    async () => ok(inv({ id: "inv_other" })),
  ]) {
    const { g } = gateway({ fetchInvoice });
    const { d, log } = deps(() => ({ data: row({ mode: "test" }) }), g);
    const r = await syncPaymentLinkWith(d, LINK_ID, null);
    assert.equal(r.status, 502);
    const stamps = log.filter((q) => q.table === "admin_payment_links" && q.op === "update");
    assert.equal(stamps.length, 1, "one stamp");
    assert.deepEqual(stamps[0].payload, { last_synced_at: NOW.toISOString() }, "only the sync time, nothing else");
    assert.deepEqual(stamps[0].filters, [["eq", "id", LINK_ID]]);
    assert.equal(rpcs(log).length, 0, "nothing applied");
    // the page's limiter now holds for 15 s after the failed ask
    const stamped = row({ last_synced_at: NOW.toISOString() });
    assert.equal(resultPageShouldSync(stamped, new Date(NOW.getTime() + 5_000)), false);
    assert.equal(resultPageShouldSync(stamped, new Date(NOW.getTime() + 15_000)), true);
  }
  // a failed stamp never changes the reply
  {
    const { g } = gateway({ fetchInvoice: async () => ({ ok: false as const, status: 0, type: "timeout", message: "x" }) });
    const { d } = deps((q) => (q.op === "update" ? { error: { code: "08006" } } : { data: row() }), g);
    assert.equal((await syncPaymentLinkWith(d, LINK_ID, null)).status, 502);
  }
  // negative control: a successful ask writes no stamp of its own (admin_payment_link_apply stamps it)
  {
    const { g } = gateway();
    const { d, log } = deps((q) => (q.op === "rpc" ? { data: { result: "unchanged", newly_paid: false } } : { data: row() }), g);
    assert.equal((await syncPaymentLinkWith(d, LINK_ID, null)).status, 200);
    assert.equal(log.filter((q) => q.table === "admin_payment_links" && q.op === "update").length, 0);
    assert.equal(rpcs(log).length, 1);
  }
});

test("(٤) a link of the other mode is never fetched with this mode's key", async () => {
  const { g, calls } = gateway({}, "live");
  const { d } = deps(() => ({ data: row({ mode: "test" }) }), g);
  const s = await syncPaymentLinkWith(d, LINK_ID, ACTOR);
  assert.equal(s.status, 409);
  assert.match(String(s.body.error), /التجريبي/);
  const c = await cancelPaymentLinkWith(d, LINK_ID, ACTOR);
  assert.equal(c.status, 409);
  assert.equal(calls.length, 0);
});

test("(٣) cancel: a paid link is 409 with no call to Moyasar", async () => {
  for (const status of ["paid", "refunded", "voided"] as const) {
    const { g, calls } = gateway();
    const { d, log } = deps(() => ({ data: row({ status, receipt_number: "NZ-2026-000042" }) }), g);
    const r = await cancelPaymentLinkWith(d, LINK_ID, ACTOR);
    assert.equal(r.status, 409, status);
    assert.equal(r.body.error, "لا يمكن إلغاء رابط مدفوع");
    assert.equal(calls.length, 0);
    assert.equal(rpcs(log).length, 0);
  }
});

test("(٣) cancel an open link: re-fetch, PUT …/cancel, then 'canceled' with the actor", async () => {
  const { g, calls } = gateway();
  let canceled = false;
  const { d, log } = deps((q) => {
    if (q.op === "rpc") { canceled = true; return { data: { result: "changed", status: "canceled" } }; }
    if (q.op === "select") return { data: row(canceled ? { status: "canceled" } : {}) };
    return { data: null };
  }, g);
  const r = await cancelPaymentLinkWith(d, LINK_ID, ACTOR);
  assert.equal(r.status, 200);
  assert.equal(r.canceled, true);
  assert.deepEqual(calls.map(([k]) => k), ["fetch", "cancel"]);
  const p = rpcs(log)[0].payload as Record<string, unknown>;
  assert.equal(p.p_status, "canceled");
  assert.equal(p.p_actor, ACTOR);
});

test("(٣) a link paid a moment ago is marked paid and the cancel is 409 — cancelInvoice is never called", async () => {
  const { g, calls } = gateway({ fetchInvoice: async (id) => { calls.push(["fetch", id]); return ok(inv({ status: "paid" })); } });
  let paidNow = false;
  const { d, log, paid } = deps((q) => {
    if (q.op === "rpc") { paidNow = true; return { data: { result: "paid", newly_paid: true, receipt_number: "NZ-2026-000043" } }; }
    if (q.op === "select") return { data: row(paidNow ? { status: "paid", receipt_number: "NZ-2026-000043", paid_at: "2026-11-29T11:00:00Z" } : {}) };
    return { data: null };
  }, g);
  const r = await cancelPaymentLinkWith(d, LINK_ID, ACTOR);
  assert.equal(r.status, 409);
  assert.equal(calls.some(([k]) => k === "cancel"), false);
  assert.equal((rpcs(log)[0].payload as Record<string, unknown>).p_status, "paid");
  assert.equal(paid.length, 1);
});

test("cancel: Moyasar not confirming 'canceled' leaves the link as it was (502)", async () => {
  const { g } = gateway({ cancelInvoice: async () => ok(inv({ status: "initiated" })) });
  const { d } = deps((q) => (q.op === "rpc" ? { data: { result: "kept", status: "initiated" } } : { data: row() }), g);
  const r = await cancelPaymentLinkWith(d, LINK_ID, ACTOR);
  assert.equal(r.status, 502);
});

test("webhook branch: not one of our invoices, or the table not there yet → not handled (the order path runs)", async () => {
  const { g, calls } = gateway();
  {
    const { d } = deps(() => ({ data: null }), g);
    assert.deepEqual(await handleInvoiceEventWith(d, "inv_other"), { handled: false });
  }
  for (const code of ["42P01", "PGRST205"]) {
    const { d } = deps(() => ({ error: { code } }), g);
    assert.deepEqual(await handleInvoiceEventWith(d, "inv_1"), { handled: false }, code);
  }
  {
    const { d } = deps(() => ({ error: { code: "57014" } }), g);
    assert.deepEqual(await handleInvoiceEventWith(d, "inv_1"), { handled: true, label: "pending:link_lookup_failed", status: 503 });
  }
  assert.equal(calls.length, 0);
});

test("webhook branch: ours → the invoice is re-fetched and applied; Moyasar down → 503 so it retries", async () => {
  {
    const { g, calls } = gateway({ fetchInvoice: async (id) => { calls.push(["fetch", id]); return ok(inv({ status: "paid" })); } });
    const { d, log } = deps((q) => (q.op === "rpc" ? { data: { result: "paid", newly_paid: true } } : { data: row() }), g);
    const r = await handleInvoiceEventWith(d, "inv_1");
    assert.deepEqual(r, { handled: true, label: "link:paid", status: 200 });
    assert.deepEqual(calls, [["fetch", "inv_1"]]);
    assert.equal(rpcs(log).length, 1);
  }
  {
    const { g } = gateway({ fetchInvoice: async () => ({ ok: false, status: 0, type: "timeout", message: "x" }) });
    const { d } = deps(() => ({ data: row() }), g);
    assert.deepEqual(await handleInvoiceEventWith(d, "inv_1"), { handled: true, label: "pending:link_fetch_failed", status: 503 });
  }
  {
    const { d } = deps(() => ({ data: row() }), null);
    assert.deepEqual(await handleInvoiceEventWith(d, "inv_1"), { handled: true, label: "pending:link_gateway_off", status: 503 });
  }
  {
    const { g } = gateway({}, "live");
    const { d } = deps(() => ({ data: row({ mode: "test" }) }), g);
    assert.deepEqual(await handleInvoiceEventWith(d, "inv_1"), { handled: true, label: "link:mode_mismatch", status: 200 });
  }
});

test("the result page: the token must match; it re-asks Moyasar at most every 15 s and only while open", () => {
  assert.equal(publicTokenMatches(TOKEN, TOKEN), true);
  assert.equal(publicTokenMatches(TOKEN.replace("0", "1"), TOKEN), false);
  assert.equal(publicTokenMatches("", TOKEN), false);
  assert.equal(publicTokenMatches(TOKEN, undefined), false);
  const now = new Date("2026-11-29T10:00:30Z");
  assert.equal(resultPageShouldSync(row({ last_synced_at: null }), now), true);
  assert.equal(resultPageShouldSync(row({ last_synced_at: "2026-11-29T10:00:20Z" }), now), false);
  assert.equal(resultPageShouldSync(row({ last_synced_at: "2026-11-29T10:00:10Z" }), now), true);
  assert.equal(resultPageShouldSync(row({ status: "paid" }), now), false);
  assert.equal(resultPageShouldSync(row({ moyasar_invoice_id: null }), now), false);
});
