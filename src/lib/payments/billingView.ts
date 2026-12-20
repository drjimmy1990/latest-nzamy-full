import { formatHalalas, orderLabelAr, orderLabelWithPointsAr, PAYABLE_ITEMS, type PayableItem } from "./catalog.ts";
import { LIBRARY_SEAT_ITEM_ID, librarySeatsOrderLabelAr } from "../pricing/librarySeats.ts";
import { BILLING_LABEL_AR, isBilling } from "../pricing/priceBook.ts";
import { isBillingCompanyComplete } from "./moyasarConfig.ts";
import { zatcaQrPayload } from "./zatcaQr.ts";

export interface BillingOrder {
  id: string;
  item_id: string;
  /** monthly / quarterly / semiannual / yearly / once (payment_orders.billing). */
  billing?: string | null;
  net_halalas: number;
  vat_halalas: number;
  total_halalas: number;
  currency: string;
  status: string;
  receipt_number: string | null;
  paid_at: string | null;
  refunded_halalas: number;
  created_at?: string;
  last_four?: string | null;
  live?: boolean | null;
  /**
   * Task F fix round 1: the points this order's purchase lot credited
   * (points_lots.points_total), read beside the order. Absent or null when
   * there is no lot or the read failed — the label then comes from the book.
   */
  credited_points?: number | null;
  /** payment_orders.merchant: only a 'platform' order is the platform's tax invoice (l7). */
  merchant?: string | null;
  /** l7: the number of this order's credit note (payment_credit_notes), when one was issued. */
  credit_note_number?: string | null;
  /** Release 30: an extra-seat order's count of named library seats (metadata, read with the service client on the receipt). */
  seat_count?: number | null;
  /** Release 33: the bank's reference as typed, only on a renewal recorded from a bank transfer (metadata, service client). */
  bank_reference?: string | null;
}
/** One payment_credit_notes row (20261127_30), as the user's RLS client or the service client reads it. */
export interface BillingCreditNote {
  number: string;
  order_id: string;
  invoice_number: string;
  invoice_issued_at: string;
  item_id: string;
  billing: string | null;
  method: string;
  net_halalas: number;
  vat_halalas: number;
  total_halalas: number;
  currency: string;
  live: boolean;
  issued_at: string;
}
export const CREDIT_NOTE_COLUMNS = "number,order_id,invoice_number,invoice_issued_at,item_id,billing,method,net_halalas,vat_halalas,total_halalas,currency,live,issued_at";
export interface BillingCard {
  id: string;
  merchant: string;
  brand: string | null;
  last_four: string | null;
  exp_month: string | null;
  exp_year: string | null;
  status: string;
}
export interface BillingLot {
  id: string;
  points_left: number;
  points_total: number;
  expires_at: string;
  source: string;
  /** 20261127_40: 'library_agent' = spent only by the library assistant; absent before it runs. */
  wallet_scope?: string | null;
}
export interface BillingData {
  orders: BillingOrder[];
  cards: BillingCard[];
  lots: BillingLot[];
  pointsBalance: number;
}
export interface BillingCompany {
  legal_name_ar: string;
  cr_number: string;
  vat_number: string;
  address_ar: string;
}
export const arabicDigits = (value: string | number) => String(value).replace(/\d/g, d => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
export function cardLabel(lastFour: unknown): string {
  return typeof lastFour === "string" && /^\d{4}$/.test(lastFour)
    ? `بطاقة تنتهي بـ ${arabicDigits(lastFour)}` : "بطاقة محفوظة";
}
export function billingItemAr(itemId: string, catalog: Readonly<Record<string, PayableItem>> = PAYABLE_ITEMS): string {
  // resolve, not sell: a receipt for a retired plan keeps the name it was sold under (R3)
  return orderLabelAr(itemId, catalog) ?? "عملية شراء";
}
/** An order's line: a top-up names the points its lot actually credited (Task F fix round 1), else billingItemAr. */
export function billingOrderItemAr(order: Pick<BillingOrder, "item_id" | "credited_points" | "seat_count">, catalog: Readonly<Record<string, PayableItem>> = PAYABLE_ITEMS): string {
  // release 30: extra named library seats name their count when it was read (the receipt)
  if (order.item_id === LIBRARY_SEAT_ITEM_ID) return librarySeatsOrderLabelAr(order.seat_count);
  return orderLabelWithPointsAr(order.item_id, order.credited_points, catalog) ?? "عملية شراء";
}
/** «شهري» / «ربع سنوي» / «نصف سنوي» / «سنوي» / «دفعة واحدة» for an order's billing; null when unknown. */
export function orderBillingAr(billing: string | null | undefined): string | null {
  return isBilling(billing) ? BILLING_LABEL_AR[billing] : null;
}
export function orderStatusAr(status: string): string {
  const labels: Record<string, string> = { created: "قيد التجهيز", initiated: "بانتظار الدفع", paid: "مدفوع", failed: "لم يكتمل الدفع", refunded: "مسترد", voided: "ملغى لدى مزوّد الدفع", cancelled: "ملغى" };
  return Object.hasOwn(labels, status) ? labels[status] : "غير معروف";
}
export function billingDateAr(value: string | null | undefined): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "غير متاح";
  return new Intl.DateTimeFormat("ar-SA-u-ca-gregory", { dateStyle: "medium", timeZone: "Asia/Riyadh" }).format(new Date(value));
}
/** «١٩ نوفمبر ٢٠٢٦، ٩:٠٠ ص» — the issue time a tax invoice must carry (Riyadh). */
export function billingDateTimeAr(value: string | null | undefined): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "غير متاح";
  return new Intl.DateTimeFormat("ar-SA-u-ca-gregory", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" }).format(new Date(value));
}
/** A receipt exists only for money actually taken: paid, or paid then refunded. A voided payment never settled. */
const RECEIPT_STATUSES: readonly string[] = ["paid", "refunded"];
export function hasReceipt(order: Pick<BillingOrder, "status" | "receipt_number">): boolean {
  return !!order.receipt_number && RECEIPT_STATUSES.includes(order.status);
}
export const TAX_INVOICE_TITLE_AR = "فاتورة ضريبية مبسطة";
export const RECEIPT_TITLE_AR = "إيصال دفع";
/** The honest line under a document that is NOT (yet) a tax invoice, by cause. */
export const NOT_TAX_INVOICE_AR = {
  company: "لا تصدر الفاتورة الضريبية المبسطة حتى تكتمل بيانات المنشأة (الاسم والرقم الضريبي)؛ هذا إيصال بالمبلغ المدفوع.",
  test: "عملية تجريبية: لا تصدر لها فاتورة ضريبية.",
  office: "هذا إيصال بالمبلغ المدفوع؛ تصدر الفاتورة الضريبية من الجهة المستفيدة.",
} as const;
export const TAX_INVOICE_NOTE_AR = "فاتورة ضريبية مبسطة صادرة آلياً عند الدفع، ورقمها رقم العملية.";
/**
 * l16 (A-01, owner 25 Nov §1.1): an order charged with NO VAT (no VAT number
 * saved yet) is a «إيصال سداد» with the owner's line — no VAT row, no QR,
 * never «0 % VAT» and never a blank VAT number.
 */
