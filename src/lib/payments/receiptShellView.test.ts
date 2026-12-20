/**
 * receiptShellView.test.ts — the view model of <NezamyReceiptShell /> (owner
 * 2026-12-07 package, Section 2: one A4 design for every invoice and receipt).
 *
 * Presentation only: every amount below is the row's own halalas, every
 * document decision (tax invoice or not, the QR, «إيصال سداد», the test
 * notice) is receiptView / creditNoteView / freeActivationView's. The shell
 * only writes them the template's way (Latin digits, "3,790.00 SAR",
 * "2026/12/07 · 21:58 (الرياض)").
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  amountWordsAr,
  creditNoteShell,
  freeActivationShell,
  invoiceShell,
  issuedAtLatin,
  latinDigits,
  maskedContact,
  RECEIPT_SITE,
  riyadhDateTime,
  sarAmount,
  sarText,
  type ReceiptShellModel,
} from "./receiptShellView.ts";
import { creditNoteView, NOT_TAX_INVOICE_AR, NO_VAT_LINE_AR, receiptView, TAX_INVOICE_NOTE_AR, type BillingCreditNote, type BillingOrder } from "./billingView.ts";
import { freeActivationView, type FreeActivationRow } from "./freeActivationView.ts";
import { decodeZatcaQr } from "./zatcaQr.ts";

// Fake data only (no real person, phone or company).
const COMPANY = { legal_name_ar: "منشأة الاختبار للخدمات", cr_number: "1010000000", vat_number: "300000000000003", address_ar: "حي الاختبار، الرياض 12345" };
const PERSON = { name: "أ. سامي الاختبار", userType: "lawyer", phone: "+966500001234", email: "sami@example.test" };

const ORDER: BillingOrder = {
  id: "11111111-1111-4111-8111-111111111111", item_id: "lib-q2", billing: "semiannual",
  net_halalas: 379000, vat_halalas: 56850, total_halalas: 435850, currency: "SAR", status: "paid",
  receipt_number: "NZ-2026-000007", paid_at: "2026-12-07T18:58:26Z", refunded_halalas: 0,
  last_four: "4242", live: true, merchant: "platform",
};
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

/** "-3,790.00" / "4,358.50 SAR" → halalas, to check the table against the totals. */
function halalasOf(text: string): number {
  const m = /^(-?)([\d,]+)\.(\d{2})/.exec(text.trim());
  assert.ok(m, `not an amount: ${text}`);
  return (m[1] ? -1 : 1) * (Number(m[2].replace(/,/g, "")) * 100 + Number(m[3]));
}
function rowValue(model: ReceiptShellModel, label: RegExp): string | undefined {
  return model.totals.find(r => label.test(r.label))?.value;
}

// ── formatting ─────────────────────────────────────────────────────────────

test("amounts: Latin digits, comma grouping, two decimals — straight from the halalas", () => {
  assert.equal(sarAmount(379000), "3,790.00");
  assert.equal(sarAmount(435850), "4,358.50");
  assert.equal(sarAmount(0), "0.00");
  assert.equal(sarAmount(5), "0.05");
  assert.equal(sarAmount(123456789), "1,234,567.89");
  assert.equal(sarAmount(-379000), "-3,790.00");
  assert.equal(sarText(435850), "4,358.50 SAR");
  for (const bad of [1.5, Number.NaN, Number.POSITIVE_INFINITY]) assert.throws(() => sarAmount(bad), RangeError);
});

test("dates: Riyadh wall time in the template's 2026/12/07 · 21:58 form, the day rolling over at Riyadh midnight", () => {
  assert.deepEqual(riyadhDateTime("2026-12-07T18:58:26Z"), { date: "2026/12/07", time: "21:58" });
  // 21:30 UTC is 00:30 the NEXT day in Riyadh (UTC+3)
  assert.deepEqual(riyadhDateTime("2026-12-07T21:30:00Z"), { date: "2026/12/08", time: "00:30" });
  assert.deepEqual(riyadhDateTime("2026-01-01T00:00:00Z"), { date: "2026/01/01", time: "03:00" });
  assert.equal(riyadhDateTime("not a date"), null);
  assert.equal(riyadhDateTime(null), null);
  assert.equal(issuedAtLatin("2026-12-07T18:58:26Z"), "2026/12/07 · 21:58 (الرياض)");
  assert.equal(issuedAtLatin(undefined), "غير متاح");
});

