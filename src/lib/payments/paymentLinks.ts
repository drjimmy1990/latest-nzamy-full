/**
 * paymentLinks.ts — the pure half of «روابط السداد المباشرة» (batch l20,
 * L20-08; owner package of 28 Nov §8). A super admin creates a Moyasar
 * invoice for a consultation, a representation, a direct contract or any
 * custom amount; the platform follows it to paid / canceled / expired. A paid
 * link never grants a subscription, points or an order.
 *
 * Here: the closed lists and their Arabic labels, the VAT arithmetic, the
 * create-body validation, what a re-fetched Moyasar invoice means for a link,
 * the WhatsApp message, the public result URL and the screen's totals (test
 * mode never counts as revenue). The database side is
 * supabase/migrations/20261215_20_admin_payment_links.sql; the server side
 * paymentLinksCore.ts.
 *
 * Pure: relative type imports only, so `node --test` loads it and the admin
 * screen (a client component) may import it.
 */
import type { MoyasarInvoice, MoyasarInvoiceStatus } from "./moyasarClient.ts";

export const PAYMENT_LINK_PURPOSES = [
  { id: "consultation", label: "استشارة قانونية" },
  { id: "legal_representation", label: "تمثيل قانوني" },
  { id: "direct_contract", label: "تعاقد مباشر مع عميل" },
  { id: "custom", label: "دفعة مخصّصة" },
] as const;
export type PaymentLinkPurpose = (typeof PAYMENT_LINK_PURPOSES)[number]["id"];

export const PAYMENT_LINK_VAT_MODES = [
  { id: "inclusive", label: "المبلغ شامل ضريبة القيمة المضافة 15%" },
  { id: "exclusive", label: "تُضاف ضريبة القيمة المضافة 15% إلى المبلغ" },
  { id: "agency_pass_through_234", label: "تحصيل أتعاب بالإنابة (٢٣٤) — بلا ضريبة مضافة" },
] as const;
export type PaymentLinkVatMode = (typeof PAYMENT_LINK_VAT_MODES)[number]["id"];

/** Moyasar's invoice statuses, kept as Moyasar spells them («canceled», one L). */
export type PaymentLinkStatus = MoyasarInvoiceStatus;

export const PAYMENT_LINK_STATUS_AR: Readonly<Record<PaymentLinkStatus, string>> = Object.freeze({
  initiated: "بانتظار السداد",
  paid: "مدفوع",
  failed: "تعذّر",
  refunded: "مسترد",
  canceled: "ملغى",
  on_hold: "معلّق لدى ميسّر",
  expired: "منتهي الصلاحية",
  voided: "ملغى بعد الدفع",
});

/** Statuses after which money was received (a receipt number exists). */
export const MONEY_RECEIVED_STATUSES: ReadonlySet<PaymentLinkStatus> = new Set(["paid", "refunded", "voided"]);
/** Statuses Moyasar may still move: the payer can still pay. */
export const OPEN_STATUSES: ReadonlySet<PaymentLinkStatus> = new Set(["initiated", "on_hold"]);

export const VAT_RATE = 0.15;
/** Moyasar's invoice minimum (1 SAR). */
export const MIN_TOTAL_HALALAS = 100;
/** A link above this is refused (a typing slip guard): 1,000,000 SAR. */
export const MAX_TOTAL_HALALAS = 100_000_000;
export const DEFAULT_EXPIRY_HOURS = 72;
export const MAX_EXPIRY_HOURS = 24 * 30;

export function purposeLabel(id: unknown): string {
  return PAYMENT_LINK_PURPOSES.find((p) => p.id === id)?.label ?? "دفعة";
}

export function vatModeLabel(id: unknown): string {
  return PAYMENT_LINK_VAT_MODES.find((m) => m.id === id)?.label ?? "";
}

export function statusLabel(status: unknown): string {
  return typeof status === "string" && status in PAYMENT_LINK_STATUS_AR
    ? PAYMENT_LINK_STATUS_AR[status as PaymentLinkStatus]
    : "غير معروف";
}

const isPurpose = (v: unknown): v is PaymentLinkPurpose => PAYMENT_LINK_PURPOSES.some((p) => p.id === v);
const isVatMode = (v: unknown): v is PaymentLinkVatMode => PAYMENT_LINK_VAT_MODES.some((m) => m.id === v);

// ─── amounts ────────────────────────────────────────────────────────────────

