/**
 * paymentLinks.test.ts — the pure half of the admin payment links (batch
 * l20, L20-08, T-L20-08): VAT arithmetic, validation, what a re-fetched
 * invoice means, the totals (test mode is never revenue), the WhatsApp
 * message, the search filter and the public result view.
 *
 * NEGATIVE CONTROLS: drop the `r.mode !== "live"` branch in linkStats →
 * "test-mode links never count as collected or pending" fails; let
 * decideFromInvoice map a failed attempt to "failed" → "a failed card attempt
 * leaves the link open" fails.
 */
import assert from "node:assert/strict";
import test from "node:test";
import type { MoyasarInvoice, MoyasarPayment } from "./moyasarClient.ts";
import { readFileSync } from "node:fs";
import {
  AMOUNT_FORMAT_AR,
  AMOUNT_MIN_AR,
  AMOUNT_OVER_MAX_AFTER_VAT_AR,
  AMOUNT_OVER_MAX_AR,
  AMOUNT_PREVIEW_INVALID_AR,
  CREATE_LINK_FIELDS,
  EXPIRY_RANGE_AR,
  MAX_TOTAL_HALALAS,
  PAYMENT_LINK_STATUS_AR,
  createLinkAmountWarning,
  createLinkFormErrors,
  decideFromInvoice,
  invoiceMatchesLink,
  isPastExpiry,
  isPublicToken,
  isReferenceCode,
  linkAmounts,
  linkResultUrl,
  linkResultView,
  linkSearchFilter,
  linkStats,
  normalizeSaudiMobile,
  paidAdminNotice,
  paidCustomerNotice,
  readLinkAmount,
  sarToHalalas,
  validateCreateLink,
  waMeHref,
  whatsappMessage,
} from "./paymentLinks.ts";

const payment = (over: Partial<MoyasarPayment>): MoyasarPayment => ({
  id: "pay_1", status: "paid", amount: 11500, currency: "SAR", metadata: {}, source: { type: "creditcard" },
  invoice_id: "inv_1", refunded: 0, captured: 0, createdAt: "2026-11-29T11:00:00.000Z", ...over,
});
const invoice = (over: Partial<MoyasarInvoice>): MoyasarInvoice => ({
  id: "inv_1", status: "initiated", amount: 11500, currency: "SAR", url: "https://checkout.example.invalid/i/1",
  description: null, expiredAt: null, metadata: {}, payments: [], createdAt: null, ...over,
});

test("VAT: inclusive splits the total, exclusive adds 15 %, pass-through (٢٣٤) adds nothing", () => {
  assert.deepEqual(linkAmounts(11500, "inclusive", true), { subtotalHalalas: 10000, vatHalalas: 1500, totalHalalas: 11500, vatRate: 0.15 });
  assert.deepEqual(linkAmounts(10000, "exclusive", true), { subtotalHalalas: 10000, vatHalalas: 1500, totalHalalas: 11500, vatRate: 0.15 });
  assert.deepEqual(linkAmounts(20000, "agency_pass_through_234", true), { subtotalHalalas: 20000, vatHalalas: 0, totalHalalas: 20000, vatRate: 0 });
  // rounding stays whole halalas and total = subtotal + vat
  for (const h of [101, 999, 12345, 99999]) {
    for (const mode of ["inclusive", "exclusive"] as const) {
      const a = linkAmounts(h, mode, true);
      assert.ok(a && Number.isInteger(a.vatHalalas) && a.totalHalalas === a.subtotalHalalas + a.vatHalalas, `${mode} ${h}`);
    }
  }
});

test("VAT: before the platform's VAT number is saved (owner l16 A-01) no mode adds or splits VAT", () => {
  for (const mode of ["inclusive", "exclusive", "agency_pass_through_234"] as const) {
    assert.deepEqual(linkAmounts(11500, mode, false), { subtotalHalalas: 11500, vatHalalas: 0, totalHalalas: 11500, vatRate: 0 });
  }
  assert.equal(linkAmounts(0, "inclusive", true), null);
  assert.equal(linkAmounts(1.5, "inclusive", true), null);
});