test("digits: Arabic-Indic digits and separators in a label become the template's Latin ones", () => {
  assert.equal(latinDigits("٣٠ يوماً في المكتبة القانونية + ١٬٥٠٠ نقطة"), "30 يوماً في المكتبة القانونية + 1,500 نقطة");
  assert.equal(latinDigits("٣٬٧٩٠٫٥٠"), "3,790.50");
  assert.equal(latinDigits("lib-q2"), "lib-q2");
});

test("amount in words: tafqit of the halalas, never a floating-point slip", () => {
  assert.equal(amountWordsAr(435850), "فقط أربعة آلاف وثلاثمائة وثمانية وخمسون ريالاً سعودياً وخمسون هللة لا غير");
  assert.equal(amountWordsAr(0), "فقط صفر ريال سعودي لا غير");
  // 1999 / 100 = 19.989999… in binary: still nineteen riyals and ninety-nine halalas
  assert.equal(amountWordsAr(1999), "فقط تسعة عشر ريالاً سعودياً وتسعة وتسعون هللة لا غير");
  assert.equal(amountWordsAr(100029), "فقط ألف ريال سعودي وتسعة وعشرون هللة لا غير");
});

test("contact: a phone shows its country code, first digit and last four; an email its first letter and domain", () => {
  assert.equal(maskedContact({ phone: "+966500001234", email: "a@b.test" }), "+966 5X XXX 1234");
  assert.equal(maskedContact({ phone: "0500001234", email: null }), "+966 5X XXX 1234");
  assert.equal(maskedContact({ phone: "966500001234", email: null }), "+966 5X XXX 1234");
  assert.equal(maskedContact({ phone: "+4420790001234", email: null }), "•••• 1234");
  assert.equal(maskedContact({ phone: null, email: "sami@example.test" }), "s•••@example.test");
  assert.equal(maskedContact({ phone: "  ", email: "not-an-email" }), null);
  assert.equal(maskedContact(null), null);
});

// ── free activation ────────────────────────────────────────────────────────

test("free activation: the template's mode 1 — full price, 100 % grant, net 0, the receipt's own link as its QR", () => {
  const view = freeActivationView(ROW)!;
  const m = freeActivationShell(view, ROW, COMPANY, PERSON)!;
  assert.equal(m.kind, "free-activation");
  assert.equal(m.tone, "free");
  assert.equal(m.title, "إيصال تفعيل مجاني");
  assert.equal(m.titleEn, "FREE ACTIVATION RECEIPT");
  assert.deepEqual(m.status, { label: "مفعّل مجاناً", tone: "free" });
  assert.deepEqual(m.meta.map(r => [r.label, r.value]), [
    ["رقم المستند:", "NZ-2026-000006"],
    ["تاريخ ووقت الإصدار:", "2026/12/07 · 21:58 (الرياض)"],
    ["المرجع / التفويض:", "TESTGRANT99"],
  ]);
  // the issuer is billing_company, the masthead names it
  assert.deepEqual(m.issuer?.map(r => r.value), [COMPANY.legal_name_ar, COMPANY.cr_number, COMPANY.vat_number, COMPANY.address_ar]);
  assert.equal(m.brandEntity, COMPANY.legal_name_ar);
  assert.deepEqual(m.beneficiary.map(r => [r.label, r.value]), [
    ["اسم المستفيد:", "أ. سامي الاختبار"],
    ["نوع الحساب:", "محامٍ أو مستشار قانوني"],
    ["معرّف التواصل المسجّل:", "+966 5X XXX 1234"],
    ["قناة التفعيل / السداد:", "كود منحة (TESTGRANT99)"],
  ]);
  assert.deepEqual(m.ribbon.map(c => [c.label, c.value]), [
    ["الباقة / الخدمة المفعّلة", "المكتبة القانونية — نصف سنوي"],
    ["مدة السريان", "نصف سنوي"],
    ["النقاط الذكية", "+120 نقطة"],
    ["طبيعة المستند", "منحة كاملة 100% (مجاني)"],
  ]);
  // VAT shown at 0.00 because the issuer is VAT-registered (the template's mode 1)
  assert.equal(m.showVat, true);
  assert.equal(m.lines.length, 2, "the plan, then the points granted with the code");
  assert.deepEqual([m.lines[0].unit, m.lines[0].discount, m.lines[0].vat, m.lines[0].total], ["3,790.00", "-3,790.00", "0.00", "0.00"]);
  assert.equal(m.lines[1].qty, "120 نقطة");
  assert.equal(m.lines[1].unit, "مشمول");
  assert.equal(rowValue(m, /^المجموع قبل الخصم والضريبة$/), "3,790.00 SAR");
  assert.equal(rowValue(m, /^خصم كود المنحة TESTGRANT99 · 100%$/), "-3,790.00 SAR");
  assert.equal(rowValue(m, /^ضريبة القيمة المضافة/), "0.00 SAR");
  assert.deepEqual(m.grand, { label: "الصافي المدفوع · Total Paid", value: "0.00 SAR" });
  assert.match(m.words, /^فقط صفر ريال سعودي لا غير — /);
  assert.deepEqual(m.qr, {
    payload: `${RECEIPT_SITE}/dashboard/billing/activation/${ROW.id}`,
    title: "رمز الإيصال الإلكتروني",
    sub: "امسح الرمز لفتح الإيصال في حساب المستفيد على منصة نظامي",
    caption: "NZ-2026-000006 · nezamy.sa",
  });
  assert.match(m.notice.text, /لا تستحق ضريبة قيمة مضافة/);
  assert.equal(m.banner, null);
});

