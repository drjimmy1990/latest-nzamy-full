"use client";
/**
 * «كل الإيصالات بالتسلسل» on the admin orders page (owner package 2026-12-07
 * §١ item 8): every NZ receipt number, paid and free activations and payment
 * links, newest first, with a filter by kind. GET /api/v1/admin/payments/receipts.
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatHalalas } from "@/lib/payments/catalog";
import { billingDateAr } from "@/lib/payments/billingView";
import { filterLedger, RECEIPT_SOURCES, type ReceiptLedger, type ReceiptSource } from "@/lib/payments/receiptLedger";
import { gapLabelAr, receiptRowView, RECEIPT_SOURCE_AR } from "@/lib/payments/receiptLedgerView";

const field = "rounded-xl border border-zinc-300 bg-white p-3 dark:border-zinc-700 dark:bg-zinc-900";

export default function ReceiptLedgerView() {
  const [ledger, setLedger] = useState<ReceiptLedger | null>(null);
  const [source, setSource] = useState<ReceiptSource | "all">("all");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/v1/admin/payments/receipts", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !data.ledger) {
        setError(data.error ?? "تعذّر تحميل سجل الإيصالات");
        return;
      }
      setLedger(data.ledger as ReceiptLedger);
    } catch {
      setError("تعذّر الاتصال، حاول مرة أخرى");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);
  const rows = ledger ? filterLedger(ledger.rows, source) : [];
  return (
    <section className="space-y-4">
      <p className="text-sm text-zinc-500 dark:text-zinc-400">
        كل أرقام الإيصالات من تسلسل واحد: الدفع الإلكتروني، والتفعيل المجاني بكوبون (بصفر ريال)، وروابط الدفع. الأحدث أولاً.
      </p>
      <div className="flex flex-wrap gap-3">
        <select aria-label="نوع الإيصال" value={source} onChange={(e) => setSource(e.target.value as ReceiptSource | "all")} className={field}>
          <option value="all">كل الأنواع</option>
          {RECEIPT_SOURCES.map((s) => (
            <option key={s} value={s}>
              {RECEIPT_SOURCE_AR[s]}
            </option>
          ))}
        </select>
        <button onClick={() => void load()} className="rounded-xl border border-zinc-300 px-4 dark:border-zinc-700 dark:hover:bg-zinc-800">
          تحديث
        </button>
      </div>
      {error ? <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800 dark:bg-red-950 dark:text-red-200">{error}</p> : null}
      {loading ? (
        <p>جارٍ تحميل الإيصالات…</p>
      ) : ledger ? (
        <div className="overflow-x-auto rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <table className="w-full min-w-[850px] text-right text-sm">
            <thead className="text-zinc-500 dark:text-zinc-400">
              <tr>
                {["رقم الإيصال", "النوع", "البند", "التاريخ", "المبلغ", "الحالة", "المستند"].map((h) => (
                  <th key={h} className="p-4">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {rows.map((row) => {
                if (row.kind === "gap") {
                  return (
                    <tr key={`gap-${row.fromSeq}`}>
                      <td colSpan={7} className="p-3 text-xs text-zinc-500 dark:text-zinc-400">{gapLabelAr(row.fromSeq, row.toSeq)}</td>
                    </tr>
                  );
                }
                const e = row.entry;
                const v = receiptRowView(e);
                return (
                  <tr key={`${e.source}-${e.id}`}>
                    <td className="p-4 font-bold" dir="ltr">{e.number}</td>
                    <td className="p-4">{RECEIPT_SOURCE_AR[e.source]}</td>
                    <td className="p-4">
                      <p>{v.itemAr}</p>
                      {v.detailAr ? <p className="mt-1 text-xs text-zinc-500" dir="auto">{v.detailAr}</p> : null}
                      {e.userId ? <p className="mt-1 text-xs text-zinc-500" dir="ltr">{e.userId}</p> : null}
                      {v.test ? <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">عملية تجريبية</p> : null}
                    </td>
                    <td className="p-4">{billingDateAr(e.at)}</td>
                    <td className="p-4 whitespace-nowrap">{formatHalalas(e.totalHalalas)}</td>
                    <td className="p-4">{v.statusAr}</td>
                    <td className="p-4">{v.href ? <Link href={v.href} className="text-xs underline">فتح</Link> : <span className="text-xs text-zinc-500">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!rows.length ? <p className="p-5 text-sm">لا توجد إيصالات مطابقة.</p> : null}
          {ledger.truncated ? (
            <p className="border-t border-zinc-200 p-4 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              تظهر أحدث الإيصالات فقط؛ توجد إيصالات أقدم من آخر رقم في القائمة.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