test("amounts in riyals: western and Arabic digits, at most two decimals", () => {
  assert.equal(sarToHalalas("1150.5"), 115050);
  assert.equal(sarToHalalas("١١٥٠٫٥٠"), 115050);
  assert.equal(sarToHalalas("1,150"), 115000);
  assert.equal(sarToHalalas(25), 2500);
  for (const bad of ["", "-5", "1.234", "abc", "0", "1e3", null, undefined]) assert.equal(sarToHalalas(bad), null, String(bad));
});

test("Saudi mobiles normalise to 9665XXXXXXXX; anything else is refused", () => {
  for (const ok of ["0500000000", "500000000", "+966500000000", "00966500000000", "٠٥٠٠٠٠٠٠٠٠", "050-000-0000"]) {
    assert.equal(normalizeSaudiMobile(ok), "966500000000", ok);
  }
  for (const bad of ["0400000000", "05000", "+201000000000", "", null]) assert.equal(normalizeSaudiMobile(bad), null, String(bad));
});

test("validateCreateLink: a full body passes; each missing or bad field is one Arabic refusal", () => {
  const good = {
    purpose: "consultation", customerName: "عميل تجريبي", description: "استشارة قانونية", amount: "115",
    vatMode: "inclusive", customerPhone: "0500000000", customerEmail: "Client@Example.invalid", expiresInHours: "48",
  };
  const r = validateCreateLink(good);
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.value.amountHalalas, 11500);
    assert.equal(r.value.customerPhone, "966500000000");
    assert.equal(r.value.customerEmail, "client@example.invalid");
    assert.equal(r.value.title, "استشارة قانونية", "no title → the purpose's label");
    assert.equal(r.value.expiresInHours, 48);
  }
  const noExpiry = validateCreateLink({ ...good, expiresInHours: undefined });
  assert.ok(noExpiry.ok && noExpiry.value.expiresInHours === 72, "72 hours by default");
  for (const [field, value] of [
    ["purpose", "gift"], ["customerName", ""], ["description", " "], ["amount", "0.99"], ["amount", "x"],
    ["vatMode", "none"], ["customerPhone", "123"], ["customerEmail", "not-mail"], ["userId", "not-a-uuid"],
    ["serviceRequestId", "a b"], ["expiresInHours", "0"], ["expiresInHours", "721"],
  ] as const) {
    const bad = validateCreateLink({ ...good, [field]: value });
    assert.equal(bad.ok, false, `${field}=${value}`);
    if (!bad.ok) assert.match(bad.error, /[؀-ۿ]/, "Arabic refusal");
  }
  assert.equal(validateCreateLink(null).ok, false);
  assert.equal(validateCreateLink([]).ok, false);
});

test("a paid invoice → 'paid' with the attempt that paid it and the fetching key's mode", () => {
  const d = decideFromInvoice(invoice({
    status: "paid",
    payments: [payment({ id: "pay_failed", status: "failed" }), payment({ id: "pay_ok", status: "paid" })],
  }), "live");
  assert.deepEqual(d, { kind: "paid", paymentId: "pay_ok", paidAt: "2026-11-29T11:00:00.000Z", amount: 11500, currency: "SAR", mode: "live" });
  // an attempt for another amount is never taken as the paying one
  const odd = decideFromInvoice(invoice({ status: "paid", payments: [payment({ amount: 100 })] }), "test");
  assert.equal(odd.kind === "paid" && odd.paymentId, null);
});

test("a failed card attempt leaves the link open: the invoice's status decides, not the event", () => {
  assert.deepEqual(decideFromInvoice(invoice({ status: "initiated", payments: [payment({ status: "failed" })] }), "test"), { kind: "status", status: "initiated" });
  for (const s of ["canceled", "expired", "on_hold", "refunded", "voided", "failed"] as const) {
    assert.deepEqual(decideFromInvoice(invoice({ status: s }), "test"), { kind: "status", status: s });
  }
  assert.equal(PAYMENT_LINK_STATUS_AR.canceled, "ملغى");
});

test("the invoice Moyasar created must be the one asked for", () => {
  assert.equal(invoiceMatchesLink({ amount: 11500, currency: "SAR" }, 11500), true);
  assert.equal(invoiceMatchesLink({ amount: 11400, currency: "SAR" }, 11500), false);
  assert.equal(invoiceMatchesLink({ amount: 11500, currency: "USD" }, 11500), false);
});

