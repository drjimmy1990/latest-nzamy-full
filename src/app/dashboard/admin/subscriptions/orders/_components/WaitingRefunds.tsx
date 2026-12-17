"use client";
import { WAITING_REFUND_REASON_AR, type WaitingRefundReason } from "@/lib/admin/refundWaiting";
import { billingDateAr, billingItemAr } from "@/lib/payments/billingView";
import { formatHalalas } from "@/lib/payments/catalog";

export interface WaitingRefund {
  id: string;
  item_id: string;
  total_halalas: number;
  receipt_number: string | null;
  paid_at: string;
  live: boolean | null;
  reason: WaitingRefundReason;
  /** Review L-2: its refund was claimed and the provider's answer was unclear. */
  settling?: boolean;
}

/**
 * Release 30 (owner v9 ح٢١): the refunds a licence decision by another member of
 * the team left for the super admin. One click executes the full refund; everybody
 * else who opens this page sees the same list and its state, without the button.
 */
export default function WaitingRefunds({
  rows,
  canRefund,
  busy,
  onRefund,
}: {
  /** null: the list could not be read. */
  rows: WaitingRefund[] | null;
  canRefund: boolean;
  busy: boolean;
  onRefund: (id: string) => void;
}) {
  if (rows !== null && rows.length === 0) return null;
  return (
    <section aria-labelledby="waiting-refunds" className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300">
      <h2 id="waiting-refunds" className="font-bold">استردادات بانتظار تنفيذ المشرف الرئيسي</h2>
      {rows === null ? (
        <p role="alert" className="mt-2 text-sm">تعذّرت قراءة الاستردادات المنتظرة. حدّث الصفحة.</p>
      ) : (
        <>
          <p className="mt-2 text-sm">
            {canRefund
              ? "مبالغ مدفوعة لم يُفعَّل بها شيء ولم تُرد بعد. الزر يرد المبلغ كاملاً إلى وسيلة الدفع الأصلية فوراً ويُبلَّغ صاحبه."
              : "مبالغ مدفوعة لم يُفعَّل بها شيء ولم تُرد بعد. تنفيذ الرد للمشرف الرئيسي وحده."}
          </p>
          <ul className="mt-3 space-y-3">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-white p-4 text-sm text-zinc-900 dark:border-amber-500/20 dark:bg-zinc-900 dark:text-zinc-100 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-bold">{billingItemAr(r.item_id)} — {formatHalalas(r.total_halalas)}</p>
                  <p className="mt-1">{WAITING_REFUND_REASON_AR[r.reason]}</p>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">دُفعت في {billingDateAr(r.paid_at)} — <bdi className="break-all">{r.receipt_number ?? r.id}</bdi></p>
                  {r.live === false ? <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">عملية تجريبية</p> : null}
                  {r.settling ? <p className="mt-1 font-bold text-amber-700 dark:text-amber-300">قيد التسوية: بدأ الرد ولم يؤكده مزوّد الدفع بعد. راجعه لدى المزوّد قبل أي محاولة جديدة.</p> : null}
                </div>
                {canRefund && !r.settling ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRefund(r.id)}
                    aria-label={`رد ${formatHalalas(r.total_halalas)} كاملاً للعملية ${r.receipt_number ?? r.id}`}
                    className="shrink-0 rounded-xl bg-red-700 px-4 py-2 font-bold text-white disabled:opacity-50"
                  >
                    {busy ? "جارٍ المعالجة…" : "رد المبلغ كاملاً"}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