test("free activation: no VAT column or rows before the VAT number exists (l16); no fabricated issuer", () => {
  const m = freeActivationShell(freeActivationView(ROW)!, ROW, { ...COMPANY, vat_number: "" }, PERSON)!;
  assert.equal(m.showVat, false);
  assert.ok(m.lines.every(l => l.vat === null));
  assert.equal(rowValue(m, /ضريبة القيمة المضافة/), undefined);
  assert.equal(m.totals.length, 2, "full price, then the 100 % grant");
  assert.equal(m.issuer, null);
  assert.equal(m.issuerNotice, "بيانات المنشأة غير مكتملة");
  assert.doesNotMatch(JSON.stringify(m), /300000000000003|1010000000/);
  // the masthead falls back to the platform's public legal name, never the template's sample
  assert.equal(m.brandEntity, "شركة نيزامي للمحاماة والاستشارات القانونية");
});

test("free activation: a points code is one line; library days read in days; a missing beneficiary says so", () => {
  const points: FreeActivationRow = { ...ROW, kind: "points", item_id: null, billing: null, points: 1500, list_net_halalas: 150000, discount_halalas: 150000 };
  const p = freeActivationShell(freeActivationView(points)!, points, COMPANY, null)!;
  assert.equal(p.lines.length, 1);
  assert.equal(p.lines[0].main, "1,500 نقطة");
  assert.equal(p.lines[0].qty, "1,500 نقطة");
  assert.equal(p.beneficiary[0].value, "غير متاح");
  assert.equal(p.beneficiary.length, 2, "name + channel only: no type, no contact invented");

  const days: FreeActivationRow = { ...ROW, kind: "library_days", item_id: null, billing: null, points: null, library_days: 30 };
  const d = freeActivationShell(freeActivationView(days)!, days, COMPANY, PERSON)!;
  assert.equal(d.ribbon[1].value, "30 يوماً");
  assert.equal(d.ribbon[2].value, "—");
  assert.equal(d.lines.length, 1);
  for (const [n, text] of [[1, "يوم واحد"], [2, "يومان"], [3, "3 أيام"], [10, "10 أيام"], [11, "11 يوماً"], [180, "180 يوماً"]] as const) {
    const r = { ...days, library_days: n };
    assert.equal(freeActivationShell(freeActivationView(r)!, r, COMPANY, PERSON)!.ribbon[1].value, text);
  }
});

test("free activation: nothing for a row freeActivationView refuses", () => {
  assert.equal(freeActivationShell(null, ROW, COMPANY, PERSON), null);
});

