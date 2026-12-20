/**
 * receiptShellView.ts — the view model of <NezamyReceiptShell />, the one A4
 * design of every platform invoice and receipt (owner 2026-12-07 package,
 * Section 2; template 03_قالب_الفواتير_والإيصالات_المعتمد_NezamyReceiptShell.html).
 *
 * PRESENTATION ONLY. Every amount is the row's own halalas; every document
 * decision is the existing view's:
 *   - freeActivationView  — a granted full discount, or nothing;
 *   - receiptView         — tax invoice (with its ZATCA TLV payload) or a
 *                           receipt with the reason it is not one, «إيصال
 *                           سداد» for an order charged with no VAT, the test
 *                           notice;
 *   - creditNoteView      — the credit note of a refund / void.
 * This file only writes them the template's way: Latin digits ("3,790.00
 * SAR", "2026/12/07 · 21:58 (الرياض)"), the 7-column line table, the totals,
 * the amount in words (tafqit), and which QR the sheet carries.
 *
 * Nothing is printed that was not read: no licence number, no payment
 * reference, no validity end date (none of them is in the rows the pages
 * read) — the cell then says what is known.
 *
 * L-09 (owner, v3 12-11): «إخفاء سطر الخصم إذا لم يوجد خصم». The «الخصم /
 * المنحة» column stays; a line with no discount reads 0.00 (the template's
 * paid mode), never «—»; the discount row in the totals appears only for a
 * real discount — the free activation's grant, or a paid order's coupon /
 * founder discount (orderDiscount.ts, read beside the card digits and
 * printed only when it adds up to the order's net).
 *
 * Pure: relative imports only, so `node --test` loads it.
 */
import { tafqit } from "../services/tafqit.ts";
import { baseAccountTypeLabelAr } from "../admin/accountTypeConvert.ts";
import { BILLING_LABEL_AR, isBilling } from "../pricing/priceBook.ts";
import { LEGAL_NAME_AR } from "../../constants/legalIdentity.ts";
import { isBillingCompanyComplete } from "./moyasarConfig.ts";
import type { BillingCompany, BillingCreditNote, BillingOrder, creditNoteView, receiptView } from "./billingView.ts";
import type { FreeActivationRow, freeActivationView } from "./freeActivationView.ts";
import { checkedOrderDiscount, orderDiscountLabelAr, type OrderDiscount } from "./orderDiscount.ts";

type InvoiceView = NonNullable<ReturnType<typeof receiptView>>;
type NoteView = NonNullable<ReturnType<typeof creditNoteView>>;
type FreeView = NonNullable<ReturnType<typeof freeActivationView>>;

/** The site the free-activation QR opens (the receipt's own page). */
export const RECEIPT_SITE = "https://nezamy.sa";
export const RECEIPT_SUPPORT_EMAIL = "info@nezamy.sa";
export const COMPANY_INCOMPLETE_AR = "بيانات المنشأة غير مكتملة";
const NOT_AVAILABLE_AR = "غير متاح";
const DASH = "—";

/** Who the document is for, as the page read it (null fields: not read / empty). */
export interface ReceiptBeneficiary {
  name: string | null;
  userType: string | null;
  phone: string | null;
  email: string | null;
}

export interface ShellPair { label: string; value: string; ltr?: boolean }
export interface ShellLine {
  index: string;
  main: string;
  sub: string | null;
  qty: string;
  /** Price before VAT ("3,790.00", or «مشمول» for an included line). */
  unit: string;
  discount: string;
  /** Null when the document has no VAT column (nothing charged with VAT). */
  vat: string | null;
  total: string;
}
export interface ShellTotalRow { label: string; value: string; tone?: "discount" }
export interface ReceiptShellModel {
  /** data-document of the sheet (the values the pages had before the shell). */
  kind: "free-activation" | "tax-invoice" | "receipt" | "credit-note";
  tone: "free" | "paid" | "credit";
  title: string;
  titleEn: string;
  status: { label: string; tone: "free" | "paid" | "muted" };
  /** The test-payment line, at the top of the sheet. */
  banner: string | null;
  meta: ShellPair[];
  /** The masthead / footer name: billing_company's, else the platform's public legal name. */
  brandEntity: string;
  issuer: ShellPair[] | null;
  issuerNotice: string | null;
  beneficiary: ShellPair[];
  ribbon: Array<{ label: string; value: string }>;
  showVat: boolean;
  lines: ShellLine[];
  totals: ShellTotalRow[];
  grand: { label: string; value: string };
  words: string;
  qr: { payload: string; title: string; sub: string; caption: string | null } | null;
  notice: { lead: string; text: string };
  /** Small lines inside the sheet under the totals (refund, original invoice). */
  notes: string[];
}