test("test-mode links never count as collected or pending (T-L20-08 ٤)", () => {
  const s = linkStats([
    { status: "paid", mode: "live", total_halalas: 11500 },
    { status: "paid", mode: "test", total_halalas: 999900 },
    { status: "initiated", mode: "live", total_halalas: 20000 },
    { status: "on_hold", mode: "live", total_halalas: 500 },
    { status: "initiated", mode: "test", total_halalas: 777700 },
    { status: "refunded", mode: "live", total_halalas: 3000 },
    { status: "canceled", mode: "live", total_halalas: 4000 },
  ]);
  assert.deepEqual(s, { liveCollectedHalalas: 11500, liveCollectedCount: 1, livePendingHalalas: 20500, livePendingCount: 2, testCount: 2 });
});

test("the search box cannot open another PostgREST filter", () => {
  assert.equal(linkSearchFilter(""), null);
  assert.equal(linkSearchFilter("   "), null);
  const f = linkSearchFilter("محمد علي,status.eq.paid)");
  assert.ok(f);
  assert.equal(f!.split(",").length, 3, "exactly the three name/phone/reference clauses");
  assert.equal(/[()]/.test(f!), false);
  assert.match(f!, /customer_name\.ilike\.%محمد علي/);
  assert.match(linkSearchFilter("٠٥٠٠")!, /%0500%/);
});

test("the WhatsApp message carries the name, the amount, the reference and the link; wa.me gets the 966 number", () => {
  const msg = whatsappMessage({
    customerName: "عميل تجريبي", description: "استشارة قانونية", totalHalalas: 115050,
    url: "https://checkout.example.invalid/i/1", referenceCode: "NZY-PAY-2026-0001", expiresAt: "2026-12-02T10:00:00Z",
  });
  for (const part of ["عميل تجريبي", "استشارة قانونية", "١٬١٥٠٫٥٠ ر.س", "NZY-PAY-2026-0001", "https://checkout.example.invalid/i/1", "ينتهي الرابط"]) {
    assert.ok(msg.includes(part), part);
  }
  const href = waMeHref("0500000000", msg);
  assert.ok(href.startsWith("https://wa.me/966500000000?text="));
  assert.equal(decodeURIComponent(href.split("text=")[1]), msg);
  assert.ok(waMeHref(null, "x").startsWith("https://wa.me/?text="), "no number → the share picker");
});

test("references and public tokens", () => {
  assert.equal(isReferenceCode("NZY-PAY-2026-0001"), true);
  assert.equal(isReferenceCode("NZY-PAY-2026-12345"), true);
  for (const bad of ["NZY-PAY-26-0001", "nzy-pay-2026-0001", "NZY-PAY-2026-01", "NZY-PAY-2026-0001;drop"]) assert.equal(isReferenceCode(bad), false, bad);
  assert.equal(isPublicToken("0123456789abcdef0123456789abcdef"), true);
  assert.equal(isPublicToken("0123456789ABCDEF0123456789abcdef"), false);
  assert.equal(
    linkResultUrl("https://nezamy.sa", "NZY-PAY-2026-0001", "0123456789abcdef0123456789abcdef"),
    "https://nezamy.sa/payments/link-result?ref=NZY-PAY-2026-0001&t=0123456789abcdef0123456789abcdef",
  );
});

const LINK = {
  status: "paid", reference_code: "NZY-PAY-2026-0001", description: "استشارة قانونية", total_halalas: 11500,
  receipt_number: "NZ-2026-000042", paid_at: "2026-11-29T11:00:00Z", payment_url: "https://checkout.example.invalid/i/1",
  expires_at: "2026-12-02T10:00:00Z", mode: "live",
  customer_name: "اسم لا يظهر", customer_phone: "966500000000", customer_email: "hidden@example.invalid",
};