export interface LinkAmounts {
  subtotalHalalas: number;
  vatHalalas: number;
  totalHalalas: number;
  /** 0 or 0.15 — what the row stores. */
  vatRate: 0 | 0.15;
}

/**
 * The three amounts of a link from the amount the admin typed:
 *   inclusive  — the typed amount is the TOTAL; VAT = round(total × 15 / 115);
 *   exclusive  — the typed amount is the SUBTOTAL; VAT = round(subtotal × 15 %);
 *   agency_pass_through_234 — fees collected on someone's behalf: no VAT.
 * Before the platform holds a valid VAT number (owner l16, A-01:
 * billing_company), no VAT is added or printed in any mode — the typed amount
 * is then the total. Null when the amount is not a positive integer.
 */
export function linkAmounts(amountHalalas: number, vatMode: PaymentLinkVatMode, vatRegistered: boolean): LinkAmounts | null {
  if (!Number.isSafeInteger(amountHalalas) || amountHalalas <= 0) return null;
  if (!vatRegistered || vatMode === "agency_pass_through_234") {
    return { subtotalHalalas: amountHalalas, vatHalalas: 0, totalHalalas: amountHalalas, vatRate: 0 };
  }
  if (vatMode === "inclusive") {
    const vat = Math.round((amountHalalas * 15) / 115);
    return { subtotalHalalas: amountHalalas - vat, vatHalalas: vat, totalHalalas: amountHalalas, vatRate: VAT_RATE };
  }
  const vat = Math.round((amountHalalas * 15) / 100);
  return { subtotalHalalas: amountHalalas, vatHalalas: vat, totalHalalas: amountHalalas + vat, vatRate: VAT_RATE };
}

const ARABIC_DIGITS: Record<string, string> = {
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
};

/** Western digits for Arabic-Indic / Persian ones; «٫» → «.», «٬» and «,» dropped. */
export function westernDigits(raw: string): string {
  return raw.replace(/[٠-٩۰-۹]/g, (d) => ARABIC_DIGITS[d] ?? d).replace(/٫/g, ".").replace(/[٬,\s]/g, "");
}

/** «1150.5», «١١٥٠٫٥٠», 1150.5 → halalas; null when not a positive amount with at most 2 decimals. */
export function sarToHalalas(raw: unknown): number | null {
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? westernDigits(raw.trim()) : "";
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text);
  if (!m) return null;
  const halalas = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(halalas) && halalas > 0 ? halalas : null;
}

// ─── contacts ───────────────────────────────────────────────────────────────

/** A Saudi mobile as 9665XXXXXXXX (wa.me form); null when it is not one. */
export function normalizeSaudiMobile(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let d = westernDigits(raw).replace(/[()\-.]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("966")) d = d.slice(3);
  if (d.startsWith("0")) d = d.slice(1);
  return /^5\d{8}$/.test(d) ? `966${d}` : null;
}

const EMAIL = /^[^\s@<>()",;]{1,64}@[^\s@<>()",;]{1,190}\.[A-Za-z]{2,24}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_ID = /^[A-Za-z0-9_-]{1,100}$/;

// ─── the create body ────────────────────────────────────────────────────────

export interface CreateLinkValue {
  purpose: PaymentLinkPurpose;
  title: string;
  description: string;
  internalNotes: string | null;
  customerName: string;
  /** 9665XXXXXXXX, or null when none was given. */
  customerPhone: string | null;
  customerEmail: string | null;
  userId: string | null;
  serviceRequestId: string | null;
  /** The amount the admin typed, in halalas (see linkAmounts for what it means). */
  amountHalalas: number;
  vatMode: PaymentLinkVatMode;
  expiresInHours: number;
}

export type CreateLinkCheck = { ok: true; value: CreateLinkValue } | { ok: false; error: string };

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  return t.length > 0 && t.length <= max ? t : null;
};
const optionalText = (v: unknown, max: number): string | null | false => {
  if (v === undefined || v === null || (typeof v === "string" && v.trim() === "")) return null;
  return text(v, max) ?? false;
};

// l24 (owner item ١٢, 1 Dec): the create form told the admin nothing — the
// button went grey and the preview kept saying «اكتب المبلغ…» for 9999999999.
// The checks below are now per field, so the screen can name the field and
// the reason; validateCreateLink (the server's gate) is built on the SAME
// checks and returns the first refusal in the same order as before.