export const NO_VAT_RECEIPT_TITLE_AR = "إيصال سداد";
export const NO_VAT_LINE_AR = "لا تُضاف ضريبة القيمة المضافة قبل إدخال الرقم الضريبي؛ هذا إيصال بالمبلغ المدفوع.";

/**
 * The paid order's document (batch l7): a simplified tax invoice with its
 * ZATCA QR when the order is a LIVE PLATFORM payment and billing_company is
 * complete (name, CR, VAT no., address); otherwise the payment receipt with
 * the reason it is not a tax invoice. Amounts are the order's own; current
 * catalog prices never replace them. Issue time = paid_at.
 */
export function receiptView(order: BillingOrder, company: unknown) {
  if (!hasReceipt(order) || !order.paid_at) return null;
  const amounts = [order.net_halalas, order.vat_halalas, order.total_halalas, order.refunded_halalas];
  if (order.currency !== "SAR" || !amounts.every(v => Number.isSafeInteger(v) && v >= 0) || order.total_halalas <= 0 || order.total_halalas !== order.net_halalas + order.vat_halalas || order.refunded_halalas > order.total_halalas) return null;
  const seller = isBillingCompanyComplete(company) ? company as BillingCompany : null;
  const cause: keyof typeof NOT_TAX_INVOICE_AR | null = order.live === false ? "test" : order.merchant !== "platform" || order.live !== true ? "office" : !seller ? "company" : null;
  let qrPayload: string | null = null;
  if (!cause && seller) {
    try { qrPayload = zatcaQrPayload({ sellerName: seller.legal_name_ar, vatNumber: seller.vat_number, timestamp: order.paid_at, totalHalalas: order.total_halalas, vatHalalas: order.vat_halalas }); }
    catch { qrPayload = null; }
  }
  const isTaxInvoice = !!qrPayload;
  // l16 (A-01): no VAT charged → «إيصال سداد», one amount row, the owner's line
  const noVat = !isTaxInvoice && order.vat_halalas === 0;
  const total = formatHalalas(order.total_halalas);
  const amountRows: Array<[string, string]> = noVat
    ? [["المبلغ المدفوع", total]]
    : [["المبلغ قبل الضريبة", formatHalalas(order.net_halalas)], ["ضريبة القيمة المضافة ١٥٪", formatHalalas(order.vat_halalas)], ["الإجمالي شاملاً الضريبة", total]];
  return {
    title: isTaxInvoice ? TAX_INVOICE_TITLE_AR : noVat ? NO_VAT_RECEIPT_TITLE_AR : RECEIPT_TITLE_AR,
    noVat,
    amountRows,
    isTaxInvoice,
    qrPayload,
    issuedAt: billingDateTimeAr(order.paid_at),
    creditNoteNumber: order.credit_note_number ?? null,
    testNotice: order.live === false ? "إيصال تجريبي — لم تُخصم أموال حقيقية" : null,
    number: order.receipt_number,
    date: billingDateAr(order.paid_at),
    item: billingOrderItemAr(order),
    billing: orderBillingAr(order.billing),
    net: formatHalalas(order.net_halalas),
    vatLabel: "ضريبة القيمة المضافة ١٥٪",
    vat: formatHalalas(order.vat_halalas),
    total: formatHalalas(order.total_halalas),
    refunded: formatHalalas(order.refunded_halalas),
    status: orderStatusAr(order.status),
    lastFour: typeof order.last_four === "string" && /^\d{4}$/.test(order.last_four) ? arabicDigits(order.last_four) : null,
    company: isBillingCompanyComplete(company) ? company as BillingCompany : null,
    companyNotice: "بيانات المنشأة غير مكتملة",
    taxInvoiceNotice: isTaxInvoice ? TAX_INVOICE_NOTE_AR : noVat ? NO_VAT_LINE_AR : NOT_TAX_INVOICE_AR[cause ?? "company"],
  };
}