// ── formatting ─────────────────────────────────────────────────────────────

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
/** «٣٬٧٩٠٫٥٠» → "3,790.50": the template writes every figure in Latin digits. */
export function latinDigits(text: string): string {
  return text
    .replace(/[٠-٩]/g, d => String(ARABIC_INDIC.indexOf(d)))
    .replace(/٬/g, ",")
    .replace(/٫/g, ".");
}

/** 435850 → "4,358.50" (Latin, grouped, two decimals). Throws on a non-integer. */
export function sarAmount(halalas: number): string {
  if (!Number.isSafeInteger(halalas)) throw new RangeError(`sarAmount: expected integer halalas, got ${halalas}`);
  const sign = halalas < 0 ? "-" : "";
  const abs = Math.abs(halalas);
  const riyals = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}${riyals}.${String(abs % 100).padStart(2, "0")}`;
}
export const sarText = (halalas: number) => `${sarAmount(halalas)} SAR`;

const RIYADH = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
/** Riyadh wall time: { date: "2026/12/07", time: "21:58" }, or null for an unreadable value. */
export function riyadhDateTime(value: string | null | undefined): { date: string; time: string } | null {
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  const parts = Object.fromEntries(RIYADH.formatToParts(new Date(value)).map(p => [p.type, p.value]));
  return { date: `${parts.year}/${parts.month}/${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}
/** "2026/12/07 · 21:58 (الرياض)" — the issue time a document carries. */
export function issuedAtLatin(value: string | null | undefined): string {
  const at = riyadhDateTime(value);
  return at ? `${at.date} · ${at.time} (الرياض)` : NOT_AVAILABLE_AR;
}

/** The amount in words, from the halalas (tafqit rounds to the halala itself). */
export function amountWordsAr(halalas: number): string {
  return tafqit(halalas / 100);
}

/** "+966 5X XXX 1234" for a Saudi mobile, "•••• 1234" for another phone, "s•••@example.test" for an email; null when neither is usable. */
export function maskedContact(person: Pick<ReceiptBeneficiary, "phone" | "email"> | null): string | null {
  if (!person) return null;
  const digits = (person.phone ?? "").replace(/\D/g, "");
  const saudi = /^(?:966|0)?(5\d{8})$/.exec(digits);
  if (saudi) return `+966 ${saudi[1][0]}X XXX ${saudi[1].slice(-4)}`;
  if (digits.length >= 8) return `•••• ${digits.slice(-4)}`;
  const email = (person.email ?? "").trim();
  const at = email.indexOf("@");
  if (at > 0 && at < email.length - 1 && !/\s/.test(email)) return `${email[0]}•••@${email.slice(at + 1)}`;
  return null;
}

/** «يوم واحد» / «يومان» / «3 أيام» / «30 يوماً». */
function daysAr(n: number): string {
  if (n === 1) return "يوم واحد";
  if (n === 2) return "يومان";
  if (n >= 3 && n <= 10) return `${n} أيام`;
  return `${n} يوماً`;
}
const pointsAr = (n: number) => `${sarGroup(n)} نقطة`;
const sarGroup = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const billingAr = (billing: string | null | undefined) => (isBilling(billing) ? BILLING_LABEL_AR[billing] : null);

// ── the shared parts ───────────────────────────────────────────────────────

function issuerOf(company: unknown): { issuer: ShellPair[] | null; issuerNotice: string | null; brandEntity: string } {
  if (!isBillingCompanyComplete(company)) return { issuer: null, issuerNotice: COMPANY_INCOMPLETE_AR, brandEntity: LEGAL_NAME_AR };
  const c = company as BillingCompany;
  return {
    issuer: [
      { label: "الاسم النظامي:", value: c.legal_name_ar },
      { label: "السجل التجاري (CR):", value: c.cr_number, ltr: true },
      { label: "الرقم الضريبي (VAT):", value: c.vat_number, ltr: true },
      { label: "العنوان الوطني:", value: latinDigits(c.address_ar) },
    ],
    issuerNotice: null,
    brandEntity: c.legal_name_ar,
  };
}

