"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { ArrowClockwise, Copy, LinkSimple, Plus, Prohibit, QrCode, Receipt, WhatsappLogo, X } from "@phosphor-icons/react";
import {
  AMOUNT_PREVIEW_INVALID_AR,
  AMOUNT_RANGE_HINT_AR,
  CREATE_LINK_FIELDS,
  CREATE_LINK_FIELD_LABEL_AR,
  DEFAULT_EXPIRY_HOURS,
  MAX_EXPIRY_HOURS,
  MAX_TOTAL_HALALAS,
  PAYMENT_LINK_PURPOSES,
  PAYMENT_LINK_STATUS_AR,
  PAYMENT_LINK_VAT_MODES,
  halalasAr,
  isPastExpiry,
  linkAmounts,
  purposeLabel,
  sarToHalalas,
  statusLabel,
  vatModeLabel,
  waMeHref,
  whatsappMessage,
  createLinkAmountWarning,
  createLinkFormErrors,
  type CreateLinkField,
  type LinkStats,
  type PaymentLinkPurpose,
  type PaymentLinkVatMode,
} from "@/lib/payments/paymentLinks";

/**
 * «روابط السداد المباشرة» (batch l20, L20-08; owner package of 28 Nov §8هـ).
 * Super admin only (ADMIN_PAGE_ACTION → payments.refund; every route also
 * checks the role). The admin console is always dark (admin/layout.tsx).
 *   GET  /api/v1/admin/payment-links             list + totals (test mode apart)
 *   POST /api/v1/admin/payment-links             a Moyasar invoice (audited)
 *   POST /api/v1/admin/payment-links/[id]/sync   «تحديث الحالة من ميسّر»
 *   POST /api/v1/admin/payment-links/[id]/cancel «إلغاء الرابط» (409 when paid)
 * «إرسال عبر واتساب» opens wa.me in the admin's own WhatsApp with the message
 * filled in — the platform sends nothing itself.
 * The preview's VAT follows the server (no VAT before the platform's VAT
 * number is saved); the server's figures are the ones that count.
 * l24 (owner item ١٢): the form never goes grey in silence. Each field is
 * checked by createLinkFormErrors (paymentLinks.ts — the SAME checks as the
 * server's validateCreateLink) and its reason shows under it, in red, once it
 * is filled, left or the button is pressed; the button stays clickable and,
 * pressed with an error, names the fields instead of calling the server.
 */

interface LinkRow {
  id: string;
  reference_code: string;
  purpose: string;
  title: string;
  description: string;
  internal_notes: string | null;
  customer_name: string;
  customer_phone: string | null;
  customer_email: string | null;
  user_id: string | null;
  service_request_id: string | null;
  subtotal_halalas: number;
  vat_mode: string;
  vat_halalas: number;
  total_halalas: number;
  payment_url: string | null;
  moyasar_payment_id: string | null;
  mode: "test" | "live";
  status: string;
  failure_message: string | null;
  review_note: string | null;
  expires_at: string | null;
  paid_at: string | null;
  receipt_number: string | null;
  created_at: string;
}

interface Form {
  purpose: PaymentLinkPurpose;
  title: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  userId: string;
  serviceRequestId: string;
  amount: string;
  vatMode: PaymentLinkVatMode;
  description: string;
  internalNotes: string;
  expiresInHours: string;
}

const EMPTY: Form = {
  purpose: "consultation",
  title: "",
  customerName: "",
  customerPhone: "",
  customerEmail: "",
  userId: "",
  serviceRequestId: "",
  amount: "",
  vatMode: "inclusive",
  description: "",
  internalNotes: "",
  expiresInHours: String(DEFAULT_EXPIRY_HOURS),
};

const card = "rounded-2xl border border-white/[0.06] bg-zinc-900/60";
const input = "w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-[13px] text-zinc-100 focus:border-[#C8A762]/60 focus:outline-none disabled:opacity-50";
const label = "mb-1 block text-[11px] font-bold text-zinc-400";
/** The input with a red border when its field is refused. */
const inputCls = (bad: boolean) => (bad ? input.replace("border-white/10", "border-rose-500/70") : input);
const req = <span className="text-rose-300" aria-hidden="true"> *</span>;

function FieldError({ id, msg }: { id: string; msg: string | null }) {
  return msg ? <p id={id} className="mt-1 text-[11px] font-bold text-rose-300">{msg}</p> : null;
}
const smallBtn = "inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-zinc-200 hover:bg-white/5 disabled:opacity-50";

