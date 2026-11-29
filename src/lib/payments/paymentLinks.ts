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

/** Validates POST /api/v1/admin/payment-links. Every refusal is one Arabic sentence. */
export function validateCreateLink(body: unknown): CreateLinkCheck {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return { ok: false, error: "بيانات الرابط غير صالحة" };
  const b = body as Record<string, unknown>;
  if (!isPurpose(b.purpose)) return { ok: false, error: "اختر الغرض من الرابط" };
  const customerName = text(b.customerName, 120);
  if (!customerName) return { ok: false, error: "اكتب اسم العميل (حتى 120 حرفاً)" };
  const description = text(b.description, 500);
  if (!description) return { ok: false, error: "اكتب الوصف الذي يظهر للعميل (حتى 500 حرف)" };
  const title = text(b.title, 200) ?? purposeLabel(b.purpose);
  const internalNotes = optionalText(b.internalNotes, 1000);
  if (internalNotes === false) return { ok: false, error: "الملاحظة الداخلية أطول من 1000 حرف" };

  let customerPhone: string | null = null;
  if (b.customerPhone !== undefined && b.customerPhone !== null && String(b.customerPhone).trim() !== "") {
    customerPhone = normalizeSaudiMobile(b.customerPhone);
    if (!customerPhone) return { ok: false, error: "رقم الجوال غير صحيح — اكتبه مثل 05XXXXXXXX" };
  }
  let customerEmail: string | null = null;
  if (b.customerEmail !== undefined && b.customerEmail !== null && String(b.customerEmail).trim() !== "") {
    const e = String(b.customerEmail).trim();
    if (e.length > 254 || !EMAIL.test(e)) return { ok: false, error: "البريد الإلكتروني غير صحيح" };
    customerEmail = e.toLowerCase();
  }
  let userId: string | null = null;
  if (b.userId !== undefined && b.userId !== null && String(b.userId).trim() !== "") {
    if (typeof b.userId !== "string" || !UUID.test(b.userId.trim())) return { ok: false, error: "معرّف الحساب غير صالح" };
    userId = b.userId.trim().toLowerCase();
  }
  let serviceRequestId: string | null = null;
  if (b.serviceRequestId !== undefined && b.serviceRequestId !== null && String(b.serviceRequestId).trim() !== "") {
    if (typeof b.serviceRequestId !== "string" || !REQUEST_ID.test(b.serviceRequestId.trim())) {
      return { ok: false, error: "رقم الطلب غير صالح" };
    }
    serviceRequestId = b.serviceRequestId.trim();
  }

  const amountHalalas = sarToHalalas(b.amount);
  if (amountHalalas === null) return { ok: false, error: "اكتب المبلغ بالريال (رقم موجب بخانتين عشريتين على الأكثر)" };
  if (amountHalalas < MIN_TOTAL_HALALAS) return { ok: false, error: "أقل مبلغ لرابط السداد ١ ر.س" };
  if (!isVatMode(b.vatMode)) return { ok: false, error: "اختر طريقة احتساب الضريبة" };

  let expiresInHours = DEFAULT_EXPIRY_HOURS;
  if (b.expiresInHours !== undefined && b.expiresInHours !== null && b.expiresInHours !== "") {
    const h = typeof b.expiresInHours === "number" ? b.expiresInHours : Number(westernDigits(String(b.expiresInHours)));
    if (!Number.isInteger(h) || h < 1 || h > MAX_EXPIRY_HOURS) {
      return { ok: false, error: `مدة الصلاحية بالساعات من ١ إلى ${MAX_EXPIRY_HOURS}` };
    }
    expiresInHours = h;
  }

  return {
    ok: true,
    value: {
      purpose: b.purpose,
      title,
      description,
      internalNotes,
      customerName,
      customerPhone,
      customerEmail,
      userId,
      serviceRequestId,
      amountHalalas,
      vatMode: b.vatMode,
      expiresInHours,
    },
  };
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