/** The create form's fields, in the order validateCreateLink checks them. */
export const CREATE_LINK_FIELDS = [
  "purpose",
  "customerName",
  "description",
  "internalNotes",
  "customerPhone",
  "customerEmail",
  "userId",
  "serviceRequestId",
  "amount",
  "vatMode",
  "expiresInHours",
] as const;
export type CreateLinkField = (typeof CREATE_LINK_FIELDS)[number];
export type CreateLinkFieldErrors = Partial<Record<CreateLinkField, string>>;

/** The field names the form's error bar lists. */
export const CREATE_LINK_FIELD_LABEL_AR: Readonly<Record<CreateLinkField, string>> = Object.freeze({
  purpose: "الغرض",
  customerName: "اسم العميل",
  description: "الوصف الذي يظهر للعميل",
  internalNotes: "الملاحظة الداخلية",
  customerPhone: "جوال العميل",
  customerEmail: "بريد العميل",
  userId: "معرّف الحساب",
  serviceRequestId: "رقم طلب الخدمة",
  amount: "المبلغ",
  vatMode: "الضريبة",
  expiresInHours: "مدة الصلاحية",
});

export const AMOUNT_FORMAT_AR = "اكتب المبلغ بالريال (رقم موجب بخانتين عشريتين على الأكثر)";
export const AMOUNT_MIN_AR = "أقل مبلغ لرابط السداد ١ ر.س";
/** A typed amount above MAX_TOTAL_HALALAS (the server refuses it too). */
export const AMOUNT_OVER_MAX_AR = "المبلغ يتجاوز الحد الأقصى لرابط السداد الواحد (١٬٠٠٠٬٠٠٠ ر.س)";
/**
 * A WARNING, not a refusal: the amount plus 15 % VAT (exclusive mode) is
 * above MAX_TOTAL_HALALAS. Whether VAT is added is the server's call (no VAT
 * before the platform's VAT number is saved), so the form never blocks on it.
 */
export const AMOUNT_OVER_MAX_AFTER_VAT_AR =
  "تنبيه: إن أُضيفت ضريبة القيمة المضافة ١٥٪ تجاوز الإجمالي الحد الأقصى لرابط السداد الواحد (١٬٠٠٠٬٠٠٠ ر.س) ويرفضه الخادم — خفّض المبلغ أو اختر «المبلغ شامل الضريبة»";
/** The preview box when the typed amount cannot be previewed (owner item ١٢ §2, his wording). */
export const AMOUNT_PREVIEW_INVALID_AR = "المبلغ غير صالح أو يتجاوز الحد الأقصى المسموح لرابط السداد (١٬٠٠٠٬٠٠٠ ر.س).";
/** Always under the amount field. */
export const AMOUNT_RANGE_HINT_AR = "الحد الأدنى ١ ر.س والأقصى ١٬٠٠٠٬٠٠٠ ر.س للرابط الواحد.";
export const EXPIRY_RANGE_AR = `مدة الصلاحية بالساعات من ١ إلى ${MAX_EXPIRY_HOURS}`;

/** The typed amount in halalas, or the one reason it is refused. */
export function readLinkAmount(raw: unknown): { ok: true; halalas: number } | { ok: false; error: string } {
  const halalas = sarToHalalas(raw);
  if (halalas === null) {
    // A well-formed amount sarToHalalas refuses only for its size (> 9 digits): say so.
    const t = typeof raw === "number" ? String(raw) : typeof raw === "string" ? westernDigits(raw.trim()) : "";
    if (/^\d+(?:\.\d{1,2})?$/.test(t) && Number(t) * 100 > MAX_TOTAL_HALALAS) return { ok: false, error: AMOUNT_OVER_MAX_AR };
    return { ok: false, error: AMOUNT_FORMAT_AR };
  }
  if (halalas < MIN_TOTAL_HALALAS) return { ok: false, error: AMOUNT_MIN_AR };
  if (halalas > MAX_TOTAL_HALALAS) return { ok: false, error: AMOUNT_OVER_MAX_AR };
  return { ok: true, halalas };
}

const given = (v: unknown) => v !== undefined && v !== null && String(v).trim() !== "";

