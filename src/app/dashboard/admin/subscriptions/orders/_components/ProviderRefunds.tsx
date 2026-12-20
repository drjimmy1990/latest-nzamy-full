"use client";
import { useState } from "react";
import { billingDateAr, billingItemAr } from "@/lib/payments/billingView";
import { formatHalalas } from "@/lib/payments/catalog";
import type { ProviderRefund } from "@/lib/payments/providerRefunds";
import { MAX_OVERRIDE_REASON_CHARS, MIN_OVERRIDE_REASON_CHARS } from "@/lib/payments/refundEligibility";
import { apiErrorText } from "@/lib/services/apiErrorText";
import { toArabicDigits } from "@/lib/services/arabicCount";

/** How many are opened at once; the button says how many are left. */
const STEP = 20;

function ReasonBox({ id, onSaved }: { id: string; onSaved: () => void }) {
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const res = await fetch(`/api/v1/admin/payments/provider-refunds/${encodeURIComponent(id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: why.trim() }),
      });
      if (!res.ok) throw new Error(apiErrorText(res.status, await res.json().catch(() => null), "تعذّر حفظ السبب الآن. حاول بعد قليل."));
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر حفظ السبب الآن. حاول بعد قليل.");
      setBusy(false);
    }
  };
  return (
    <div className="mt-3 flex flex-col gap-2">
      <label className="text-xs font-semibold">
        اكتب السبب ({toArabicDigits(MIN_OVERRIDE_REASON_CHARS)} أحرف على الأقل، يُسجَّل في سجل التدقيق)
        <textarea value={why} onChange={(e) => setWhy(e.target.value)} maxLength={MAX_OVERRIDE_REASON_CHARS} rows={2} disabled={busy}
          className="mt-1 block w-full rounded-xl border border-zinc-300 bg-white p-2 text-sm font-normal text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100" />
      </label>
      {error ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p> : null}
      <button type="button" disabled={busy || why.trim().length < MIN_OVERRIDE_REASON_CHARS} onClick={() => void save()}
        className="self-start rounded-xl border border-zinc-300 px-4 py-2 text-sm font-bold disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800">
        {busy ? "جارٍ الحفظ…" : "احفظ السبب"}
      </button>
    </div>
  );
}

/**
 * Release 32 (owner v10, 19 Dec 2026): the refunds made on the payment provider's own
 * dashboard, each with its reason or «السبب غير مسجّل» and the super admin's box.
 */
export default function ProviderRefunds({ rows, canRefund, onSaved }: {
  /** null: the list could not be read. */
  rows: ProviderRefund[] | null;
  canRefund: boolean;
  onSaved: () => void;
}) {
  const [shown, setShown] = useState(STEP);
  if (rows !== null && rows.length === 0) return null;
  return (
    <section aria-labelledby="provider-refunds" className="rounded-2xl border border-zinc-200 p-5 dark:border-zinc-800">
      <h2 id="provider-refunds" className="font-bold">استردادات نُفذت من لوحة مزوّد الدفع</h2>
      {rows === null ? (
        <p role="alert" className="mt-2 text-sm">تعذّرت قراءة هذه الاستردادات. حدّث الصفحة.</p>
      ) : (
        <>
          <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">رُدّ مبلغ هذه العمليات أو جزء منه من خارج المنصة، فلم يُسأل منفّذه عن السبب، ولم تُلغَ صلاحيات العملية تلقائيًا. راجع المبلغ المردود لدى مزوّد الدفع، وصلاحيات صاحب العملية من صفحة حسابه.</p>
          <ul className="mt-4 space-y-3 text-sm">
            {rows.slice(0, shown).map((r) => (
              <li key={`${r.kind}:${r.id}`} className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
                <p className="break-words font-bold">{r.kind === "link" ? `رابط دفع: ${r.item}` : billingItemAr(r.item)} — قيمة العملية {formatHalalas(r.total_halalas)}</p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{r.at ? `وصلنا خبر الرد في ${billingDateAr(r.at)} — ` : ""}<bdi className="break-all">{r.receipt_number ?? r.id}</bdi></p>
                {r.live === false ? <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">عملية تجريبية</p> : null}
                {r.reason ? <p className="mt-2 break-words">السبب: {r.reason}</p> : (
                  <>
                    <p className="mt-2 font-bold text-amber-700 dark:text-amber-300">السبب غير مسجّل</p>
                    {canRefund ? <ReasonBox id={r.id} onSaved={onSaved} /> : null}
                  </>
                )}
              </li>
            ))}
          </ul>
          {rows.length > shown ? (
            <button type="button" onClick={() => setShown((n) => n + STEP)}
              className="mt-4 rounded-xl border border-zinc-300 px-4 py-2 text-sm font-bold dark:border-zinc-700 dark:hover:bg-zinc-800">
              عرض المزيد (لم يُعرض بعد {toArabicDigits(rows.length - shown)})
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}