function beneficiaryOf(person: ReceiptBeneficiary | null, channel: string): ShellPair[] {
  const rows: ShellPair[] = [{ label: "اسم المستفيد:", value: person?.name?.trim() || NOT_AVAILABLE_AR }];
  if (person?.userType) rows.push({ label: "نوع الحساب:", value: baseAccountTypeLabelAr(person.userType) });
  const contact = maskedContact(person);
  if (contact) rows.push({ label: "معرّف التواصل المسجّل:", value: contact, ltr: true });
  rows.push({ label: "قناة التفعيل / السداد:", value: channel });
  return rows;
}

const metaRows = (number: string, issuedAt: string | null | undefined, ref?: [string, string]): ShellPair[] => [
  { label: "رقم المستند:", value: number, ltr: true },
  { label: "تاريخ ووقت الإصدار:", value: issuedAtLatin(issuedAt) },
  ...(ref ? [{ label: ref[0], value: ref[1], ltr: true }] : []),
];

const VAT_ROW_AR = "ضريبة القيمة المضافة (15% VAT)";

// ── free activation ────────────────────────────────────────────────────────

export const FREE_NOTICE_AR =
  "صدر هذا الإيصال الرسمي لتوثيق منح وتفعيل الباقة أعلاه مجاناً بنسبة خصم 100% بموجب كود المنحة المعتمد دون تحصيل أي مقابل نقدي أو إلكتروني؛ وعليه لا تستحق ضريبة قيمة مضافة وتُعد القيمة المستحقة صفراً (0.00 SAR).";

/**
 * Mode 1 of the template. VAT column and rows at 0.00 only while the issuer
 * is VAT-registered (billing_company complete); before that no VAT line at
 * all (l16 A-01: never a VAT figure on a document of an unregistered seller).
 */
export function freeActivationShell(view: FreeView | null, row: FreeActivationRow, company: unknown, person: ReceiptBeneficiary | null, origin: string = RECEIPT_SITE): ReceiptShellModel | null {
  if (!view) return null;
  const seller = issuerOf(company);
  const showVat = seller.issuer !== null;
  const list = row.list_net_halalas;
  const code = row.coupon_code;
  const points = typeof row.points === "number" && row.points > 0 ? row.points : 0;
  const days = typeof row.library_days === "number" && row.library_days > 0 ? row.library_days : 0;
  const duration = days ? daysAr(days) : billingAr(row.billing) ?? DASH;
  const item = latinDigits(view.item);
  const zero = sarAmount(0);
  const lines: ShellLine[] = [{
    index: "1", main: item, sub: `كود المنحة ${code}`,
    qty: row.kind === "points" ? pointsAr(points) : duration === DASH ? "1" : duration,
    unit: sarAmount(list), discount: sarAmount(-list), vat: showVat ? zero : null, total: zero,
  }];
  // the points a plan / days code added beside it (a points or bundle code already names them)
  if (points && row.kind !== "points" && row.kind !== "bundle") {
    lines.push({
      index: "2", main: `رصيد النقاط الذكية الممنوحة مع الكود ${code}`, sub: "رصيد استخدام أدوات الذكاء الاصطناعي والصياغة القانونية مضاف تلقائياً للحساب",
      qty: pointsAr(points), unit: "مشمول", discount: zero, vat: showVat ? zero : null, total: zero,
    });
  }
  return {
    kind: "free-activation",
    tone: "free",
    title: view.title,
    titleEn: "FREE ACTIVATION RECEIPT",
    status: { label: "مفعّل مجاناً", tone: "free" },
    banner: null,
    meta: metaRows(view.number, view.issuedAt, ["المرجع / التفويض:", code]),
    ...seller,
    beneficiary: beneficiaryOf(person, `كود منحة (${code})`),
    ribbon: [
      { label: "الباقة / الخدمة المفعّلة", value: item },
      { label: "مدة السريان", value: duration },
      { label: "النقاط الذكية", value: points ? `+${pointsAr(points)}` : DASH },
      { label: "طبيعة المستند", value: "منحة كاملة 100% (مجاني)" },
    ],
    showVat,
    lines,
    totals: [
      { label: "المجموع قبل الخصم والضريبة", value: sarText(list) },
      { label: `خصم كود المنحة ${code} · 100%`, value: sarText(-list), tone: "discount" },
      ...(showVat ? [{ label: "المبلغ الخاضع لضريبة القيمة المضافة", value: sarText(0) }, { label: VAT_ROW_AR, value: sarText(0) }] : []),
    ],
    grand: { label: "الصافي المدفوع · Total Paid", value: sarText(0) },
    words: `${amountWordsAr(0)} — تفعيل مجاني بموجب كود منحة معتمد.`,
    qr: {
      payload: `${origin.replace(/\/+$/, "")}/dashboard/billing/activation/${row.id}`,
      title: "رمز الإيصال الإلكتروني",
      sub: "امسح الرمز لفتح الإيصال في حساب المستفيد على منصة نظامي",
      caption: `${view.number} · nezamy.sa`,
    },
    notice: { lead: "إقرار نظامي وضريبي (تفعيل مجاني):", text: FREE_NOTICE_AR },
    notes: [],
  };
}