/** Every check of the create body; `value` only when there is no error. */
function checkCreateLink(b: Record<string, unknown>): { errors: CreateLinkFieldErrors; value: CreateLinkValue | null } {
  const errors: CreateLinkFieldErrors = {};
  if (!isPurpose(b.purpose)) errors.purpose = "اختر الغرض من الرابط";
  const customerName = text(b.customerName, 120);
  if (!customerName) errors.customerName = "اكتب اسم العميل (حتى 120 حرفاً)";
  const description = text(b.description, 500);
  if (!description) errors.description = "اكتب الوصف الذي يظهر للعميل (حتى 500 حرف)";
  const title = text(b.title, 200) ?? purposeLabel(b.purpose);
  const internalNotes = optionalText(b.internalNotes, 1000);
  if (internalNotes === false) errors.internalNotes = "الملاحظة الداخلية أطول من 1000 حرف";

  let customerPhone: string | null = null;
  if (given(b.customerPhone)) {
    customerPhone = normalizeSaudiMobile(b.customerPhone);
    if (!customerPhone) errors.customerPhone = "رقم الجوال غير صحيح — اكتبه مثل 05XXXXXXXX";
  }
  let customerEmail: string | null = null;
  if (given(b.customerEmail)) {
    const e = String(b.customerEmail).trim();
    if (e.length > 254 || !EMAIL.test(e)) errors.customerEmail = "البريد الإلكتروني غير صحيح";
    else customerEmail = e.toLowerCase();
  }
  let userId: string | null = null;
  if (given(b.userId)) {
    if (typeof b.userId !== "string" || !UUID.test(b.userId.trim())) errors.userId = "معرّف الحساب غير صالح";
    else userId = b.userId.trim().toLowerCase();
  }
  let serviceRequestId: string | null = null;
  if (given(b.serviceRequestId)) {
    if (typeof b.serviceRequestId !== "string" || !REQUEST_ID.test(b.serviceRequestId.trim())) errors.serviceRequestId = "رقم الطلب غير صالح";
    else serviceRequestId = b.serviceRequestId.trim();
  }

  const amount = readLinkAmount(b.amount);
  if (!amount.ok) errors.amount = amount.error;
  if (!isVatMode(b.vatMode)) errors.vatMode = "اختر طريقة احتساب الضريبة";

  let expiresInHours = DEFAULT_EXPIRY_HOURS;
  if (b.expiresInHours !== undefined && b.expiresInHours !== null && b.expiresInHours !== "") {
    const h = typeof b.expiresInHours === "number" ? b.expiresInHours : Number(westernDigits(String(b.expiresInHours)));
    if (!Number.isInteger(h) || h < 1 || h > MAX_EXPIRY_HOURS) errors.expiresInHours = EXPIRY_RANGE_AR;
    else expiresInHours = h;
  }

  if (Object.keys(errors).length > 0 || !amount.ok || !customerName || !description || internalNotes === false) {
    return { errors, value: null };
  }
  return {
    errors,
    value: {
      purpose: b.purpose as PaymentLinkPurpose,
      title,
      description,
      internalNotes,
      customerName,
      customerPhone,
      customerEmail,
      userId,
      serviceRequestId,
      amountHalalas: amount.halalas,
      vatMode: b.vatMode as PaymentLinkVatMode,
      expiresInHours,
    },
  };
}

const asRecord = (body: unknown): Record<string, unknown> | null =>
  typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;

/** Validates POST /api/v1/admin/payment-links. Every refusal is one Arabic sentence (the first, in CREATE_LINK_FIELDS order). */
export function validateCreateLink(body: unknown): CreateLinkCheck {
  const b = asRecord(body);
  if (!b) return { ok: false, error: "بيانات الرابط غير صالحة" };
  const { errors, value } = checkCreateLink(b);
  const first = CREATE_LINK_FIELDS.find((f) => errors[f]);
  if (first) return { ok: false, error: errors[first] as string };
  return value ? { ok: true, value } : { ok: false, error: "بيانات الرابط غير صالحة" };
}

/**
 * The create FORM's errors, field by field (the admin screen, in the
 * browser): exactly validateCreateLink's checks — what the form blocks on is
 * what the server refuses, nothing more.
 */
export function createLinkFormErrors(body: unknown): CreateLinkFieldErrors {
  return checkCreateLink(asRecord(body) ?? {}).errors;
}

/**
 * The amount field's WARNING (never a block): with VAT added — as the preview
 * assumes — the total would pass 1,000,000 SAR. The server adds VAT only once
 * the platform's VAT number is saved, and its own total cap
 * (paymentLinksCore) is the one that refuses; its refusal then shows above
 * the button. Null when there is nothing to warn about.
 */
