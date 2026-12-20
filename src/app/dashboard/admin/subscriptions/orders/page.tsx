"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatHalalas } from "@/lib/payments/catalog";
import { billingDateAr, billingItemAr, orderBillingAr, orderStatusAr } from "@/lib/payments/billingView";
import { canOfferRefund } from "@/lib/payments/refundDecision";
import { MIN_OVERRIDE_REASON_CHARS, type RefundVerdict } from "@/lib/payments/refundEligibility";
import ReceiptLedgerView from "./_components/ReceiptLedgerView";
import WaitingRefunds, { type WaitingRefund } from "./_components/WaitingRefunds";
import ProviderRefunds from "./_components/ProviderRefunds";
import type { ProviderRefund } from "@/lib/payments/providerRefunds";
interface Order {
  /** 'bank_transfer' (release 33): returned by the bank, so no refund button. */
  source?: string | null;
  id: string; user_id: string | null; merchant: string; item_id: string; billing?: string | null; status: string; total_halalas: number; created_at: string; receipt_number: string | null; live: boolean | null;
  /** l7: the credit note of a refunded / voided order (null: none issued, or the SQL has not run). */
  credit_note_number?: string | null;
  flags: { paid_unmatched: unknown; already_entitled: boolean; no_user: boolean; coupon_reused?: boolean; refund_pending: boolean };
}
interface Event { event_id: string; payment_id: string; received_at: string }
interface Review { id: string; method: string; totalHalalas: number; warnings: string[]; eligibility: RefundVerdict | null; reasonRequired?: boolean }
/** l7 decision 10: the verdict box, shown above the button (green / red / amber). */
function VerdictBox({ v }: { v: RefundVerdict }) {
  const tone = v.state === "eligible" ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200" : v.state === "ineligible" ? "border-red-300 bg-red-50 text-red-900 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200" : "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200";
  return <div className={`mt-3 rounded-xl border p-4 text-sm ${tone}`} data-verdict={v.state}><p className="font-bold">الفحص الآلي: {v.label}{v.enforced ? ` — ${v.ruleLabel ?? "سياسة الاسترداد"}` : ""}</p>{v.reasons.map(r => <p key={r} className="mt-1 font-semibold">{r}</p>)}<ul className="mt-2 list-disc space-y-1 ps-5">{v.lines.map(l => <li key={l}>{l}</li>)}</ul></div>;
}
/** An enforced verdict that is not eligible: an exception to the policy, worded and logged as one. */
const isException = (r: Review) => !!r.eligibility && r.eligibility.enforced && r.eligibility.state !== "eligible";
/** Owner v10 (19 Dec 2026): the server refuses any refund that starts without a typed reason. */
const needsReason = (r: Review) => r.reasonRequired === true || isException(r);
export default function AdminPaymentOrdersPage() {
  // owner 2026-12-07 §١ item 8: the free-activation receipts beside the paid ones, in number order
  const [tab, setTab] = useState<"orders" | "receipts">("orders");
  const [orders, setOrders] = useState<Order[]>([]);
  const [events, setEvents] = useState<Event[]>([]);
  const [canRefund, setCanRefund] = useState(false);
  const [waiting, setWaiting] = useState<WaitingRefund[] | null>([]);
  const [providerRefunds, setProviderRefunds] = useState<ProviderRefund[] | null>([]);
  const [status, setStatus] = useState("");
  const [user, setUser] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const inFlight = useRef(false);
  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const response = await fetch(`/api/v1/admin/payments/orders?${new URLSearchParams({ status, user, from, to })}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) { setError(data.error ?? "تعذّر تحميل المدفوعات"); return; }
      setOrders(data.orders); setEvents(data.orphanEvents); setCanRefund(data.canRefund); setWaiting(data.waitingRefunds ?? null); setProviderRefunds(data.providerRefunds ?? null);
    } catch { setError("تعذّر الاتصال، حاول مرة أخرى"); }
    finally { setLoading(false); }
  }, [status,user,from,to]);
  useEffect(() => { const timer = setTimeout(() => void load(),0); return () => clearTimeout(timer); }, [load]);
  async function issueCreditNote(id: string) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      const response = await fetch(`/api/v1/admin/payments/orders/${id}/credit-note`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) { setError(data.error ?? "تعذّر إصدار الإشعار الدائن"); return; }
      await load();
    } catch { setError("تعذّر الاتصال، حاول مرة أخرى"); }
    finally { inFlight.current = false; setBusy(false); }
  }
  async function refund(id: string, confirm: boolean, waitingWhy?: string) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      const response = await fetch(`/api/v1/admin/payments/orders/${id}/refund`, { method: "POST", headers: { "Content-Type":"application/json" }, body: JSON.stringify(waitingWhy !== undefined ? { confirm: true, waiting: true, reason: waitingWhy } : confirm ? { confirm, reason: reason.trim() || undefined } : { confirm }) });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? "تعذّر إتمام الاسترداد");
        // a refusal for eligibility carries the fresh verdict: show it in the panel
        if (data.eligibility) setReview(r => (r && r.id === id ? { ...r, eligibility: data.eligibility } : r));
        return;
      }
      if (data.review) { setReason(""); setReview({ id, method: data.method, totalHalalas: data.totalHalalas, warnings: data.warnings, eligibility: data.eligibility ?? null, reasonRequired: data.reasonRequired === true }); }
      else { setReview(null); setReason(""); await load(); }
    } catch { setError("تعذّر الاتصال؛ راجع حالة العملية قبل تكرار الطلب"); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <div dir="rtl" className="space-y-6 p-4 text-zinc-900 dark:text-zinc-100 sm:p-8">
    <div><h1 className="text-2xl font-extrabold">عمليات الدفع والاسترداد</h1><p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">{tab === "orders" ? "آخر ١٠٠ عملية. الاسترداد إلى وسيلة الدفع الأصلية متاح للمسؤول الأعلى فقط." : "أرقام الإيصالات كلها بالتسلسل، المدفوعة والمجانية."}</p></div>
    <div role="tablist" aria-label="عرض السجل" className="flex flex-wrap gap-2">{([["orders","عمليات الدفع"],["receipts","كل الإيصالات بالتسلسل"]] as const).map(([key,label]) => <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={`rounded-xl border px-4 py-2 text-sm font-bold ${tab === key ? "border-[#C8A762] bg-[#C8A762]/15 text-zinc-900 dark:text-zinc-100" : "border-zinc-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"}`}>{label}</button>)}</div>
    {tab === "receipts" ? <ReceiptLedgerView /> : <>
    <div className="flex flex-wrap gap-3"><select aria-label="حالة الدفع" value={status} onChange={e => setStatus(e.target.value)} className="rounded-xl border border-zinc-300 bg-white p-3 dark:border-zinc-700 dark:bg-zinc-900"><option value="">جميع الحالات</option>{["created","initiated","paid","failed","refunded","voided","cancelled"].map(s => <option key={s} value={s}>{orderStatusAr(s)}</option>)}</select><input aria-label="معرّف المستخدم" value={user} onChange={e => setUser(e.target.value)} placeholder="معرّف المستخدم" className="rounded-xl border border-zinc-300 bg-white p-3 dark:border-zinc-700 dark:bg-zinc-900" /><label className="text-sm">من<input aria-label="من تاريخ" type="datetime-local" value={from} onChange={e => setFrom(e.target.value)} className="ms-2 rounded-xl border border-zinc-300 bg-white p-3 dark:border-zinc-700 dark:bg-zinc-900" /></label><label className="text-sm">إلى<input aria-label="إلى تاريخ" type="datetime-local" value={to} onChange={e => setTo(e.target.value)} className="ms-2 rounded-xl border border-zinc-300 bg-white p-3 dark:border-zinc-700 dark:bg-zinc-900" /></label><button onClick={() => void load()} className="rounded-xl border border-zinc-300 px-4 dark:border-zinc-700 dark:hover:bg-zinc-800">تحديث</button></div>
    {error ? <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800 dark:bg-red-950 dark:text-red-200">{error}</p> : null}
    {review ? <section className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300"><h2 className="font-bold">تأكيد استرداد {formatHalalas(review.totalHalalas)}</h2><p className="mt-2 text-sm">تُلغى الصلاحيات والنقاط المتبقية المرتبطة بهذه العملية. يُسجل الإجراء في سجل التدقيق.</p>{review.eligibility ? <VerdictBox v={review.eligibility} /> : <p className="mt-3 text-sm font-semibold">تعذّر حساب الأهلية لهذه العملية؛ راجع الاستخدام يدوياً.</p>}{review.warnings.map(w => <p key={w} className="mt-2 text-sm">{w}</p>)}{needsReason(review) ? <label className="mt-4 block text-sm font-semibold">{isException(review) ? "سبب الاستثناء" : "سبب الاسترداد"} (يُسجَّل في سجل التدقيق، {MIN_OVERRIDE_REASON_CHARS} أحرف على الأقل)<textarea value={reason} onChange={e => setReason(e.target.value)} maxLength={500} rows={3} className="mt-2 block w-full rounded-xl border border-amber-300 bg-white p-3 text-zinc-900 dark:border-amber-500/30 dark:bg-zinc-900 dark:text-zinc-100" /></label> : null}<div className="mt-4 flex gap-3"><button disabled={busy || (needsReason(review) && reason.trim().length < MIN_OVERRIDE_REASON_CHARS)} onClick={() => void refund(review.id,true)} className="rounded-xl bg-red-700 px-4 py-2 font-bold text-white disabled:opacity-50">{busy ? "جارٍ المعالجة…" : needsReason(review) ? (isException(review) ? "استرداد استثنائي بالسبب المكتوب" : "تأكيد الاسترداد بالسبب المكتوب") : "تأكيد الاسترداد"}</button><button disabled={busy} onClick={() => setReview(null)}>رجوع</button></div></section> : null}
    {loading ? null : <WaitingRefunds rows={waiting} canRefund={canRefund} busy={busy} onRefund={(id, why) => void refund(id, true, why)} />}
    {loading ? <p>جارٍ تحميل المدفوعات…</p> : <div className="overflow-x-auto rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"><table className="w-full min-w-[850px] text-right text-sm"><thead className="text-zinc-500 dark:text-zinc-400"><tr>{["العملية","التاريخ","المبلغ","الحالة","المراجعة","الإجراء"].map(h => <th key={h} className="p-4">{h}</th>)}</tr></thead><tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">{orders.map(o => <tr key={o.id}><td className="p-4"><p className="font-bold">{billingItemAr(o.item_id)}</p>{orderBillingAr(o.billing) ? <p className="mt-1 text-xs text-zinc-500">{orderBillingAr(o.billing)}</p> : null}<p className="mt-1 text-xs text-zinc-500" dir="ltr">{o.receipt_number ?? o.id}</p><p className="mt-1 text-xs text-zinc-500" dir="ltr">{o.user_id}</p>{o.live === false ? <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">عملية تجريبية</p> : null}</td><td className="p-4">{billingDateAr(o.created_at)}</td><td className="p-4 whitespace-nowrap">{formatHalalas(o.total_halalas)}</td><td className="p-4">{orderStatusAr(o.status)}</td><td className="p-4 text-amber-700 dark:text-amber-300">{o.flags.paid_unmatched ? <p>دفعة تحتاج إلى مطابقة ومراجعة</p> : null}{waiting?.some(w => w.id === o.id) ? <p>بانتظار تنفيذ المشرف الرئيسي للاسترداد</p> : o.flags.already_entitled ? <p>لم تُمنح باقة إضافية؛ يلزم مراجعة الاسترداد</p> : null}{o.flags.no_user ? <p>حُذف حساب صاحب العملية</p> : null}{o.flags.coupon_reused ? <p>استُخدم كود الخصم نفسه في عملية مدفوعة أخرى لنفس المستخدم؛ يلزم مراجعة</p> : null}{o.flags.refund_pending ? <p>استرداد قيد المعالجة أو يحتاج إلى تسوية</p> : null}</td><td className="p-4"><div className="flex flex-col items-start gap-2">{canRefund && canOfferRefund(o) ? <button disabled={busy} onClick={() => void refund(o.id,false)} className="rounded-lg border border-red-300 px-3 py-2 text-red-700 dark:border-red-800 dark:text-red-300">مراجعة الاسترداد</button> : null}{o.source === "bank_transfer" ? <p className="max-w-[180px] text-xs text-zinc-500 dark:text-zinc-400">تحويل بنكي: يُعاد مبلغه من البنك.</p> : null}{o.receipt_number && (o.status === "paid" || o.status === "refunded") ? <Link href={`/dashboard/admin/subscriptions/orders/${o.id}/invoice`} className="text-xs underline">الفاتورة</Link> : null}{o.credit_note_number ? <Link href={`/dashboard/admin/subscriptions/orders/${o.id}/credit-note`} className="text-xs underline" dir="ltr">{o.credit_note_number}</Link> : null}{canRefund && !o.credit_note_number && o.merchant === "platform" && o.receipt_number && (o.status === "refunded" || o.status === "voided") ? <button disabled={busy} onClick={() => void issueCreditNote(o.id)} className="rounded-lg border border-amber-400 px-3 py-1.5 text-xs text-amber-700 dark:border-amber-500/40 dark:text-amber-300">إصدار الإشعار الدائن</button> : null}</div></td></tr>)}</tbody></table>{!orders.length ? <p className="p-5 text-sm">لا توجد عمليات مطابقة.</p> : null}</div>}
    {loading ? null : <ProviderRefunds rows={providerRefunds} canRefund={canRefund} onSaved={() => void load()} />}
    <section className="rounded-2xl border border-zinc-200 p-5 dark:border-zinc-800"><h2 className="font-bold">إشعارات دفع بلا عملية مطابقة</h2><p className="mt-2 text-sm text-zinc-500">تحتاج هذه الدفعات إلى مطابقة في لوحة مزوّد الدفع قبل اتخاذ أي إجراء.</p>{events.length ? <ul className="mt-4 space-y-2 text-sm">{events.map(e => <li key={e.event_id}><bdi>{e.payment_id}</bdi> — {billingDateAr(e.received_at)}</li>)}</ul> : <p className="mt-4 text-sm">لا توجد إشعارات غير مطابقة.</p>}</section>
    </>}
  </div>;
}
