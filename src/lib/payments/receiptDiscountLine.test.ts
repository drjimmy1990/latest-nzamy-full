/**
 * receiptDiscountLine.test.ts — L-09 (owner package 12-10; his answer in v3
 * 12-11): «إخفاء سطر الخصم إذا لم يوجد خصم» — and, from his register, «لا
 * يمس عموداً أو بيانات خصم فعلي لازمة في موضعها».
 *
 * So, on every A4 document (NezamyReceiptShell):
 *   - the «الخصم / المنحة» COLUMN stays (not touched); a line with no
 *     discount reads «0.00» — the approved template's paid mode — never «—»;
 *   - the discount LINE in the totals appears only when there is a discount:
 *     the free activation's grant (always), and now a paid order's coupon or
 *     founder discount, which the receipt never read before (receiptShellView
 *     header: «no discount on a paid order») — checkoutCore keeps it in
 *     payment_orders.metadata.coupon / .founder_discount, read beside the card
 *     digits by the same service query.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/payments/receiptDiscountLine.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { creditNoteShell, freeActivationShell, invoiceShell, type ReceiptShellModel } from "./receiptShellView.ts";
import { orderDiscountFromMetadata } from "./orderDiscount.ts";
import { creditNoteView, receiptView, type BillingCreditNote, type BillingOrder } from "./billingView.ts";
import { freeActivationView, type FreeActivationRow } from "./freeActivationView.ts";
import { decodeZatcaQr } from "./zatcaQr.ts";
import { FOUNDER_DISCOUNT_LABEL_AR } from "./founderDiscount.ts";

// Fake data only (no real person, phone or company).
const COMPANY = { legal_name_ar: "منشأة الاختبار للخدمات", cr_number: "1010000000", vat_number: "300000000000003", address_ar: "حي الاختبار، الرياض 12345" };
const NO_VAT_COMPANY = { ...COMPANY, vat_number: null };
const PERSON = { name: "أ. سامي الاختبار", userType: "lawyer", phone: "+966500001234", email: "sami@example.test" };
const ORDER: BillingOrder = {
  id: "11111111-1111-4111-8111-111111111111", item_id: "lib-q2", billing: "semiannual",
  net_halalas: 379000, vat_halalas: 56850, total_halalas: 435850, currency: "SAR", status: "paid",
  receipt_number: "NZ-2026-000007", paid_at: "2026-12-07T18:58:26Z", refunded_halalas: 0,
  last_four: "4242", live: true, merchant: "platform",
};
// the same pass bought with a 10 % code: 3,790.00 − 379.00 = 3,411.00 net, 511.65 VAT, 3,922.65 total
const COUPONED: BillingOrder = { ...ORDER, net_halalas: 341100, vat_halalas: 51165, total_halalas: 392265 };
const COUPON_META = { coupon: { id: "33333333-3333-4333-8333-333333333333", code: "TESTCODE10", discount_halalas: 37900, list_net_halalas: 379000 } };
const ROW: FreeActivationRow = {
  id: "22222222-2222-4222-8222-222222222222", coupon_code: "TESTGRANT99", kind: "plan", item_id: "lib-q2", billing: "semiannual",
  points: 120, list_net_halalas: 379000, discount_halalas: 379000, net_halalas: 0, vat_halalas: 0, status: "granted",
  receipt_number: "NZ-2026-000006", created_at: "2026-12-07T18:58:23Z", granted_at: "2026-12-07T18:58:23Z",
};
const NOTE: BillingCreditNote = {
  number: "CN-2026-000001", order_id: ORDER.id, invoice_number: "NZ-2026-000007", invoice_issued_at: "2026-12-07T18:58:26Z",
  item_id: "lib-q2", billing: "semiannual", method: "refund", net_halalas: 379000, vat_halalas: 56850, total_halalas: 435850,
  currency: "SAR", live: true, issued_at: "2026-12-09T09:15:00Z",
};

const discountRows = (m: ReceiptShellModel) => m.totals.filter((r) => r.tone === "discount" || /خصم/.test(r.label));
function halalasOf(text: string): number {
  const m = /^(-?)([\d,]+)\.(\d{2})/.exec(text.trim());
  assert.ok(m, `not an amount: ${text}`);
  return (m[1] ? -1 : 1) * (Number(m[2].replace(/,/g, "")) * 100 + Number(m[3]));
}

// ── no discount: no «—», no discount line; the column stays ─────────────────

test("L-09: no «—» in the discount cell of any document — «0.00», the template's paid mode", () => {
  const paid = invoiceShell(receiptView(ORDER, COMPANY)!, ORDER, PERSON);
  const note = creditNoteShell(creditNoteView(NOTE, COMPANY)!, NOTE, PERSON);
  const free = freeActivationShell(freeActivationView(ROW)!, ROW, COMPANY, PERSON)!;
  for (const m of [paid, note, free]) {
    for (const line of m.lines) assert.notEqual(line.discount, "—", `${m.kind} line ${line.index}`);
  }
  assert.equal(paid.lines[0].discount, "0.00");
  assert.equal(note.lines[0].discount, "0.00");
  assert.equal(free.lines[1].discount, "0.00", "the points granted beside the plan");
  assert.equal(free.lines[0].discount, "-3,790.00", "the grant itself keeps its discount");
});

test("L-09: a paid order with no discount has no discount line in its totals (with or without VAT)", () => {
  const paid = invoiceShell(receiptView(ORDER, COMPANY)!, ORDER, PERSON);
  assert.deepEqual(discountRows(paid), []);
  assert.deepEqual(paid.totals.map((r) => r.label), ["المبلغ قبل الضريبة", "ضريبة القيمة المضافة (15% VAT)"]);
  // an order charged with no VAT (the issuer has no VAT number — receiptShellView.test's «إيصال سداد» case)
  const noVatOrder = { ...ORDER, vat_halalas: 0, total_halalas: 379000 };
  const noVat = invoiceShell(receiptView(noVatOrder, NO_VAT_COMPANY)!, noVatOrder, PERSON);
  assert.equal(noVat.showVat, false);
  assert.deepEqual(noVat.totals, []);
  // an explicit null discount is the same
  assert.deepEqual(invoiceShell(receiptView(ORDER, COMPANY)!, ORDER, PERSON, null), paid);
});

test("L-09: the credit note never gets a discount line", () => {
  const note = creditNoteShell(creditNoteView(NOTE, COMPANY)!, NOTE, PERSON);
  assert.deepEqual(discountRows(note), []);
});

// ── a real discount on a paid order ─────────────────────────────────────────

test("L-09: a paid order's coupon shows — the list price, the discount line with the code, then the net, VAT and total", () => {
  const discount = orderDiscountFromMetadata(COUPON_META, COUPONED.net_halalas);
  assert.deepEqual(discount, { kind: "coupon", code: "TESTCODE10", listNetHalalas: 379000, discountHalalas: 37900 });
  const view = receiptView(COUPONED, COMPANY)!;
  const m = invoiceShell(view, COUPONED, PERSON, discount);
  assert.deepEqual([m.lines[0].unit, m.lines[0].discount, m.lines[0].vat, m.lines[0].total], ["3,790.00", "-379.00", "511.65", "3,922.65"]);
  assert.deepEqual(m.totals, [
    { label: "المجموع قبل الخصم والضريبة", value: "3,790.00 SAR" },
    { label: "خصم الكود TESTCODE10", value: "-379.00 SAR", tone: "discount" },
    { label: "المبلغ قبل الضريبة", value: "3,411.00 SAR" },
    { label: "ضريبة القيمة المضافة (15% VAT)", value: "511.65 SAR" },
  ]);
  assert.deepEqual(m.grand, { label: "الإجمالي الشامل للضريبة · Incl. VAT", value: "3,922.65 SAR" });
  // it adds up, and the ZATCA payload is receiptView's, untouched
  assert.equal(halalasOf(m.lines[0].unit) + halalasOf(m.lines[0].discount), COUPONED.net_halalas);
  assert.equal(halalasOf(m.lines[0].total), halalasOf(m.grand.value));
  assert.equal(m.qr?.payload, view.qrPayload);
  assert.equal(decodeZatcaQr(m.qr!.payload)[4], "3922.65");
});

test("L-09: a paid order with no VAT and a coupon: the list price and the discount line, then the amount paid", () => {
  const order = { ...COUPONED, vat_halalas: 0, total_halalas: 341100 };
  const m = invoiceShell(receiptView(order, NO_VAT_COMPANY)!, order, PERSON, orderDiscountFromMetadata(COUPON_META, order.net_halalas));
  assert.equal(m.showVat, false);
  assert.deepEqual(m.totals.map((r) => [r.label, r.value]), [
    ["المجموع قبل الخصم والضريبة", "3,790.00 SAR"],
    ["خصم الكود TESTCODE10", "-379.00 SAR"],
  ]);
  assert.deepEqual(m.grand, { label: "المبلغ المدفوع · Total Paid", value: "3,411.00 SAR" });
});

test("L-09: the founder discount shows under its own name", () => {
  const meta = { founder_discount: { pct: 15, discount_halalas: 56850, list_net_halalas: 379000 } };
  const order = { ...ORDER, net_halalas: 322150, vat_halalas: 48323, total_halalas: 370473 };
  const discount = orderDiscountFromMetadata(meta, order.net_halalas);
  assert.deepEqual(discount, { kind: "founder", code: null, listNetHalalas: 379000, discountHalalas: 56850 });
  const m = invoiceShell(receiptView(order, COMPANY)!, order, PERSON, discount);
  assert.deepEqual(discountRows(m).map((r) => [r.label, r.value]), [
    ["المجموع قبل الخصم والضريبة", "3,790.00 SAR"],
    [FOUNDER_DISCOUNT_LABEL_AR, "-568.50 SAR"],
  ]);
});

test("L-09: only a discount that adds up to the order's net is printed — anything else stays out (never a guessed figure)", () => {
  // metadata that does not match the order (an upgrade credit came off too, a hand edit)
  assert.equal(orderDiscountFromMetadata(COUPON_META, 300000), null);
  assert.equal(orderDiscountFromMetadata(null, 341100), null);
  assert.equal(orderDiscountFromMetadata({}, 341100), null);
  assert.equal(orderDiscountFromMetadata({ coupon: { code: "TESTCODE10", discount_halalas: "37900", list_net_halalas: 379000 } }, 341100), null);
  assert.equal(orderDiscountFromMetadata({ coupon: { code: "TESTCODE10", discount_halalas: 0, list_net_halalas: 341100 } }, 341100), null);
  assert.equal(orderDiscountFromMetadata({ coupon: { code: "TESTCODE10", discount_halalas: 37900.5, list_net_halalas: 379000.5 } }, 341100), null);
  // a code the page would not print reads as a discount without a code
  assert.deepEqual(orderDiscountFromMetadata({ coupon: { code: "<b>", discount_halalas: 37900, list_net_halalas: 379000 } }, 341100), {
    kind: "coupon", code: null, listNetHalalas: 379000, discountHalalas: 37900,
  });
  // and invoiceShell re-checks what it is given
  const m = invoiceShell(receiptView(ORDER, COMPANY)!, ORDER, PERSON, { kind: "coupon", code: "TESTCODE10", listNetHalalas: 379000, discountHalalas: 37900 });
  assert.deepEqual(discountRows(m), []);
  assert.equal(m.lines[0].unit, "3,790.00");
  assert.equal(m.lines[0].discount, "0.00");
});

// ── the wiring (source) ─────────────────────────────────────────────────────

const SRC = join(import.meta.dirname, "..", "..");
const read = (...p: string[]) => readFileSync(join(SRC, ...p), "utf8").replace(/\r\n/g, "\n");

test("wiring: the receipt pages read the discount beside the order and hand it to the shell", () => {
  const core = read("lib", "payments", "billingCore.ts");
  assert.equal(
    [...core.matchAll(/payment_method:metadata->payment_method,coupon:metadata->coupon,founder_discount:metadata->founder_discount,annual_discount:metadata->annual_discount,seller_snapshot:metadata->seller_snapshot/g)].length,
    2,
    "the user's receipt and the staff invoice",
  );
  assert.match(core, /discount: orderDiscountFromMetadata\(masked\.error \? null : masked\.data, row\.net_halalas\)/);
  assert.match(core, /const \{ payment_method: method, seller_snapshot: snapshot, coupon, founder_discount: founderDiscount, annual_discount: annualDiscount, seat_count: seatCount, bank_reference: bankReference, \.\.\.row \}/);
  assert.match(core, /discount: orderDiscountFromMetadata\(\{ coupon, founder_discount: founderDiscount, annual_discount: annualDiscount \}, row\.net_halalas\)/);
  const docs = read("components", "payments", "TaxDocuments.tsx");
  assert.match(docs, /const model = invoiceShell\(view, order, beneficiary, discount \?\? null\);/);
  for (const page of [["app", "dashboard", "billing", "receipt", "[orderId]", "page.tsx"], ["app", "dashboard", "admin", "subscriptions", "orders", "[id]", "invoice", "page.tsx"]]) {
    assert.match(read(...page), /<InvoiceDocument view=\{view\} order=\{result\.order\} beneficiary=\{beneficiary\} discount=\{result\.discount \?\? null\}/, page.join("/"));
  }
});