export function createLinkAmountWarning(body: unknown): string | null {
  const b = asRecord(body) ?? {};
  const { errors } = checkCreateLink(b);
  if (errors.amount || errors.vatMode) return null;
  const h = sarToHalalas(b.amount);
  const a = h ? linkAmounts(h, b.vatMode as PaymentLinkVatMode, true) : null;
  return a && a.totalHalalas > MAX_TOTAL_HALALAS ? AMOUNT_OVER_MAX_AFTER_VAT_AR : null;
}

// ─── references and the public result page ───────────────────────────────────

export const REFERENCE_CODE = /^NZY-PAY-\d{4}-\d{4,}$/;
export const PUBLIC_TOKEN = /^[0-9a-f]{32}$/;

export function isReferenceCode(raw: unknown): raw is string {
  return typeof raw === "string" && raw.length <= 40 && REFERENCE_CODE.test(raw);
}

export function isPublicToken(raw: unknown): raw is string {
  return typeof raw === "string" && PUBLIC_TOKEN.test(raw);
}

/**
 * `<origin>/payments/link-result?ref=<reference>&t=<token>` — Moyasar's
 * success_url and back_url. The token makes the page unreadable by anyone who
 * only guesses a (sequential) reference.
 */
export function linkResultUrl(origin: string, referenceCode: string, publicToken: string): string {
  return `${origin}/payments/link-result?ref=${encodeURIComponent(referenceCode)}&t=${encodeURIComponent(publicToken)}`;
}

/** What Moyasar shows the payer beside the amount. */
export function invoiceDescription(description: string, referenceCode: string): string {
  return `${description} — ${referenceCode}`.slice(0, 600);
}

// ─── what a re-fetched invoice means ─────────────────────────────────────────

export interface LinkForDecision {
  status: PaymentLinkStatus | string;
  total_halalas: number;
  currency: string;
  mode: "test" | "live" | string;
}

export type InvoiceDecision =
  | {
      /** apply 'paid' — admin_payment_link_apply checks amount/currency/mode again under the row lock. */
      kind: "paid";
      paymentId: string | null;
      paidAt: string | null;
      amount: number;
      currency: string;
      mode: "test" | "live";
    }
  | { kind: "status"; status: PaymentLinkStatus };

/**
 * The invoice the server fetched with the secret key decides; the webhook or
 * the redirect only triggered the fetch. A paid invoice carries the attempt
 * that paid it (status paid or captured, the invoice's amount); a failed card
 * attempt leaves the invoice open, so its status — not the event — is what
 * the link takes. `mode` is the mode of the key that fetched it.
 */
export function decideFromInvoice(invoice: MoyasarInvoice, gatewayMode: "test" | "live"): InvoiceDecision {
  if (invoice.status === "paid") {
    const paying = invoice.payments.find(
      (p) => (p.status === "paid" || p.status === "captured") && p.amount === invoice.amount,
    );
    return {
      kind: "paid",
      paymentId: paying?.id ?? null,
      paidAt: paying?.createdAt ?? null,
      amount: invoice.amount,
      currency: invoice.currency,
      mode: gatewayMode,
    };
  }
  return { kind: "status", status: invoice.status };
}

/** The invoice Moyasar created is the one we asked for. */
export function invoiceMatchesLink(invoice: Pick<MoyasarInvoice, "amount" | "currency">, totalHalalas: number): boolean {
  return invoice.amount === totalHalalas && invoice.currency === "SAR";
}

// ─── sharing ────────────────────────────────────────────────────────────────

function arabicDigits(s: string): string {
  return s.replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
}

/** «١٬١٥٠٫٥٠ ر.س» — the same reading as catalog.formatHalalas, without its throw. */
export function halalasAr(h: number): string {
  if (!Number.isSafeInteger(h) || h < 0) return "";
  const sar = Math.floor(h / 100);
  const rest = h % 100;
  const grouped = String(sar).replace(/\B(?=(\d{3})+(?!\d))/g, "٬");
  return `${arabicDigits(grouped + (rest ? `٫${String(rest).padStart(2, "0")}` : ""))} ر.س`;
}

export interface ShareInput {
  customerName: string;
  description: string;
  totalHalalas: number;
  url: string;
  referenceCode: string;
  expiresAt?: string | null;
}