const CREDIT_METHOD_AR: Record<string, string> = { refund: "استرداد كامل إلى وسيلة الدفع نفسها", void: "إلغاء العملية لدى مزوّد الدفع قبل تسويتها" };
/**
 * The credit note of a refunded / voided order (batch l7, decision 10): it
 * names the original invoice, and reverses the full amount incl. VAT with no
 * fee. Null for a malformed row (the page then says it is unavailable).
 */
export function creditNoteView(note: BillingCreditNote | null, company: unknown) {
  if (!note || typeof note.number !== "string" || !note.number) return null;
  const amounts = [note.net_halalas, note.vat_halalas, note.total_halalas];
  if (note.currency !== "SAR" || !amounts.every(v => Number.isSafeInteger(v) && v >= 0) || note.total_halalas <= 0 || note.total_halalas !== note.net_halalas + note.vat_halalas) return null;
  // l16 (A-01): a refund of an order charged with no VAT shows no VAT row
  const noVat = note.vat_halalas === 0;
  const total = formatHalalas(note.total_halalas);
  return {
    noVat,
    amountRows: (noVat
      ? [["المبلغ المسترد", total]]
      : [["المبلغ المسترد قبل الضريبة", formatHalalas(note.net_halalas)], ["ضريبة القيمة المضافة ١٥٪ المستردة", formatHalalas(note.vat_halalas)], ["الإجمالي المسترد شاملاً الضريبة", total]]) as Array<[string, string]>,
    title: "إشعار دائن",
    number: note.number,
    issuedAt: billingDateTimeAr(note.issued_at),
    testNotice: note.live === false ? "إشعار تجريبي — لم تُخصم أموال حقيقية ولم تُرد" : null,
    invoiceNumber: note.invoice_number,
    invoiceDate: billingDateTimeAr(note.invoice_issued_at),
    item: billingItemAr(note.item_id),
    billing: orderBillingAr(note.billing),
    reason: CREDIT_METHOD_AR[note.method] ?? "استرداد",
    net: formatHalalas(note.net_halalas),
    vatLabel: "ضريبة القيمة المضافة ١٥٪ المستردة",
    vat: formatHalalas(note.vat_halalas),
    total: formatHalalas(note.total_halalas),
    company: isBillingCompanyComplete(company) ? company as BillingCompany : null,
    companyNotice: "بيانات المنشأة غير مكتملة",
    feeNote: noVat
      ? "يُردّ المبلغ كاملاً دون خصم أي رسوم، وتحدد جهة إصدار البطاقة مدة ظهوره في حسابك."
      : "يُردّ المبلغ كاملاً شاملاً ضريبة القيمة المضافة دون خصم أي رسوم، وتحدد جهة إصدار البطاقة مدة ظهوره في حسابك.",
  };
}

