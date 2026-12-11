/**
 * Review note S1-d: a tax invoice read the seller (name, CR, VAT number,
 * address — and the ZATCA QR built from them) from today's
 * platform_settings.billing_company, so a settings change rewrote every
 * invoice already issued. 20270106_20 snapshots the seller onto the order when
 * it is numbered (payment_orders.metadata.seller_snapshot = {company,
 * taken_at}); the page reads the snapshot, and today's settings only for an
 * invoice that has none (issued before that file).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sellerAtIssue } from "./invoiceSeller.ts";
import { receiptView } from "./billingView.ts";
import { decodeZatcaQr } from "./zatcaQr.ts";

const A = { legal_name_ar: "شركة أ", cr_number: "1010000001", vat_number: "300000000000003", address_ar: "الرياض" };
const B = { legal_name_ar: "شركة ب", cr_number: "1010000002", vat_number: "300000000000013", address_ar: "جدة" };
const EMPTY = { legal_name_ar: null, cr_number: null, vat_number: null, address_ar: null };
const order = {
  id: "order-1", item_id: "lawyer-pro", net_halalas: 39900, vat_halalas: 5985, total_halalas: 45885, currency: "SAR",
  receipt_number: "NZ-2026-000001", paid_at: "2026-10-22T10:00:00Z", status: "paid", refunded_halalas: 0,
  merchant: "platform", live: true,
};

test("S1-d: the snapshot wins over today's settings", () => {
  assert.deepEqual(sellerAtIssue({ company: A, taken_at: "2026-10-22T10:00:00Z" }, B), A);
});

test("S1-d: the fallback is keyed on the snapshot being absent, not on it being complete", () => {
  // issued with no seller data: stays without one when the settings are filled later
  assert.equal(sellerAtIssue({ company: null, taken_at: "2026-10-22T10:00:00Z" }, B), null);
  assert.deepEqual(sellerAtIssue({ company: EMPTY, taken_at: "2026-10-22T10:00:00Z" }, B), EMPTY);
});

test("S1-d: an invoice with no snapshot (issued before 20270106_20) reads today's settings, as before", () => {
  for (const absent of [undefined, null, "x", 7, [], {}, { taken_at: "2026-10-22T10:00:00Z" }]) {
    assert.deepEqual(sellerAtIssue(absent, B), B, JSON.stringify(absent));
  }
});

test("S1-d: the document — name, VAT number and QR — is the issue-time seller's after the settings change", () => {
  const view = receiptView(order, sellerAtIssue({ company: A, taken_at: order.paid_at }, B));
  assert.ok(view);
  assert.equal(view.isTaxInvoice, true);
  assert.equal(view.company?.legal_name_ar, "شركة أ");
  const qr = decodeZatcaQr(view.qrPayload!);
  assert.equal(qr[1], "شركة أ");
  assert.equal(qr[2], "300000000000003");
});

test("S1-d: a receipt issued before the VAT number existed never becomes a tax invoice with a QR", () => {
  const issuedEmpty = receiptView({ ...order, vat_halalas: 0, net_halalas: 45885 }, sellerAtIssue({ company: EMPTY, taken_at: order.paid_at }, B));
  assert.ok(issuedEmpty);
  assert.equal(issuedEmpty.isTaxInvoice, false);
  assert.equal(issuedEmpty.qrPayload, null);
  const issuedNone = receiptView(order, sellerAtIssue({ company: null, taken_at: order.paid_at }, B));
  assert.ok(issuedNone);
  assert.equal(issuedNone.isTaxInvoice, false);
});