/** The WhatsApp message the admin sends himself from the wa.me link (no server send). */
export function whatsappMessage(input: ShareInput): string {
  const lines = [
    `السلام عليكم ${input.customerName}،`,
    "",
    `يسعدنا في منصة نظامي إرسال رابط السداد الإلكتروني الخاص بـ: ${input.description}`,
    `المبلغ: ${halalasAr(input.totalHalalas)}`,
    `الرقم المرجعي: ${input.referenceCode}`,
    "",
    "رابط السداد الآمن عبر ميسّر (مدى، فيزا، ماستركارد، Apple Pay):",
    input.url,
  ];
  if (input.expiresAt) {
    const at = new Date(input.expiresAt);
    if (!Number.isNaN(at.getTime())) {
      lines.push("", `ينتهي الرابط في: ${at.toLocaleString("ar-SA", { timeZone: "Asia/Riyadh", dateStyle: "medium", timeStyle: "short" })}`);
    }
  }
  lines.push("", "مع خالص التحية،", "فريق نظامي");
  return lines.join("\n");
}

/** https://wa.me/<9665…>?text=… — or the number-less share link when there is no valid mobile. */
export function waMeHref(phone: string | null | undefined, message: string): string {
  const to = normalizeSaudiMobile(phone ?? "");
  return `https://wa.me/${to ?? ""}?text=${encodeURIComponent(message)}`;
}

// ─── the screen's totals ────────────────────────────────────────────────────

export interface LinkStatRow {
  status: string;
  mode: string;
  total_halalas: number;
}

export interface LinkStats {
  /** LIVE links paid (not refunded or voided). */
  liveCollectedHalalas: number;
  liveCollectedCount: number;
  /** LIVE links still payable. */
  livePendingHalalas: number;
  livePendingCount: number;
  /** Test-mode links — shown apart, never in the revenue figures. */
  testCount: number;
}

export function linkStats(rows: ReadonlyArray<LinkStatRow>): LinkStats {
  const s: LinkStats = { liveCollectedHalalas: 0, liveCollectedCount: 0, livePendingHalalas: 0, livePendingCount: 0, testCount: 0 };
  for (const r of rows) {
    if (r.mode !== "live") {
      s.testCount++;
      continue;
    }
    const total = Number.isSafeInteger(r.total_halalas) ? r.total_halalas : 0;
    if (r.status === "paid") {
      s.liveCollectedHalalas += total;
      s.liveCollectedCount++;
    } else if (OPEN_STATUSES.has(r.status as PaymentLinkStatus)) {
      s.livePendingHalalas += total;
      s.livePendingCount++;
    }
  }
  return s;
}

/**
 * The list's search box → a PostgREST `or` filter over name, phone and
 * reference, or null. Only letters, digits, spaces, «+» and «-» survive, so a
 * comma or a parenthesis can never open another filter.
 */
