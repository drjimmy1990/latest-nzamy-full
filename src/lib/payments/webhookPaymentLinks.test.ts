/**
 * webhookPaymentLinks.test.ts — the admin payment link branch of
 * handleWebhookWith (batch l20, L20-08). Moyasar has no invoice event: a paid
 * link arrives as an ordinary `payment_paid` whose payment carries
 * `invoice_id`, so it goes through the SAME secret check as every order.
 *
 * NEGATIVE CONTROL (run 2026-11-29): replace the branch's condition in
 * webhookCore.ts with `if (false && deps.paymentLink)` → four tests fail
 * («a link payment … fulfil is never called», «… answers 503», «payment_failed
 * of a link …», «not one of our links …»).
 */
import assert from "node:assert/strict";
import test from "node:test";
import { fakeDb } from "./fakeDb.test-helper.ts";
import { handleWebhookWith, type WebhookDeps } from "./webhookCore.ts";
import { checkWebhook } from "./webhookCheck.ts";
import type { FulfillOrderInput } from "./fulfillCore.ts";
import type { InvoiceEventResult } from "./paymentLinksCore.ts";

const SECRET = "whsec-test-0123456789";

function event(over: Record<string, unknown> = {}, data: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "evt-link-1",
    type: "payment_paid",
    created_at: "2026-11-29T10:00:00Z",
    secret_token: SECRET,
    account_name: "NEZAMY",
    live: false,
    data: { id: "pay_1", status: "paid", amount: 11500, currency: "SAR", invoice_id: "inv_1", metadata: {}, ...data },
    ...over,
  };
}

function wire(link: InvoiceEventResult, priorOutcome: string | null = null) {
  const { client, log } = fakeDb((q) => {
    if (q.table === "payment_webhook_events" && q.op === "insert" && priorOutcome !== null) return { error: { code: "23505" } };
    if (q.table === "payment_webhook_events" && q.op === "select") return { data: { outcome: priorOutcome } };
    if (q.table === "payment_orders" && q.op === "select") return { data: { id: "00000000-0000-0000-0000-0000000a0001" } };
    return { data: null };
  });
  let adminCalls = 0;
  const linkCalls: string[] = [];
  const fulfilled: FulfillOrderInput[] = [];
  const deps: WebhookDeps = {
    admin: async () => { adminCalls++; return client; },
    fulfill: async (input) => { fulfilled.push(input); return { outcome: "granted" }; },
    webhookSecret: SECRET,
    secretKey: "sk_test_abc",
    paymentLink: async (_admin, invoiceId) => { linkCalls.push(invoiceId); return link; },
  };
  return { deps, log, linkCalls, fulfilled, adminCalls: () => adminCalls };
}

test("checkWebhook reads data.invoice_id; an event without one has none", () => {
  const c = checkWebhook(event(), SECRET, "test");
  assert.ok(c.ok && c.invoiceId === "inv_1");
  const plain = checkWebhook(event({}, { invoice_id: null }), SECRET, "test");
  assert.ok(plain.ok && plain.invoiceId === undefined);
});

test("a wrong secret with an invoice_id is 401 — no database, and the link is never asked", async () => {
  const w = wire({ handled: true, label: "link:paid", status: 200 });
  const r = await handleWebhookWith(w.deps, event({ secret_token: "wrong" }));
  assert.equal(r.status, 401);
  assert.equal(w.adminCalls(), 0);
  assert.deepEqual(w.linkCalls, []);
  assert.equal(w.fulfilled.length, 0);
});

test("a link payment: the event row first, then the link — fulfil is never called; the outcome is the link's label", async () => {
  const w = wire({ handled: true, label: "link:paid", status: 200 });
  const r = await handleWebhookWith(w.deps, event());
  assert.equal(r.status, 200);
  assert.deepEqual(w.linkCalls, ["inv_1"]);
  assert.equal(w.fulfilled.length, 0);
  const insertAt = w.log.findIndex((q) => q.table === "payment_webhook_events" && q.op === "insert");
  assert.equal(insertAt, 0, "the event row is written before anything else");
  const outcome = w.log.find((q) => q.table === "payment_webhook_events" && q.op === "update");
  assert.deepEqual(outcome?.payload, { outcome: "link:paid" });
  assert.equal(w.log.some((q) => q.table === "payment_orders"), false);
});

test("a link that needs a retry answers 503 (Moyasar delivers again)", async () => {
  const w = wire({ handled: true, label: "pending:link_fetch_failed", status: 503 });
  const r = await handleWebhookWith(w.deps, event());
  assert.equal(r.status, 503);
});

test("payment_failed of a link also re-fetches (the invoice decides), and payment_refunded too", async () => {
  for (const type of ["payment_failed", "payment_refunded", "payment_voided"]) {
    const w = wire({ handled: true, label: "link:kept", status: 200 });
    await handleWebhookWith(w.deps, event({ type, id: `evt-${type}` }));
    assert.deepEqual(w.linkCalls, ["inv_1"], type);
    assert.equal(w.fulfilled.length, 0, type);
  }
});

test("not one of our links → the order path exactly as before", async () => {
  const w = wire({ handled: false });
  const r = await handleWebhookWith(w.deps, event());
  assert.equal(r.status, 200);
  assert.deepEqual(w.linkCalls, ["inv_1"]);
  assert.equal(w.fulfilled.length, 1);
  assert.equal(w.fulfilled[0].paymentId, "pay_1");
});

test("an event with no invoice_id never asks the link; an ignored type never does either", async () => {
  const plain = wire({ handled: true, label: "link:paid", status: 200 });
  await handleWebhookWith(plain.deps, event({}, { invoice_id: undefined }));
  assert.deepEqual(plain.linkCalls, []);
  assert.equal(plain.fulfilled.length, 1);

  const ignored = wire({ handled: true, label: "link:paid", status: 200 });
  const r = await handleWebhookWith(ignored.deps, event({ type: "payment_authorized" }));
  assert.equal(r.status, 200);
  assert.deepEqual(ignored.linkCalls, []);
});

test("a mode mismatch is settled before the link is asked; a finished repeat is a duplicate", async () => {
  const mismatch = wire({ handled: true, label: "link:paid", status: 200 });
  await handleWebhookWith(mismatch.deps, event({ live: true }));
  assert.deepEqual(mismatch.linkCalls, []);

  const dup = wire({ handled: true, label: "link:paid", status: 200 }, "link:paid");
  const r = await handleWebhookWith(dup.deps, event());
  assert.deepEqual(r.body, { received: true, duplicate: true });
  assert.deepEqual(dup.linkCalls, []);
});

test("without the paymentLink dependency (older wiring) an invoice event takes the order path", async () => {
  const w = wire({ handled: true, label: "link:paid", status: 200 });
  delete w.deps.paymentLink;
  await handleWebhookWith(w.deps, event());
  assert.equal(w.fulfilled.length, 1);
});
