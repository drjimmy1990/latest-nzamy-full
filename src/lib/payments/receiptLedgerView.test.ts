/**
 * receiptLedgerView.ts — the receipts list's Arabic labels and links.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/payments/receiptLedgerView.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { gapLabelAr, receiptRowView, RECEIPT_SOURCE_AR } from "./receiptLedgerView.ts";
import type { ReceiptEntry } from "./receiptLedger.ts";

const base: ReceiptEntry = {
  number: "NZ-2026-000004", seq: 4, source: "order", id: "o1", status: "paid", totalHalalas: 11500,
  at: "2026-12-01T00:00:00Z", userId: "u1", label: "library-monthly", live: true,
};

test("each source has its Arabic name; the free activation is «تفعيل مجاني بكوبون»", () => {
  assert.equal(RECEIPT_SOURCE_AR.free_activation, "تفعيل مجاني بكوبون");
  assert.equal(RECEIPT_SOURCE_AR.order, "دفع إلكتروني");
  assert.equal(RECEIPT_SOURCE_AR.payment_link, "رابط دفع");
});

test("a paid order: its item, status and the admin invoice link; a failed one has no link", () => {
  const v = receiptRowView(base);
  assert.equal(v.statusAr, "مدفوع");
  assert.equal(v.href, "/dashboard/admin/subscriptions/orders/o1/invoice");
  assert.equal(v.test, false);
  assert.equal(receiptRowView({ ...base, status: "refunded" }).href, "/dashboard/admin/subscriptions/orders/o1/invoice");
  assert.equal(receiptRowView({ ...base, status: "voided" }).href, null);
  assert.equal(receiptRowView({ ...base, live: false }).test, true);
});

test("a free activation: what it granted, the code, its status, 0 SAR, no admin link", () => {
  const v = receiptRowView({
    ...base, source: "free_activation", id: "r1", seq: 5, number: "NZ-2026-000005", status: "granted", totalHalalas: 0,
    label: "FREE100", live: null, freeItem: { kind: "points", item_id: null, billing: null, points: 500, library_days: null },
  });
  assert.equal(v.itemAr, "٥٠٠ نقطة");
  assert.equal(v.detailAr, "كود FREE100");
  assert.equal(v.statusAr, "مُنح");
  assert.equal(v.href, null);
  assert.equal(v.test, false);
  assert.equal(receiptRowView({ ...base, source: "free_activation", status: "void", label: "X" }).statusAr, "أُلغي (احتُفظ برقمه)");
  assert.equal(receiptRowView({ ...base, source: "free_activation", status: "opened", label: "X" }).statusAr, "قيد التفعيل");
  // no item columns: the code alone
  assert.equal(receiptRowView({ ...base, source: "free_activation", status: "granted", label: "X" }).itemAr, "تفعيل بكود X");
});

test("a payment link: its title, its status, the links page; test mode marked", () => {
  const v = receiptRowView({ ...base, source: "payment_link", id: "l1", status: "paid", label: "استشارة قانونية", live: false });
  assert.equal(v.itemAr, "استشارة قانونية");
  assert.equal(v.statusAr, "مدفوع");
  assert.equal(v.href, "/dashboard/admin/payment-links");
  assert.equal(v.test, true);
});

test("review I5: a redacted payment link names only its kind, and links nowhere", () => {
  const v = receiptRowView({ ...base, source: "payment_link", id: "l1", status: "paid", label: "", userId: null, live: true, redacted: true });
  assert.equal(v.itemAr, "رابط دفع");
  assert.equal(v.detailAr, "تفاصيله لمن يدير روابط الدفع");
  assert.equal(v.href, null);
  assert.equal(v.statusAr, "مدفوع");
});

test("gapLabelAr: one number or a range, never a reason the code cannot know", () => {
  assert.equal(gapLabelAr(7, 7), "الرقم ٠٠٠٠٠٧ لم يُصدر به إيصال");
  assert.equal(gapLabelAr(7, 9), "الأرقام ٠٠٠٠٠٧–٠٠٠٠٠٩ لم يُصدر بها إيصال");
});