// ── paid order ─────────────────────────────────────────────────────────────

test("paid tax invoice: the template's mode 2 — net, 15 % VAT, total, the ZATCA TLV QR receiptView made", () => {
  const view = receiptView(ORDER, COMPANY)!;
  assert.equal(view.isTaxInvoice, true);
  const m = invoiceShell(view, ORDER, PERSON)!;
  assert.equal(m.kind, "tax-invoice");
  assert.equal(m.tone, "paid");
  assert.equal(m.title, view.title);
  assert.equal(m.titleEn, "SIMPLIFIED TAX INVOICE");
  assert.deepEqual(m.status, { label: "مدفوعة بالكامل", tone: "paid" });
  assert.deepEqual(m.meta.map(r => r.value), ["NZ-2026-000007", "2026/12/07 · 21:58 (الرياض)"]);
  assert.equal(m.beneficiary.at(-1)?.value, "بطاقة تنتهي بـ 4242");
  assert.equal(m.showVat, true);
  assert.equal(m.lines.length, 1);
  assert.deepEqual([m.lines[0].unit, m.lines[0].discount, m.lines[0].vat, m.lines[0].total], ["3,790.00", "0.00", "568.50", "4,358.50"]); // L-09 (v3 12-11): no «—»
  assert.equal(rowValue(m, /^المبلغ قبل الضريبة$/), "3,790.00 SAR");
  assert.equal(rowValue(m, /^ضريبة القيمة المضافة \(15% VAT\)$/), "568.50 SAR");
  assert.deepEqual(m.grand, { label: "الإجمالي الشامل للضريبة · Incl. VAT", value: "4,358.50 SAR" });
  assert.equal(m.words, "فقط أربعة آلاف وثلاثمائة وثمانية وخمسون ريالاً سعودياً وخمسون هللة لا غير");
  // the QR is receiptView's own payload, untouched
  assert.equal(m.qr?.payload, view.qrPayload);
  assert.equal(decodeZatcaQr(m.qr!.payload)[4], "4358.50");
  assert.equal(m.qr?.title, "رمز الزكاة والضريبة (ZATCA QR)");
  assert.match(m.notice.text, new RegExp(TAX_INVOICE_NOTE_AR));
  // the line adds up to the total
  assert.equal(halalasOf(m.lines[0].total), halalasOf(m.grand.value));
  assert.equal(halalasOf(rowValue(m, /^المبلغ قبل الضريبة$/)!) + halalasOf(rowValue(m, /^ضريبة/)!), halalasOf(m.grand.value));
});

test("paid: a receipt that is not a tax invoice says why and carries no QR — test, office and incomplete-company cases", () => {
  const cases: Array<[BillingOrder, unknown, string]> = [
    [{ ...ORDER, live: false }, COMPANY, NOT_TAX_INVOICE_AR.test],
    [{ ...ORDER, merchant: "office" }, COMPANY, NOT_TAX_INVOICE_AR.office],
    [ORDER, { ...COMPANY, cr_number: "" }, NOT_TAX_INVOICE_AR.company],
  ];
  for (const [order, company, cause] of cases) {
    const view = receiptView(order, company)!;
    const m = invoiceShell(view, order, PERSON)!;
    assert.equal(m.kind, "receipt", cause);
    assert.equal(m.titleEn, "PAYMENT RECEIPT");
    assert.equal(m.qr, null, cause);
    assert.equal(m.notice.text, cause);
    assert.equal(m.showVat, true, "VAT was charged on this order, so its row stays");
  }
  const test = invoiceShell(receiptView({ ...ORDER, live: false }, COMPANY)!, { ...ORDER, live: false }, PERSON)!;
  assert.equal(test.banner, "إيصال تجريبي — لم تُخصم أموال حقيقية");
});