function dateAr(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("ar-SA", { timeZone: "Asia/Riyadh", dateStyle: "medium", timeStyle: "short" });
}

function statusTone(row: LinkRow, now: Date): string {
  if (row.status === "paid") return "bg-emerald-500/10 text-emerald-300";
  if (row.status === "initiated" && isPastExpiry(row, now)) return "bg-zinc-500/10 text-zinc-300";
  if (row.status === "initiated" || row.status === "on_hold") return "bg-sky-500/10 text-sky-300";
  if (row.status === "failed") return "bg-rose-500/10 text-rose-300";
  return "bg-zinc-500/10 text-zinc-300";
}

export default function PaymentLinksPage() {
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [stats, setStats] = useState<LinkStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [created, setCreated] = useState<LinkRow | null>(null);
  const [qr, setQr] = useState<{ ref: string; svg: string } | null>(null);
  const [receipt, setReceipt] = useState<LinkRow | null>(null);
  const [filters, setFilters] = useState({ status: "", purpose: "", mode: "", q: "" });
  const [qDraft, setQDraft] = useState("");
  const [now, setNow] = useState<Date>(() => new Date());
  /** Fields the admin has left (onBlur) — their errors show from then on. */
  const [touched, setTouched] = useState<Partial<Record<CreateLinkField, boolean>>>({});
  /** The create button was pressed — every error shows. */
  const [tried, setTried] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v.trim()) qs.set(k, v.trim());
    try {
      const res = await fetch(`/api/v1/admin/payment-links?${qs.toString()}`, { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoadError(typeof body.error === "string" ? body.error : "تعذّر تحميل روابط السداد");
        return;
      }
      setLinks(Array.isArray(body.links) ? body.links : []);
      setStats(body.stats ?? null);
      setNow(new Date());
    } catch {
      setLoadError("تعذّر تحميل روابط السداد");
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    void load();
  }, [load]);

  // The preview assumes VAT is charged; the server drops it while no VAT number is saved.
  const preview = useMemo(() => {
    const h = sarToHalalas(form.amount);
    return h ? linkAmounts(h, form.vatMode, true) : null;
  }, [form.amount, form.vatMode]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));
  const touch = (key: CreateLinkField) => setTouched((t) => (t[key] ? t : { ...t, [key]: true }));

  // l24 (owner item ١٢): the same checks as the server, field by field.
  const errors = useMemo(() => createLinkFormErrors(form), [form]);
  // A warning only (exclusive VAT whose total would pass the cap): never blocks the click.
  const amountWarning = useMemo(() => createLinkAmountWarning(form), [form]);
  const errorFields = CREATE_LINK_FIELDS.filter((f) => errors[f]);
  /** A field's error once it is filled, left, or the button was pressed. */
  const shown = (f: CreateLinkField): string | null => {
    const msg = errors[f];
    if (!msg) return null;
    const v = (form as unknown as Record<string, string>)[f] ?? "";
    return tried || touched[f] || v.trim() !== "" ? msg : null;
  };
  const fieldProps = (f: CreateLinkField) => ({
    "aria-invalid": shown(f) ? true : undefined,
    "aria-describedby": shown(f) ? `pl-err-${f}` : undefined,
    onBlur: () => touch(f),
  });
  const amountUnreadable = form.amount.trim() !== "" && (!preview || preview.totalHalalas > MAX_TOTAL_HALALAS);

  function openForm() {
    setShowForm(true);
    setCreated(null);
    setTried(false);
    setTouched({});
    setCreateError(null);
  }

  async function create() {
    setTried(true);
    setCreateError(null);
    if (errorFields.length > 0) {
      document.getElementById(`pl-field-${errorFields[0]}`)?.focus();
      return;
    }
    setBusy("create");
    setNotice(null);
    try {
      const res = await fetch("/api/v1/admin/payment-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const extra = body?.gateway?.message ? ` (${body.gateway.message})` : "";
        const msg = `${typeof body.error === "string" ? body.error : "تعذّر إنشاء الرابط"}${extra}`;
        setNotice({ ok: false, msg });
        setCreateError(msg);
        if (res.status === 502) void load();
        return;
      }
      setCreated(body.link as LinkRow);
      setForm(EMPTY);
      setTried(false);
      setTouched({});
      setShowForm(false);
      setNotice({ ok: true, msg: `أُنشئ رابط السداد ${body.reference_code ?? ""}` });
      void load();
    } catch {
      setNotice({ ok: false, msg: "تعذّر إنشاء الرابط" });
      setCreateError("تعذّر إنشاء الرابط — تحقّق من الاتصال وأعد المحاولة");
    } finally {
      setBusy(null);
    }
  }

  async function act(row: LinkRow, action: "sync" | "cancel") {
    if (action === "cancel" && !window.confirm(`إلغاء رابط السداد ${row.reference_code}؟ لن يستطيع العميل الدفع به بعد الإلغاء.`)) return;
    setBusy(`${action}:${row.id}`);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/admin/payment-links/${row.id}/${action}`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const extra = body?.gateway?.message ? ` (${body.gateway.message})` : "";
        setNotice({ ok: false, msg: `${typeof body.error === "string" ? body.error : "تعذّر تنفيذ الطلب"}${extra}` });
      } else {
        const st = (body.link as LinkRow | undefined)?.status;
        setNotice({ ok: true, msg: action === "cancel" ? "أُلغي الرابط" : `الحالة الآن: ${statusLabel(st)}` });
      }
      void load();
    } catch {
      setNotice({ ok: false, msg: "تعذّر تنفيذ الطلب" });
    } finally {
      setBusy(null);
    }
  }

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ ok: true, msg: `نُسخ ${what}` });
    } catch {
      setNotice({ ok: false, msg: "تعذّر النسخ — انسخ الرابط يدوياً" });
    }
  }

  async function showQr(row: LinkRow) {
    if (!row.payment_url) return;
    try {
      const svg = await QRCode.toString(row.payment_url, { type: "svg", errorCorrectionLevel: "M", margin: 2, color: { dark: "#000000", light: "#ffffff" } });
      setQr({ ref: row.reference_code, svg });
    } catch {
      setNotice({ ok: false, msg: "تعذّر إنشاء رمز QR" });
    }
  }

  function whatsapp(row: LinkRow): string | null {
    if (!row.payment_url) return null;
    return waMeHref(row.customer_phone, whatsappMessage({
      customerName: row.customer_name,
      description: row.description,
      totalHalalas: row.total_halalas,
      url: row.payment_url,
      referenceCode: row.reference_code,
      expiresAt: row.expires_at,
    }));
  }

  return (
    <div className="space-y-6 p-4 sm:p-6" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-white">
            <LinkSimple size={22} weight="duotone" className="text-[#C8A762]" /> روابط السداد المباشرة
          </h1>
          <p className="mt-1 text-[12px] text-zinc-400">
            رابط سداد إلكتروني عبر ميسّر (مدى، فيزا، ماستركارد، Apple Pay) لاستشارة أو تمثيل قانوني أو تعاقد مباشر أو أي دفعة. لا يُنشئ الرابط اشتراكاً ولا يمنح نقاطاً.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/dashboard/admin/subscriptions/orders" className="rounded-lg border border-white/10 px-3 py-2 text-[12px] text-zinc-300 hover:bg-white/5">عمليات الدفع</Link>
          <button type="button" onClick={() => void load()} className="flex items-center gap-1 rounded-lg border border-white/10 px-3 py-2 text-[12px] text-zinc-300 hover:bg-white/5">
            <ArrowClockwise size={14} /> تحديث
          </button>
          <button type="button" onClick={openForm} className="flex items-center gap-1 rounded-lg bg-[#C8A762] px-3 py-2 text-[12px] font-bold text-[#0B3D2E]">
            <Plus size={14} /> رابط جديد
          </button>
        </div>
      </div>

      {notice ? (
        <p role="status" className={`rounded-xl p-3 text-[13px] ${notice.ok ? "bg-emerald-500/10 text-emerald-300" : "bg-rose-500/10 text-rose-300"}`}>{notice.msg}</p>
      ) : null}

      {stats ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className={`${card} p-4`}>
            <p className="text-[11px] text-zinc-400">المحصّل (الوضع الحي)</p>
            <p className="mt-1 text-lg font-bold text-emerald-300">{halalasAr(stats.liveCollectedHalalas)}</p>
            <p className="text-[11px] text-zinc-500">{stats.liveCollectedCount.toLocaleString("ar-SA")} رابط مدفوع</p>
          </div>
          <div className={`${card} p-4`}>
            <p className="text-[11px] text-zinc-400">بانتظار السداد (الوضع الحي)</p>
            <p className="mt-1 text-lg font-bold text-sky-300">{halalasAr(stats.livePendingHalalas)}</p>
            <p className="text-[11px] text-zinc-500">{stats.livePendingCount.toLocaleString("ar-SA")} رابط مفتوح</p>
          </div>
          <div className={`${card} p-4`}>
            <p className="text-[11px] text-zinc-400">روابط تجريبية (لا تُحتسب إيراداً)</p>
            <p className="mt-1 text-lg font-bold text-amber-300">{stats.testCount.toLocaleString("ar-SA")}</p>
          </div>
        </div>
      ) : null}

      {showForm ? (
        <section className={`${card} space-y-4 p-5`}>
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-white">رابط سداد جديد</h2>
            <button type="button" onClick={() => setShowForm(false)} aria-label="إغلاق" className="rounded-lg p-1 text-zinc-400 hover:bg-white/5"><X size={16} /></button>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className={label} htmlFor="pl-field-purpose">الغرض{req}</label>
              <select id="pl-field-purpose" className={inputCls(!!shown("purpose"))} value={form.purpose} {...fieldProps("purpose")} onChange={(e) => set("purpose", e.target.value as PaymentLinkPurpose)}>
                {PAYMENT_LINK_PURPOSES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
              <FieldError id="pl-err-purpose" msg={shown("purpose")} />
            </div>
            <div>
              <label className={label} htmlFor="pl-title">عنوان داخلي (اختياري)</label>
              <input id="pl-title" className={input} value={form.title} maxLength={200} onChange={(e) => set("title", e.target.value)} placeholder={purposeLabel(form.purpose)} />
            </div>
            <div>
              <label className={label} htmlFor="pl-field-customerName">اسم العميل{req}</label>
              <input id="pl-field-customerName" className={inputCls(!!shown("customerName"))} value={form.customerName} maxLength={120} {...fieldProps("customerName")} onChange={(e) => set("customerName", e.target.value)} />
              <FieldError id="pl-err-customerName" msg={shown("customerName")} />
            </div>
            <div>
              <label className={label} htmlFor="pl-field-customerPhone">جوال العميل (اختياري — لرسالة واتساب)</label>
              <input id="pl-field-customerPhone" className={inputCls(!!shown("customerPhone"))} dir="ltr" inputMode="tel" value={form.customerPhone} {...fieldProps("customerPhone")} onChange={(e) => set("customerPhone", e.target.value)} placeholder="05XXXXXXXX" />
              <FieldError id="pl-err-customerPhone" msg={shown("customerPhone")} />
            </div>
            <div>
              <label className={label} htmlFor="pl-field-customerEmail">بريد العميل (اختياري — يصله تأكيد السداد)</label>
              <input id="pl-field-customerEmail" className={inputCls(!!shown("customerEmail"))} dir="ltr" type="email" value={form.customerEmail} {...fieldProps("customerEmail")} onChange={(e) => set("customerEmail", e.target.value)} />
              <FieldError id="pl-err-customerEmail" msg={shown("customerEmail")} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={label} htmlFor="pl-field-userId">معرّف حساب (اختياري)</label>
                <input id="pl-field-userId" className={inputCls(!!shown("userId"))} dir="ltr" value={form.userId} {...fieldProps("userId")} onChange={(e) => set("userId", e.target.value)} />
                <FieldError id="pl-err-userId" msg={shown("userId")} />
              </div>
              <div>
                <label className={label} htmlFor="pl-field-serviceRequestId">رقم طلب خدمة (اختياري)</label>
                <input id="pl-field-serviceRequestId" className={inputCls(!!shown("serviceRequestId"))} dir="ltr" value={form.serviceRequestId} {...fieldProps("serviceRequestId")} onChange={(e) => set("serviceRequestId", e.target.value)} />
                <FieldError id="pl-err-serviceRequestId" msg={shown("serviceRequestId")} />
              </div>
            </div>
            <div>
              <label className={label} htmlFor="pl-field-amount">المبلغ (ر.س){req}</label>
              <input id="pl-field-amount" className={inputCls(!!shown("amount"))} dir="ltr" inputMode="decimal" value={form.amount} {...fieldProps("amount")} onChange={(e) => set("amount", e.target.value)} placeholder="1150.00" />
              <FieldError id="pl-err-amount" msg={shown("amount")} />
              {!shown("amount") && amountWarning ? <p className="mt-1 text-[11px] font-bold text-amber-300">{amountWarning}</p> : null}
              <p className="mt-1 text-[11px] text-zinc-500">{AMOUNT_RANGE_HINT_AR}</p>
            </div>
            <div>
              <label className={label} htmlFor="pl-field-vatMode">الضريبة{req}</label>
              <select id="pl-field-vatMode" className={inputCls(!!shown("vatMode"))} value={form.vatMode} {...fieldProps("vatMode")} onChange={(e) => set("vatMode", e.target.value as PaymentLinkVatMode)}>
                {PAYMENT_LINK_VAT_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
              <FieldError id="pl-err-vatMode" msg={shown("vatMode")} />
            </div>
            <div className="md:col-span-2 rounded-xl bg-[#C8A762]/10 p-3 text-[12px] text-[#e6cf9b]">
              {amountUnreadable ? (
                <p className="font-bold text-rose-300" role="alert">{AMOUNT_PREVIEW_INVALID_AR}</p>
              ) : preview ? (
                <p>
                  الصافي {halalasAr(preview.subtotalHalalas)} · الضريبة {halalasAr(preview.vatHalalas)} · الإجمالي الذي يدفعه العميل{" "}
                  <strong>{halalasAr(preview.totalHalalas)}</strong>
                  {preview.totalHalalas < 100 ? " — أقل مبلغ ١ ر.س" : ""}
                </p>
              ) : (
                <p>اكتب المبلغ لعرض الصافي والضريبة والإجمالي.</p>
              )}
              <p className="mt-1 text-[11px] text-zinc-400">لا تُضاف الضريبة ما لم يُحفظ الرقم الضريبي للمنصة في الإعدادات؛ الأرقام النهائية هي ما يحسبه الخادم.</p>
            </div>
            <div className="md:col-span-2">
              <label className={label} htmlFor="pl-field-description">الوصف الذي يظهر للعميل في صفحة السداد{req}</label>
              <input id="pl-field-description" className={inputCls(!!shown("description"))} value={form.description} maxLength={500} {...fieldProps("description")} onChange={(e) => set("description", e.target.value)} />
              <FieldError id="pl-err-description" msg={shown("description")} />
            </div>
            <div>
              <label className={label} htmlFor="pl-field-internalNotes">ملاحظة داخلية (اختياري — لا تظهر للعميل)</label>
              <input id="pl-field-internalNotes" className={inputCls(!!shown("internalNotes"))} value={form.internalNotes} maxLength={1000} {...fieldProps("internalNotes")} onChange={(e) => set("internalNotes", e.target.value)} />
              <FieldError id="pl-err-internalNotes" msg={shown("internalNotes")} />
            </div>
            <div>
              <label className={label} htmlFor="pl-field-expiresInHours">مدة الصلاحية (ساعة — من ١ إلى {MAX_EXPIRY_HOURS.toLocaleString("ar-SA")}، الافتراضي {DEFAULT_EXPIRY_HOURS.toLocaleString("ar-SA")})</label>
              <input id="pl-field-expiresInHours" className={inputCls(!!shown("expiresInHours"))} dir="ltr" inputMode="numeric" value={form.expiresInHours} {...fieldProps("expiresInHours")} onChange={(e) => set("expiresInHours", e.target.value)} />
              <FieldError id="pl-err-expiresInHours" msg={shown("expiresInHours")} />
            </div>
          </div>
          {tried && errorFields.length > 0 ? (
            <p role="alert" className="rounded-xl bg-rose-500/10 p-3 text-[12px] font-bold text-rose-300">
              لم يُنشأ الرابط — راجع: {errorFields.map((f) => CREATE_LINK_FIELD_LABEL_AR[f]).join("، ")}.
            </p>
          ) : createError ? (
            <p role="alert" className="rounded-xl bg-rose-500/10 p-3 text-[12px] font-bold text-rose-300">{createError}</p>
          ) : null}
          <p className="text-[11px] text-zinc-500">الحقول المعلَّمة بـ * إلزامية.</p>
          <button type="button" disabled={busy === "create"} onClick={() => void create()} className="rounded-lg bg-[#C8A762] px-4 py-2 text-[13px] font-bold text-[#0B3D2E] disabled:opacity-50">
            {busy === "create" ? "جارٍ الإنشاء لدى ميسّر…" : "إنشاء رابط السداد"}
          </button>
        </section>
      ) : null}

      {created?.payment_url ? (
        <section className={`${card} space-y-3 p-5`}>
          <h2 className="text-[14px] font-bold text-white">رابط السداد جاهز — {created.reference_code}</h2>
          <p className="break-all rounded-lg bg-zinc-950 p-2 text-[12px] text-zinc-200" dir="ltr">{created.payment_url}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={smallBtn} onClick={() => void copy(created.payment_url ?? "", "رابط السداد")}><Copy size={13} /> نسخ رابط السداد</button>
            {whatsapp(created) ? <a className={smallBtn} href={whatsapp(created) ?? "#"} target="_blank" rel="noopener noreferrer"><WhatsappLogo size={13} /> فتح رسالة واتساب جاهزة</a> : null}
            <button type="button" className={smallBtn} onClick={() => void showQr(created)}><QrCode size={13} /> رمز QR</button>
          </div>
        </section>
      ) : null}

      <section className={`${card} space-y-3 p-4`}>
        <div className="grid gap-2 sm:grid-cols-4">
          <input
            className={input}
            placeholder="بحث بالاسم أو الجوال أو المرجع ثم Enter"
            value={qDraft}
            onChange={(e) => setQDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") setFilters((f) => ({ ...f, q: qDraft })); }}
            onBlur={() => setFilters((f) => (f.q === qDraft ? f : { ...f, q: qDraft }))}
          />
          <select className={input} value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}>
            <option value="">كل الحالات</option>
            {Object.entries(PAYMENT_LINK_STATUS_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className={input} value={filters.purpose} onChange={(e) => setFilters((f) => ({ ...f, purpose: e.target.value }))}>
            <option value="">كل الأغراض</option>
            {PAYMENT_LINK_PURPOSES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <select className={input} value={filters.mode} onChange={(e) => setFilters((f) => ({ ...f, mode: e.target.value }))}>
            <option value="">الوضع الحي والتجريبي</option>
            <option value="live">الحي فقط</option>
            <option value="test">التجريبي فقط</option>
          </select>
        </div>

        {loading ? <p className="text-[13px] text-zinc-400">جارٍ التحميل…</p> : null}
        {loadError ? <p className="text-[13px] text-amber-300">{loadError}</p> : null}
        {!loading && !loadError && links.length === 0 ? <p className="text-[13px] text-zinc-400">لا توجد روابط سداد مطابقة.</p> : null}

        {links.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-right text-[12px] text-zinc-200">
              <thead className="text-zinc-400">
                <tr>{["المرجع", "العميل", "الغرض", "المبلغ", "الحالة", "التاريخ", "الإجراءات"].map((h) => <th key={h} className="p-2 font-bold">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {links.map((row) => {
                  const wa = whatsapp(row);
                  const open = row.status === "initiated" || row.status === "on_hold";
                  return (
                    <tr key={row.id} className="align-top">
                      <td className="p-2">
                        <p className="font-mono" dir="ltr">{row.reference_code}</p>
                        {row.mode === "test" ? <p className="text-[11px] text-amber-300">تجريبي</p> : null}
                      </td>
                      <td className="p-2">
                        <p>{row.customer_name}</p>
                        {row.customer_phone ? <p className="text-[11px] text-zinc-400" dir="ltr">+{row.customer_phone}</p> : null}
                      </td>
                      <td className="p-2">{purposeLabel(row.purpose)}<p className="text-[11px] text-zinc-500">{row.description}</p></td>
                      <td className="p-2 whitespace-nowrap">{halalasAr(row.total_halalas)}<p className="text-[11px] text-zinc-500">{vatModeLabel(row.vat_mode)}</p></td>
                      <td className="p-2">
                        <span className={`rounded-full px-2 py-0.5 ${statusTone(row, now)}`}>
                          {row.status === "initiated" && isPastExpiry(row, now) ? "انتهت مدته (حدّث الحالة)" : statusLabel(row.status)}
                        </span>
                        {row.review_note ? <p className="mt-1 text-[11px] text-amber-300">يحتاج مراجعة: مبلغ السداد لدى ميسّر لا يطابق الرابط</p> : null}
                        {row.status === "failed" && row.failure_message ? <p className="mt-1 text-[11px] text-rose-300" dir="ltr">{row.failure_message}</p> : null}
                      </td>
                      <td className="p-2 text-[11px] text-zinc-400">
                        <p>أُنشئ {dateAr(row.created_at)}</p>
                        {row.paid_at ? <p className="text-emerald-300">سُدّد {dateAr(row.paid_at)}</p> : row.expires_at ? <p>ينتهي {dateAr(row.expires_at)}</p> : null}
                      </td>
                      <td className="p-2">
                        <div className="flex flex-wrap gap-1.5">
                          {row.payment_url && open ? <button type="button" className={smallBtn} onClick={() => void copy(row.payment_url ?? "", "رابط السداد")}><Copy size={12} /> نسخ</button> : null}
                          {wa && open ? <a className={smallBtn} href={wa} target="_blank" rel="noopener noreferrer"><WhatsappLogo size={12} /> واتساب</a> : null}
                          {row.payment_url && open ? <button type="button" className={smallBtn} onClick={() => void showQr(row)}><QrCode size={12} /> QR</button> : null}
                          {row.payment_url ? (
                            <button type="button" className={smallBtn} disabled={busy !== null} onClick={() => void act(row, "sync")}>
                              <ArrowClockwise size={12} /> {busy === `sync:${row.id}` ? "…" : "تحديث الحالة من ميسّر"}
                            </button>
                          ) : null}
                          {open || row.status === "failed" ? (
                            <button type="button" className={`${smallBtn} text-rose-300`} disabled={busy !== null} onClick={() => void act(row, "cancel")}>
                              <Prohibit size={12} /> {busy === `cancel:${row.id}` ? "…" : "إلغاء الرابط"}
                            </button>
                          ) : null}
                          {row.receipt_number ? <button type="button" className={smallBtn} onClick={() => setReceipt(row)}><Receipt size={12} /> عرض الإيصال</button> : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {qr ? (
        <div role="dialog" aria-modal="true" aria-label="رمز QR لرابط السداد" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setQr(null)}>
          <div className={`${card} w-full max-w-xs space-y-3 bg-zinc-900 p-5 text-center`} onClick={(e) => e.stopPropagation()}>
            <p className="text-[13px] font-bold text-white">رمز QR — {qr.ref}</p>
            {/* qrcode's own SVG of the payment URL (no user markup) */}
            <div className="mx-auto w-56 rounded-lg bg-white p-2" dangerouslySetInnerHTML={{ __html: qr.svg }} />
            <button type="button" className={smallBtn} onClick={() => setQr(null)}>إغلاق</button>
          </div>
        </div>
      ) : null}

      {receipt ? (
        <div role="dialog" aria-modal="true" aria-label="إيصال السداد" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setReceipt(null)}>
          <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-6 text-zinc-900" dir="rtl" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold">إيصال سداد إلكتروني</h2>
            {receipt.mode === "test" ? <p className="rounded bg-amber-100 p-2 text-[12px] text-amber-900">عملية تجريبية — لا تُعدّ إيراداً</p> : null}
            <dl className="grid gap-1.5 text-[13px]">
              {([
                ["رقم الإيصال", receipt.receipt_number],
                ["الرقم المرجعي", receipt.reference_code],
                ["العميل", receipt.customer_name],
                ["البيان", receipt.description],
                ["الصافي", halalasAr(receipt.subtotal_halalas)],
                ["الضريبة", halalasAr(receipt.vat_halalas)],
                ["الإجمالي", halalasAr(receipt.total_halalas)],
                ["طريقة احتساب الضريبة", vatModeLabel(receipt.vat_mode)],
                ["تاريخ السداد", dateAr(receipt.paid_at)],
                ["الحالة", statusLabel(receipt.status)],
                ["رقم العملية لدى ميسّر", receipt.moyasar_payment_id],
              ] as Array<[string, string | null]>).filter(([, v]) => v).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3 border-b border-zinc-200 py-1">
                  <dt className="font-semibold">{k}</dt>
                  <dd dir="auto">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="flex gap-2 print:hidden">
              <button type="button" className="rounded-lg bg-[#0B3D2E] px-3 py-1.5 text-[12px] font-bold text-white" onClick={() => window.print()}>طباعة</button>
              <button type="button" className="rounded-lg border border-zinc-300 px-3 py-1.5 text-[12px]" onClick={() => setReceipt(null)}>إغلاق</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
