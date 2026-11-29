/**
 * moyasarInvoices.test.ts — the Moyasar Invoices calls of moyasarClient.ts
 * (batch l20, L20-08), against a fake fetch. Never the live API.
 *
 * Checked against Moyasar's public Invoices API pages (2026-11-29):
 *   POST /v1/invoices            amount (>= 100), currency, description,
 *                                callback_url?, success_url?, back_url?, expired_at?
 *                                — no metadata field on create;
 *   GET  /v1/invoices/{id};
 *   PUT  /v1/invoices/{id}        {metadata};
 *   PUT  /v1/invoices/{id}/cancel no body.
 *
 * NEGATIVE CONTROL: change cancelInvoice's call("PUT", …) to call("POST", …)
 * in moyasarClient.ts → "cancelInvoice is PUT …/cancel with no body" fails;
 * add `metadata` to createInvoice's body → "createInvoice sends only the
 * documented fields" fails.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { INVOICE_METADATA_LIMITS, createMoyasarClient, invoiceMetadata } from "./moyasarClient.ts";
import type { MoyasarConfig } from "./moyasarConfig.ts";

// Placeholder test values only; they are never real keys.
const CFG: MoyasarConfig = {
  enabled: true,
  mode: "test",
  secretKey: "sk_test_placeholderSecret123",
  publishableKey: "pk_test_placeholderPublish123",
  webhookSecret: "whsec_placeholder_456",
};
const BASIC = `Basic ${Buffer.from(`${CFG.secretKey}:`).toString("base64")}`;

interface Call { url: string; init: RequestInit }

function fakeFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), init: init ?? {} };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  return { impl, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const header = (init: RequestInit, name: string) => new Headers(init.headers).get(name);

const INVOICE_ID = "0b7ac6a6-6ef3-4f3b-9d7a-1a1a1a1a1a1a";
const INVOICE = {
  id: INVOICE_ID,
  status: "initiated",
  amount: 11500,
  currency: "SAR",
  description: "استشارة قانونية — NZY-PAY-2026-0001",
  logo_url: "https://example.invalid/logo.png",
  amount_format: "115.00 SAR",
  url: "https://checkout.example.invalid/invoices/0b7ac6a6",
  callback_url: null,
  expired_at: "2026-12-02T10:00:00.000Z",
  created_at: "2026-11-29T10:00:00.000Z",
  updated_at: "2026-11-29T10:00:00.000Z",
  back_url: "https://example.invalid/payments/link-result?ref=NZY-PAY-2026-0001&t=x",
  success_url: "https://example.invalid/payments/link-result?ref=NZY-PAY-2026-0001&t=x",
  metadata: null,
  payments: [],
};

test("createInvoice POSTs /v1/invoices with Basic auth and only the documented fields", async () => {
  const { impl, calls } = fakeFetch(() => json(201, INVOICE));
  const client = createMoyasarClient(CFG, impl);
  const r = await client.createInvoice({
    amountHalalas: 11500,
    description: "  استشارة قانونية — NZY-PAY-2026-0001 ",
    successUrl: "https://example.invalid/payments/link-result?ref=NZY-PAY-2026-0001&t=x",
    backUrl: "https://example.invalid/payments/link-result?ref=NZY-PAY-2026-0001&t=x",
    expiresAt: "2026-12-02T10:00:00Z",
  });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.moyasar.com/v1/invoices");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(header(calls[0].init, "Authorization"), BASIC);
  const body = JSON.parse(String(calls[0].init.body));
  assert.deepEqual(Object.keys(body).sort(), ["amount", "back_url", "currency", "description", "expired_at", "success_url"]);
  assert.equal(body.amount, 11500);
  assert.equal(body.currency, "SAR");
  assert.equal(body.description, "استشارة قانونية — NZY-PAY-2026-0001");
  assert.equal(body.expired_at, "2026-12-02T10:00:00.000Z");
  assert.equal("metadata" in body, false, "create documents no metadata field");
  assert.equal("callback_url" in body, false, "callback_url gets the invoice with no secret_token: not used");
  assert.equal(r.data.id, INVOICE_ID);
  assert.equal(r.data.url, INVOICE.url);
  assert.equal(r.data.status, "initiated");
});

test("createInvoice refuses below Moyasar's minimum (100 halalas), a blank description and a relative URL — no request", async () => {
  const { impl, calls } = fakeFetch(() => json(201, INVOICE));
  const client = createMoyasarClient(CFG, impl);
  for (const input of [
    { amountHalalas: 99, description: "x", successUrl: "https://example.invalid/r" },
    { amountHalalas: 100.5, description: "x", successUrl: "https://example.invalid/r" },
    { amountHalalas: 100, description: "  ", successUrl: "https://example.invalid/r" },
    { amountHalalas: 100, description: "x", successUrl: "/payments/link-result" },
    { amountHalalas: 100, description: "x", successUrl: "https://example.invalid/r", expiresAt: "not a date" },
  ]) {
    const r = await client.createInvoice(input);
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.type, "invalid_request");
  }
  assert.equal(calls.length, 0);
  assert.equal((await client.createInvoice({ amountHalalas: 100, description: "x", successUrl: "https://example.invalid/r" })).ok, true);
});

test("an invoice body without an https url, or with an unknown status, is an invalid_response", async () => {
  for (const bad of [{ ...INVOICE, url: "http://insecure.example.invalid/x" }, { ...INVOICE, status: "cancelled" }, { ...INVOICE, amount: -1 }]) {
    const { impl } = fakeFetch(() => json(201, bad));
    const r = await createMoyasarClient(CFG, impl).createInvoice({ amountHalalas: 11500, description: "x", successUrl: "https://example.invalid/r" });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.type, "invalid_response");
  }
});

test("fetchInvoice is GET /v1/invoices/{id}; its payments are mapped and a malformed one dropped", async () => {
  const paid = {
    ...INVOICE,
    status: "paid",
    payments: [
      { id: "pay_failed_1", status: "failed", amount: 11500, currency: "SAR", source: { type: "creditcard", message: "DECLINED" }, invoice_id: INVOICE_ID },
      { id: "pay_ok_1", status: "paid", amount: 11500, currency: "SAR", source: { type: "applepay" }, invoice_id: INVOICE_ID, created_at: "2026-11-29T11:00:00Z" },
      { id: "pay_odd", status: "verified", amount: 11500, currency: "SAR", source: { type: "creditcard" } },
    ],
  };
  const { impl, calls } = fakeFetch(() => json(200, paid));
  const r = await createMoyasarClient(CFG, impl).fetchInvoice(INVOICE_ID);
  assert.ok(r.ok);
  assert.equal(calls[0].url, `https://api.moyasar.com/v1/invoices/${INVOICE_ID}`);
  assert.equal(calls[0].init.method, "GET");
  assert.equal(r.data.status, "paid");
  assert.deepEqual(r.data.payments.map((p) => p.id), ["pay_failed_1", "pay_ok_1"]);
  assert.equal(r.data.payments[1].invoice_id, INVOICE_ID);
});

test("cancelInvoice is PUT /v1/invoices/{id}/cancel with no body", async () => {
  const { impl, calls } = fakeFetch(() => json(200, { ...INVOICE, status: "canceled" }));
  const r = await createMoyasarClient(CFG, impl).cancelInvoice(INVOICE_ID);
  assert.ok(r.ok);
  assert.equal(r.data.status, "canceled");
  assert.equal(calls[0].url, `https://api.moyasar.com/v1/invoices/${INVOICE_ID}/cancel`);
  assert.equal(calls[0].init.method, "PUT");
  assert.equal(calls[0].init.body, undefined);
  assert.equal(header(calls[0].init, "Content-Type"), null);
});

test("setInvoiceMetadata is PUT /v1/invoices/{id} {metadata} — strings only, within Moyasar's limits", async () => {
  const { impl, calls } = fakeFetch(() => json(200, INVOICE));
  const r = await createMoyasarClient(CFG, impl).setInvoiceMetadata(INVOICE_ID, {
    source: "admin_payment_link",
    link_id: "00000000-0000-0000-0000-00000000b001",
    user_id: null,
    amount: 11500,
    nested: { a: 1 },
    ["k".repeat(41)]: "too long a key",
    customer_name: "س".repeat(600),
  });
  assert.ok(r.ok);
  assert.equal(calls[0].url, `https://api.moyasar.com/v1/invoices/${INVOICE_ID}`);
  assert.equal(calls[0].init.method, "PUT");
  const { metadata } = JSON.parse(String(calls[0].init.body));
  assert.deepEqual(Object.keys(metadata).sort(), ["amount", "customer_name", "link_id", "source"]);
  assert.equal(metadata.amount, "11500");
  assert.equal(metadata.customer_name.length, INVOICE_METADATA_LIMITS.valueLength);
  for (const v of Object.values(metadata)) assert.equal(typeof v, "string");
  const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, "v"]));
  assert.equal(Object.keys(invoiceMetadata(many)).length, INVOICE_METADATA_LIMITS.keys);
});

test("an invoice id that could alter the path is refused without a request", async () => {
  const { impl, calls } = fakeFetch(() => json(200, INVOICE));
  const client = createMoyasarClient(CFG, impl);
  for (const id of ["../payments", "a/b", "", "x".repeat(201), "id?x=1"]) {
    assert.equal((await client.fetchInvoice(id)).ok, false);
    assert.equal((await client.cancelInvoice(id)).ok, false);
    assert.equal((await client.setInvoiceMetadata(id, { a: "b" })).ok, false);
  }
  assert.equal(calls.length, 0);
});

test("Moyasar's error comes back with its status and type, and never a key", async () => {
  const { impl } = fakeFetch(() =>
    json(404, { type: "record_not_found", message: `Object not found for ${CFG.secretKey} and sk_test_otherKey1234567890` }),
  );
  const r = await createMoyasarClient(CFG, impl).cancelInvoice(INVOICE_ID);
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.status, 404);
    assert.equal(r.type, "record_not_found");
    assert.equal(r.message.includes(CFG.secretKey), false);
    assert.equal(/sk_test_/.test(r.message), false);
  }
});