// ── paid order ─────────────────────────────────────────────────────────────

export const TAX_INVOICE_LEGAL_AR =
  "صدرت هذه الفاتورة الضريبية المبسطة إلكترونياً وفقاً لمتطلبات لائحة الفوترة الإلكترونية الصادرة عن هيئة الزكاة والضريبة والجمارك بالمملكة العربية السعودية (المرحلة الأولى)، وتشمل ضريبة القيمة المضافة بنسبة 15% وفق الأنظمة المعمول بها.";

/**
 * Mode 2 of the template (tax invoice), or the same sheet as a receipt with
 * receiptView's reason. `discount` (L-09): the order's own discount, shown
 * only when it adds up to the order's net.
 */
export function invoiceShell(view: InvoiceView, order: BillingOrder, person: ReceiptBeneficiary | null, discount: OrderDiscount | null = null): ReceiptShellModel {
  const seller = issuerOf(view.company);
  const showVat = !view.noVat;
  const billing = view.billing;
  const item = latinDigits(view.item);
  const lastFour = typeof order.last_four === "string" && /^\d{4}$/.test(order.last_four) ? order.last_four : null;
  const credited = typeof order.credited_points === "number" && order.credited_points > 0 ? order.credited_points : 0;
  const paidInFull = order.status === "paid";
  const off = checkedOrderDiscount(discount, order.net_halalas);
  const totals: ShellTotalRow[] = [
    // L-09: the discount row only for a real discount
    ...(off
      ? [
          { label: "المجموع قبل الخصم والضريبة", value: sarText(off.listNetHalalas) },
          { label: orderDiscountLabelAr(off), value: sarText(-off.discountHalalas), tone: "discount" as const },
        ]
      : []),
    ...(showVat
      ? [{ label: "المبلغ قبل الضريبة", value: sarText(order.net_halalas) }, { label: VAT_ROW_AR, value: sarText(order.vat_halalas) }]
      : []),
  ];
  const notes: string[] = [];
  if (order.refunded_halalas > 0) {
    totals.push({ label: "المبلغ المسترد", value: sarText(-order.refunded_halalas), tone: "discount" });
    notes.push(view.creditNoteNumber
      ? `رُدّ ${sarText(order.refunded_halalas)} بموجب الإشعار الدائن ${view.creditNoteNumber}.`
      : `رُدّ ${sarText(order.refunded_halalas)} إلى وسيلة الدفع.`);
  }
  return {
    kind: view.isTaxInvoice ? "tax-invoice" : "receipt",
    tone: "paid",
    title: view.title,
    titleEn: view.isTaxInvoice ? "SIMPLIFIED TAX INVOICE" : "PAYMENT RECEIPT",
    status: paidInFull ? { label: view.isTaxInvoice ? "مدفوعة بالكامل" : "مدفوع بالكامل", tone: "paid" } : { label: view.status, tone: "muted" },
    banner: view.testNotice,
    meta: metaRows(view.number ?? NOT_AVAILABLE_AR, order.paid_at),
    ...seller,
    beneficiary: beneficiaryOf(person, lastFour
      ? `بطاقة تنتهي بـ ${lastFour}`
      // release 33: no card was used; the reference is isolated so its digits keep their order in the Arabic line
      : order.bank_reference ? `تحويل بنكي، مرجعه \u2066${order.bank_reference}\u2069` : "تفاصيل البطاقة غير متاحة"),
    ribbon: [
      { label: "الباقة / الخدمة", value: item },
      { label: "مدة الاشتراك", value: billing ?? DASH },
      { label: "النقاط الذكية", value: credited ? `+${pointsAr(credited)}` : DASH },
      { label: "طبيعة المستند", value: view.isTaxInvoice ? "فاتورة ضريبية مبسطة (ZATCA)" : view.noVat ? "إيصال سداد دون ضريبة" : "إيصال بالمبلغ المدفوع" },
    ],
    showVat,
    lines: [{
      index: "1", main: item, sub: billing ? `مدة الاشتراك: ${billing}` : null, qty: billing ?? "1",
      unit: sarAmount(off ? off.listNetHalalas : order.net_halalas), discount: sarAmount(off ? -off.discountHalalas : 0),
      vat: showVat ? sarAmount(order.vat_halalas) : null, total: sarAmount(order.total_halalas),
    }],
    totals,
    grand: showVat
      ? { label: "الإجمالي الشامل للضريبة · Incl. VAT", value: sarText(order.total_halalas) }
      : { label: "المبلغ المدفوع · Total Paid", value: sarText(order.total_halalas) },
    words: amountWordsAr(order.total_halalas),
    qr: view.isTaxInvoice && view.qrPayload
      ? { payload: view.qrPayload, title: "رمز الزكاة والضريبة (ZATCA QR)", sub: "رمز استجابة سريعة بصيغة Base64 TLV — متوافق مع الفوترة الإلكترونية (المرحلة الأولى)", caption: null }
      : null,
    notice: view.isTaxInvoice
      ? { lead: "إشعار نظامي (فاتورة ضريبية مبسطة):", text: `${TAX_INVOICE_LEGAL_AR} ${view.taxInvoiceNotice}` }
      : { lead: "تنبيه:", text: view.taxInvoiceNotice },
    notes,
  };
}