// ── The GET /api/v1/billing answer, read in the browser (settings tabs) ──
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string";
const isTextOrNull = (v: unknown) => v === null || v === undefined || typeof v === "string";
const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
function isOrderRow(v: unknown): boolean {
  return isObject(v) && isText(v.id) && isText(v.item_id) && isText(v.status) && isCount(v.total_halalas)
    && isTextOrNull(v.receipt_number) && isTextOrNull(v.paid_at) && isTextOrNull(v.created_at);
}
function isCardRow(v: unknown): boolean {
  return isObject(v) && isText(v.id) && isText(v.status) && isTextOrNull(v.brand) && isTextOrNull(v.last_four);
}
function isLotRow(v: unknown): boolean {
  return isObject(v) && isText(v.id) && isCount(v.points_left) && isCount(v.points_total) && isText(v.expires_at);
}
/**
 * The billing answer as the settings tabs read it, or null when it is anything
 * else (an error body, a missing or non-integer balance, a malformed row). The
 * caller shows nothing (or its error state) for null — never a 0 balance or an
 * empty list it did not read.
 */
export function parseBillingResponse(body: unknown): BillingData | null {
  if (!isObject(body)) return null;
  const { orders, cards, lots, pointsBalance } = body;
  if (!isCount(pointsBalance)) return null;
  if (!Array.isArray(orders) || !orders.every(isOrderRow)) return null;
  if (!Array.isArray(cards) || !cards.every(isCardRow)) return null;
  if (!Array.isArray(lots) || !lots.every(isLotRow)) return null;
  return body as unknown as BillingData;
}
/**
 * The balance, the nearest expiry among the lots that still hold points (null
 * when none), and (l7) how much of the balance only the library assistant can
 * spend (lots with wallet_scope 'library_agent').
 */
export function pointsSummary(data: Pick<BillingData, "pointsBalance" | "lots">): { balance: number; nearestExpiry: string | null; libraryOnly: number } {
  let nearest: string | null = null;
  let nearestAt = Number.POSITIVE_INFINITY;
  let libraryOnly = 0;
  for (const lot of data.lots) {
    const at = Date.parse(lot.expires_at);
    if (lot.points_left > 0 && Number.isFinite(at) && at < nearestAt) { nearestAt = at; nearest = lot.expires_at; }
    if (lot.points_left > 0 && lot.wallet_scope === "library_agent") libraryOnly += lot.points_left;
  }
  return { balance: data.pointsBalance, nearestExpiry: nearest, libraryOnly };
}

/** Owner ١٦٥ (ب), 20261203_10: the spend rule, as the points screens state it. */
export const POINTS_SPEND_ORDER_AR = "تُصرف النقاط الأقرب انتهاءً أولاً أيّاً كان نوعها، ونقاط مساعد المكتبة لا يصرفها إلا مساعد المكتبة.";
/**
 * Owner ٢٠٦ (23 Nov 2026, batch l14): beside the spend order, one plain line
 * that soonest-first can cost a top-up its refund. True because a top-up is
 * refundable only while none of ITS points were spent
 * (WITHDRAWAL_MAX_POINTS_USED_PCT = 0, refundEligibility.ts), and the
 * soonest-expiring lot — a newer 3-month pack before an older 12-month one —
 * is spent first (debit_points, 20261203_10). Shown on the points screens and
 * the top-up checkout; the terms wait for the platform's lawyer.
 */
export const POINTS_SPEND_REFUND_NOTE_AR =
  "ولأن الصرف يبدأ بالأقرب انتهاءً فقد تُصرف نقاط شحنة حديثة قبل شحنة أقدم منها، وصرف أي نقطة من شحنة يُسقط أهليتها للاسترداد.";