export function linkSearchFilter(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const q = raw
    .replace(/[٠-٩۰-۹]/g, (d) => ARABIC_DIGITS[d] ?? d)
    .replace(/[^\p{L}\p{N}+\- ]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  if (!q) return null;
  const like = `%${q}%`;
  return `customer_name.ilike.${like},customer_phone.ilike.${like},reference_code.ilike.${like}`;
}

/** The admin screen's «غير مدفوع وانتهت مدته» hint: an open link past its expiry (Moyasar refuses it). */
export function isPastExpiry(row: { status: string; expires_at: string | null }, now: Date): boolean {
  if (!OPEN_STATUSES.has(row.status as PaymentLinkStatus) || !row.expires_at) return false;
  const at = new Date(row.expires_at).getTime();
  return Number.isFinite(at) && at < now.getTime();
}

// ─── the paid notices ───────────────────────────────────────────────────────

export interface PaidNoticeInput {
  reference_code: string;
  customer_name: string;
  description: string;
  total_halalas: number;
  receipt_number: string | null;
  mode: string;
}

/** The in-app notice to the admins when a link is paid (sent once, by the call that flipped it). */
export function paidAdminNotice(link: PaidNoticeInput): { title: string; body: string; href: string } {
  const test = link.mode === "test" ? " (عملية تجريبية)" : "";
  return {
    title: `سُدّد رابط الدفع ${link.reference_code}${test}`,
    body: `${link.customer_name} — ${halalasAr(link.total_halalas)} — إيصال ${link.receipt_number ?? "—"}`,
    href: "/dashboard/admin/payment-links",
  };
}

/** The customer's confirmation (e-mail and, with a linked account, an in-app notice). */
export function paidCustomerNotice(link: PaidNoticeInput): { subject: string; heading: string; paragraphs: string[]; details: Array<[string, string]> } {
  return {
    subject: `تأكيد السداد — ${link.reference_code}`,
    heading: "تم استلام سدادك بنجاح",
    paragraphs: [
      `مرحباً ${link.customer_name}،`,
      `نؤكد استلام سدادك عبر بوابة ميسّر مقابل: ${link.description}.`,
      "احتفظ بهذه الرسالة؛ فيها الرقم المرجعي ورقم الإيصال عند التواصل مع فريق نظامي.",
    ],
    details: [
      ["الرقم المرجعي", link.reference_code],
      ["رقم الإيصال", link.receipt_number ?? ""],
      ["المبلغ", halalasAr(link.total_halalas)],
    ],
  };
}

// ─── the public result page ──────────────────────────────────────────────────

export type LinkResultTone = "success" | "pending" | "closed" | "failed";

export interface LinkResultView {
  tone: LinkResultTone;
  title: string;
  body: string;
  /** Rows shown under the message; never the customer's name, phone or e-mail. */
  details: Array<[string, string]>;
  /** «العودة إلى صفحة السداد» — Moyasar's hosted page, while the link is payable. */
  payHref: string | null;
  /** Re-render while Moyasar may still confirm. */
  refresh: boolean;
}

/** /payments/link-result for a link whose reference AND token matched. */
export function linkResultView(
  link: { status: string; reference_code: string; description: string; total_halalas: number; receipt_number: string | null; paid_at: string | null; payment_url: string | null; expires_at: string | null; mode: string },
  now: Date,
): LinkResultView {
  const details: Array<[string, string]> = [
    ["الرقم المرجعي", link.reference_code],
    ["البيان", link.description],
    ["المبلغ", halalasAr(link.total_halalas)],
  ];
  const test = link.mode === "test";
  if (link.status === "paid") {
    if (link.receipt_number) details.push(["رقم الإيصال", link.receipt_number]);
    if (link.paid_at) {
      const at = new Date(link.paid_at);
      if (!Number.isNaN(at.getTime())) {
        details.push(["تاريخ السداد", at.toLocaleString("ar-SA", { timeZone: "Asia/Riyadh", dateStyle: "long", timeStyle: "short" })]);
      }
    }
    return {
      tone: "success",
      title: test ? "تم السداد (عملية تجريبية)" : "تم السداد بنجاح",
      body: "شكراً لك. استلمت منصة نظامي سدادك عبر بوابة ميسّر، وسيتواصل معك فريقنا لإكمال الخدمة. احتفظ بالرقم المرجعي ورقم الإيصال.",
      details,
      payHref: null,
      refresh: false,
    };
  }
  if (link.status === "refunded" || link.status === "voided") {
    return { tone: "closed", title: "استُرد مبلغ هذا الرابط", body: "أُعيد المبلغ إلى وسيلة الدفع نفسها. للاستفسار تواصل مع فريق نظامي.", details, payHref: null, refresh: false };
  }
  if (link.status === "canceled") {
    return { tone: "closed", title: "أُلغي رابط السداد", body: "لم يعد هذا الرابط صالحاً للسداد. إن احتجت رابطاً جديداً فتواصل مع فريق نظامي.", details, payHref: null, refresh: false };
  }
  if (link.status === "expired" || isPastExpiry(link, now)) {
    return { tone: "closed", title: "انتهت صلاحية رابط السداد", body: "انتهت المدة المحددة لهذا الرابط. تواصل مع فريق نظامي لإصدار رابط جديد.", details, payHref: null, refresh: false };
  }
  if (link.status === "failed") {
    return { tone: "failed", title: "تعذّر إصدار رابط السداد", body: "لم يكتمل إصدار هذا الرابط لدى بوابة الدفع. تواصل مع فريق نظامي لإصدار رابط جديد.", details, payHref: null, refresh: false };
  }
  return {
    tone: "pending",
    title: "لم يتأكد السداد بعد",
    body: "إن أتممت الدفع للتو فقد يستغرق تأكيده لحظات وستتحدث هذه الصفحة تلقائياً. وإن لم تدفع بعد فيمكنك العودة إلى صفحة السداد الآمنة.",
    details,
    payHref: link.payment_url && link.payment_url.startsWith("https://") ? link.payment_url : null,
    refresh: true,
  };
}