// ── credit note ────────────────────────────────────────────────────────────

/** The credit note on the same sheet: the original invoice named, the refunded amounts, no QR (creditNoteView has none). */
export function creditNoteShell(view: NoteView, note: BillingCreditNote, person: ReceiptBeneficiary | null): ReceiptShellModel {
  const seller = issuerOf(view.company);
  const showVat = !view.noVat;
  const item = latinDigits(view.item);
  const isVoid = note.method === "void";
  return {
    kind: "credit-note",
    tone: "credit",
    title: view.title,
    titleEn: "CREDIT NOTE",
    status: { label: isVoid ? "إلغاء العملية" : "استرداد كامل", tone: "muted" },
    banner: view.testNotice,
    meta: metaRows(view.number, note.issued_at, ["الفاتورة الأصلية:", view.invoiceNumber]),
    ...seller,
    beneficiary: beneficiaryOf(person, isVoid ? "إلغاء لدى مزوّد الدفع قبل التسوية" : "الرد إلى وسيلة الدفع نفسها"),
    ribbon: [
      { label: "الباقة / الخدمة", value: item },
      { label: "مدة الاشتراك", value: view.billing ?? DASH },
      { label: "الفاتورة الأصلية", value: view.invoiceNumber },
      { label: "طبيعة المستند", value: "إشعار دائن" },
    ],
    showVat,
    lines: [{
      index: "1", main: item, sub: view.reason, qty: view.billing ?? "1",
      unit: sarAmount(note.net_halalas), discount: sarAmount(0), vat: showVat ? sarAmount(note.vat_halalas) : null, total: sarAmount(note.total_halalas),
    }],
    totals: showVat
      ? [{ label: "المبلغ المسترد قبل الضريبة", value: sarText(note.net_halalas) }, { label: `${VAT_ROW_AR} المستردة`, value: sarText(note.vat_halalas) }]
      : [],
    grand: showVat
      ? { label: "الإجمالي المسترد شاملاً الضريبة · Total Refunded", value: sarText(note.total_halalas) }
      : { label: "المبلغ المسترد · Total Refunded", value: sarText(note.total_halalas) },
    words: amountWordsAr(note.total_halalas),
    qr: null,
    notice: { lead: "إشعار دائن:", text: `السبب: ${view.reason}. ${view.feeNote}` },
    notes: [`يخص الفاتورة رقم ${view.invoiceNumber} الصادرة في ${issuedAtLatin(note.invoice_issued_at)}.`],
  };
}