/** The same rule as one sentence on its own, for the top-up checkout. */
export const TOPUP_SPEND_REFUND_LINE_AR =
  "تُصرف النقاط الأقرب انتهاءً أولاً، فقد تُصرف نقاط هذه الشحنة قبل نقاط أقدم منها، وصرف أي نقطة منها يُسقط أهليتها للاسترداد.";
/** Owner ١٦٥ (batch l13): the kinds of points the balance is shown by. */
export type PointsTypeKey = "library" | "plan" | "topup" | "bonus" | "gift" | "granted" | "restored" | "migrated" | "other";
export const POINTS_TYPE_AR: Readonly<Record<PointsTypeKey, string>> = {
  library: "نقاط مساعد المكتبة",
  plan: "نقاط الباقة",
  topup: "نقاط مشحونة",
  bonus: "نقاط إضافية",
  gift: "نقاط مهداة",
  granted: "نقاط ممنوحة من المنصة",
  restored: "نقاط أُعيدت من عملية لم تكتمل",
  migrated: "رصيد سابق منقول",
  other: "نقاط أخرى",
};
/**
 * A lot's kind, from its wallet then its source (points_lots_source_check,
 * 20261127_40). The library assistant's wallet comes first: those points are
 * spendable by it alone, whatever their source.
 */
export function pointsLotType(lot: Pick<BillingLot, "source" | "wallet_scope">): PointsTypeKey {
  if (lot.wallet_scope === "library_agent") return "library";
  switch (lot.source) {
    case "plan": case "plan_monthly": return "plan";
    case "purchase": case "topup": return "topup";
    case "bonus": return "bonus";
    case "gift": return "gift";
    case "grant": case "admin": return "granted";
    case "refund_restore": return "restored";
    case "migrated": return "migrated";
    default: return "other";
  }
}
export interface PointsTypeGroup {
  type: PointsTypeKey;
  label: string;
  points: number;
  /** The soonest end among this kind's lots. */
  nearestExpiry: string;
  /** Each lot of this kind, soonest end first. */
  lots: Array<{ id: string; points: number; expires_at: string }>;
}
/**
 * The balance by kind (owner ١٦٥): only lots that still hold points and have
 * a readable end date; the kinds and the lots inside each ordered by the
 * soonest end — the order the points are spent in (20261203_10: soonest
 * expiry first whatever the kind; the library assistant's points by it alone).
 */
export function pointsByType(lots: readonly BillingLot[]): PointsTypeGroup[] {
  const groups = new Map<PointsTypeKey, PointsTypeGroup & { at: number }>();
  const live = lots
    .map(lot => ({ lot, at: Date.parse(lot.expires_at) }))
    .filter(({ lot, at }) => Number.isSafeInteger(lot.points_left) && lot.points_left > 0 && Number.isFinite(at))
    .sort((a, b) => a.at - b.at || a.lot.id.localeCompare(b.lot.id));
  for (const { lot, at } of live) {
    const type = pointsLotType(lot);
    let group = groups.get(type);
    if (!group) {
      group = { type, label: POINTS_TYPE_AR[type], points: 0, nearestExpiry: lot.expires_at, lots: [], at };
      groups.set(type, group);
    }
    group.points += lot.points_left;
    group.lots.push({ id: lot.id, points: lot.points_left, expires_at: lot.expires_at });
  }
  return [...groups.values()].sort((a, b) => a.at - b.at)
    .map(g => ({ type: g.type, label: g.label, points: g.points, nearestExpiry: g.nearestExpiry, lots: g.lots }));
}
const BRANDS_AR: Record<string, string> = { mada: "مدى", visa: "فيزا", master: "ماستركارد", mastercard: "ماستركارد", amex: "أمريكان إكسبريس" };
/** The card network in Arabic, or null for one we do not know. */
export function cardBrandAr(brand: unknown): string | null {
  if (typeof brand !== "string") return null;
  const key = brand.trim().toLowerCase();
  return Object.hasOwn(BRANDS_AR, key) ? BRANDS_AR[key] : null;
}
/** «مدى · بطاقة تنتهي بـ ٤٢٤٢» — the brand beside cardLabel, when the brand is known. */
export function cardTitleAr(card: Pick<BillingCard, "brand" | "last_four">): string {
  const brand = cardBrandAr(card.brand);
  return brand ? `${brand} · ${cardLabel(card.last_four)}` : cardLabel(card.last_four);
}