test("the public result view shows the receipt once paid — and never the customer's name, phone or e-mail", () => {
  const now = new Date("2026-11-29T12:00:00Z");
  const paid = linkResultView(LINK, now);
  assert.equal(paid.tone, "success");
  const text = JSON.stringify(paid);
  assert.ok(text.includes("NZ-2026-000042") && text.includes("NZY-PAY-2026-0001"));
  for (const secret of ["اسم لا يظهر", "966500000000", "hidden@example.invalid"]) assert.equal(text.includes(secret), false, secret);
  assert.equal(paid.payHref, null);

  const open = linkResultView({ ...LINK, status: "initiated", receipt_number: null, paid_at: null }, now);
  assert.equal(open.tone, "pending");
  assert.equal(open.refresh, true);
  assert.equal(open.payHref, LINK.payment_url);
  assert.equal(JSON.stringify(open).includes("رقم الإيصال"), false);

  const late = linkResultView({ ...LINK, status: "initiated" }, new Date("2026-12-03T00:00:00Z"));
  assert.equal(late.title, "انتهت صلاحية رابط السداد");
  assert.equal(linkResultView({ ...LINK, status: "canceled" }, now).title, "أُلغي رابط السداد");
  assert.equal(linkResultView({ ...LINK, status: "initiated", payment_url: "javascript:alert(1)" }, now).payHref, null);
  assert.equal(isPastExpiry({ status: "paid", expires_at: "2020-01-01T00:00:00Z" }, now), false, "a paid link never reads as expired");
});

test("the paid notices: admin text names the reference, the receipt and test mode; the customer's has no internal note", () => {
  const a = paidAdminNotice({ ...LINK, mode: "test" });
  assert.match(a.title, /NZY-PAY-2026-0001/);
  assert.match(a.title, /تجريبية/);
  assert.match(a.body, /NZ-2026-000042/);
  assert.equal(a.href, "/dashboard/admin/payment-links");
  const c = paidCustomerNotice(LINK);
  assert.match(c.subject, /NZY-PAY-2026-0001/);
  assert.deepEqual(c.details.map(([k]) => k), ["الرقم المرجعي", "رقم الإيصال", "المبلغ"]);
});

// ─── l24 (owner item ١٢): no silent grey button — every refusal names its field ───

const goodForm = {
  purpose: "consultation", title: "", customerName: "عميل تجريبي", customerPhone: "", customerEmail: "",
  userId: "", serviceRequestId: "", amount: "115", vatMode: "inclusive", description: "استشارة قانونية",
  internalNotes: "", expiresInHours: "72",
};

test("the owner's amounts: 9999999999 and 2000000 are refused as OVER THE MAXIMUM, on the server too", () => {
  // negative control: the old path — sarToHalalas refused 10 digits as a format error, and let 2,000,000 through
  assert.equal(sarToHalalas("9999999999"), null);
  assert.ok((sarToHalalas("2000000") ?? 0) > MAX_TOTAL_HALALAS, "2,000,000 used to pass the body check");
  for (const amount of ["9999999999", "2000000", "١٠٠٠٠٠٠٫٠١", "1000000.01"]) {
    assert.deepEqual(readLinkAmount(amount), { ok: false, error: AMOUNT_OVER_MAX_AR }, amount);
    const r = validateCreateLink({ ...goodForm, amount });
    assert.equal(r.ok, false, amount);
    if (!r.ok) assert.equal(r.error, AMOUNT_OVER_MAX_AR, amount);
    assert.equal(createLinkFormErrors({ ...goodForm, amount }).amount, AMOUNT_OVER_MAX_AR, amount);
  }
  assert.deepEqual(readLinkAmount("1000000"), { ok: true, halalas: MAX_TOTAL_HALALAS }, "exactly 1,000,000 SAR is allowed");
  assert.deepEqual(readLinkAmount("1"), { ok: true, halalas: 100 });
  assert.deepEqual(readLinkAmount("0.99"), { ok: false, error: AMOUNT_MIN_AR });
  for (const bad of ["", "abc", "-5", "1.234", "0"]) assert.deepEqual(readLinkAmount(bad), { ok: false, error: AMOUNT_FORMAT_AR }, bad);
});