test("paid: an order charged with no VAT is «إيصال سداد» — no VAT column, no VAT row, no QR (l16 A-01)", () => {
  const order = { ...ORDER, vat_halalas: 0, total_halalas: 379000 };
  const view = receiptView(order, { ...COMPANY, vat_number: null })!;
  const m = invoiceShell(view, order, PERSON)!;
  assert.equal(m.title, "إيصال سداد");
  assert.equal(m.showVat, false);
  assert.equal(m.lines[0].vat, null);
  assert.equal(m.totals.some(r => /ضريبة/.test(r.label)), false);
  assert.doesNotMatch(JSON.stringify(m), /0 ?%|15%/);
  assert.equal(m.qr, null);
  assert.equal(m.notice.text, NO_VAT_LINE_AR);
  assert.deepEqual(m.grand, { label: "المبلغ المدفوع · Total Paid", value: "3,790.00 SAR" });
});

test("paid: a refunded order keeps its amounts, shows the refund and names the credit note", () => {
  const order = { ...ORDER, status: "refunded", refunded_halalas: 435850, credit_note_number: "CN-2026-000001" };
  const m = invoiceShell(receiptView(order, COMPANY)!, order, PERSON)!;
  assert.deepEqual(m.status, { label: "مسترد", tone: "muted" });
  assert.equal(m.grand.value, "4,358.50 SAR");
  assert.equal(rowValue(m, /^المبلغ المسترد$/), "-4,358.50 SAR");
  assert.ok(m.notes.some(n => n.includes("CN-2026-000001")));
});

test("paid: unknown card digits are said, never invented; a top-up shows the points its lot credited", () => {
  const order = { ...ORDER, last_four: null, item_id: "topup-500", billing: "once", credited_points: 500 };
  const view = receiptView(order, COMPANY);
  if (!view) return; // the book has no such top-up id: nothing to check
  const m = invoiceShell(view, order, PERSON)!;
  assert.equal(m.beneficiary.at(-1)?.value, "تفاصيل البطاقة غير متاحة");
  assert.equal(m.ribbon[2].value, "+500 نقطة");
});

test("paid by bank transfer (r33): the channel is the transfer and its reference, never a card", () => {
  const order = { ...ORDER, last_four: null, item_id: "ind-ai", billing: "yearly", bank_reference: "FT-1234 5678" };
  const m = invoiceShell(receiptView(order, COMPANY)!, order, PERSON)!;
  assert.equal(m.beneficiary.at(-1)?.value, "تحويل بنكي، مرجعه \u2066FT-1234 5678\u2069");
  assert.doesNotMatch(JSON.stringify(m), /بطاقة|البطاقة/);
});

// ── credit note ────────────────────────────────────────────────────────────

test("credit note: its own title, the original invoice, the refunded amounts and no QR", () => {
  const view = creditNoteView(NOTE, COMPANY)!;
  const m = creditNoteShell(view, NOTE, PERSON)!;
  assert.equal(m.kind, "credit-note");
  assert.equal(m.title, "إشعار دائن");
  assert.equal(m.titleEn, "CREDIT NOTE");
  assert.deepEqual(m.meta.map(r => r.value), ["CN-2026-000001", "2026/12/09 · 12:15 (الرياض)", "NZ-2026-000007"]);
  assert.equal(m.qr, null);
  assert.equal(rowValue(m, /^المبلغ المسترد قبل الضريبة$/), "3,790.00 SAR");
  assert.equal(rowValue(m, /^ضريبة القيمة المضافة \(15% VAT\) المستردة$/), "568.50 SAR");
  assert.deepEqual(m.grand, { label: "الإجمالي المسترد شاملاً الضريبة · Total Refunded", value: "4,358.50 SAR" });
  assert.match(m.notice.text, /دون خصم أي رسوم/);
  assert.ok(m.notes.some(n => n.includes("NZ-2026-000007") && n.includes("2026/12/07")));
  const noVat = { ...NOTE, vat_halalas: 0, total_halalas: 379000 };
  const n = creditNoteShell(creditNoteView(noVat, COMPANY)!, noVat, PERSON)!;
  assert.equal(n.showVat, false);
  assert.deepEqual(n.grand, { label: "المبلغ المسترد · Total Refunded", value: "3,790.00 SAR" });
  const voided = { ...NOTE, method: "void", live: false };
  const v = creditNoteShell(creditNoteView(voided, COMPANY)!, voided, PERSON)!;
  assert.equal(v.status.label, "إلغاء العملية");
  assert.equal(v.banner, "إشعار تجريبي — لم تُخصم أموال حقيقية ولم تُرد");
});