test("exclusive VAT above the cap after tax: a WARNING on the form, never a block — the server's VAT-aware cap decides", () => {
  const body = { ...goodForm, amount: "900000", vatMode: "exclusive" };
  assert.equal(createLinkAmountWarning(body), AMOUNT_OVER_MAX_AFTER_VAT_AR);
  assert.equal(createLinkFormErrors(body).amount, undefined, "not a blocking error: without a VAT number the server accepts it");
  assert.equal(validateCreateLink(body).ok, true, "the server decides with the real VAT status (paymentLinksCore)");
  assert.equal(createLinkAmountWarning({ ...body, vatMode: "inclusive" }), null);
  assert.equal(createLinkAmountWarning({ ...body, vatMode: "agency_pass_through_234" }), null);
  assert.equal(createLinkAmountWarning({ ...body, amount: "869565.21" }), null, "≤ 1,000,000 SAR after VAT");
  assert.equal(createLinkAmountWarning({ ...body, amount: "9999999999" }), null, "a typed amount over the cap is an ERROR, not a warning");
});

test("every field's reason at once (the form), the first one in order (the server) — one set of checks", () => {
  const bad = {
    purpose: "gift", customerName: " ", description: "", internalNotes: "x".repeat(1001), customerPhone: "123",
    customerEmail: "not-mail", userId: "nope", serviceRequestId: "a b", amount: "9999999999", vatMode: "none",
    expiresInHours: "721",
  };
  const errors = createLinkFormErrors(bad);
  assert.deepEqual(Object.keys(errors).sort(), [...CREATE_LINK_FIELDS].sort(), "every field is named");
  assert.equal(errors.customerPhone, "رقم الجوال غير صحيح — اكتبه مثل 05XXXXXXXX");
  assert.equal(errors.customerEmail, "البريد الإلكتروني غير صحيح");
  assert.equal(errors.userId, "معرّف الحساب غير صالح");
  assert.equal(errors.expiresInHours, EXPIRY_RANGE_AR);
  for (const v of Object.values(errors)) assert.match(v as string, /[؀-ۿ]/, "Arabic");
  // dropping fields one by one: the server's refusal is always the form's FIRST error
  const body: Record<string, unknown> = { ...bad };
  for (const f of CREATE_LINK_FIELDS) {
    const formErrors = createLinkFormErrors(body);
    const first = CREATE_LINK_FIELDS.find((k) => formErrors[k]);
    const server = validateCreateLink(body);
    assert.equal(server.ok, false);
    if (!server.ok) assert.equal(server.error, formErrors[first as (typeof CREATE_LINK_FIELDS)[number]], `after fixing up to ${f}`);
    body[f] = (goodForm as Record<string, unknown>)[f];
  }
  assert.equal(validateCreateLink(body).ok, true);
  assert.deepEqual(createLinkFormErrors(body), {});
  for (const h of ["0", "721", "abc", "1.5"]) assert.equal(createLinkFormErrors({ ...goodForm, expiresInHours: h }).expiresInHours, EXPIRY_RANGE_AR, h);
  for (const h of ["1", "720", ""]) assert.equal(createLinkFormErrors({ ...goodForm, expiresInHours: h }).expiresInHours, undefined, h);
});

test("the admin screen: a clickable button, per-field errors, the owner's preview sentence, * and (اختياري)", () => {
  const page = readFileSync(new URL("../../app/dashboard/admin/payment-links/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /disabled=\{!canSubmit/, "the silent grey button is gone");
  assert.match(page, /disabled=\{busy === "create"\}/);
  assert.match(page, /createLinkFormErrors\(form\)/);
  assert.match(page, /createLinkAmountWarning\(form\)/);
  assert.match(page, /AMOUNT_PREVIEW_INVALID_AR/);
  assert.match(page, /AMOUNT_RANGE_HINT_AR/);
  assert.match(page, /preview\.totalHalalas > MAX_TOTAL_HALALAS/);
  assert.match(page, /جوال العميل \(اختياري — لرسالة واتساب\)/);
  assert.match(page, /ملاحظة داخلية \(اختياري — لا تظهر للعميل\)/);
  for (const f of ["purpose", "customerName", "amount", "description"]) {
    assert.match(page, new RegExp(`htmlFor="pl-field-${f}">[^<]*\\{req\\}`), `${f} is marked required`);
  }
  for (const f of CREATE_LINK_FIELDS) assert.match(page, new RegExp(`<FieldError id="pl-err-${f}"`), `${f} shows its error`);
  assert.equal(AMOUNT_PREVIEW_INVALID_AR, "المبلغ غير صالح أو يتجاوز الحد الأقصى المسموح لرابط السداد (١٬٠٠٠٬٠٠٠ ر.س).");
});
