"use client";
import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ChartLine, TrendUp, TrendDown, DownloadSimple, Warning, ArrowClockwise } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import {
  listFailed,
  listFromApi,
  listViewState,
  itemsOf,
  type ApiListResponse,
  type ListRead,
} from "@/lib/services/listRead";
import { formatSarAr, monthGrowthPct, sumBuckets, type MonthlyBucket } from "@/lib/services/revenueMath";
import { countTileAr, toArabicDigits } from "@/lib/services/arabicCount";
import { ReceiptShare } from "../service-orders/_components/ReceiptShare";

interface RevenueApiResponse extends ApiListResponse<MonthlyBucket> {
  activePaidSubscriptions?: number;
  refundsTotal?: number;
  refundsCount?: number;
  collectionsTotal?: number;
  collectionsCount?: number;
  receiptSharesTotal?: number;
  receiptSharesCount?: number;
  unclassifiedReceipts?: { count: number; total: number } | null;
}

interface RevenueMeta {
  activePaidSubscriptions: number;
  refundsTotal: number;
  refundsCount: number;
  /** Owner v9, rule ح٢٠: what lawyers and offices collected — never the platform's revenue. */
  collectionsTotal: number;
  collectionsCount: number;
  /** Owner v10, R30 Q19: the providers' part of the staff receipts — not revenue either. */
  receiptSharesTotal: number;
  receiptSharesCount: number;
  /** Receipts whose provider share nobody has written: outside the revenue, whatever their date. null: not known yet. */
  unclassified: { count: number; total: number } | null;
}

interface UnclassifiedReceipt {
  id: number; serial: string; amount: number | string; payer_name: string | null; request_id: string | null; issued_at: string;
  provider_share?: number | string | null;
}

/** «إيصالات قديمة تحتاج تصنيفاً» — their number and total, and each one with its box (owner v10, R30 Q19). */
function UnclassifiedReceipts({ count, total, isDark, card, muted, onSaved }: {
  count: number; total: number; isDark: boolean; card: string; muted: string; onSaved: () => void;
}) {
  const [rows, setRows] = useState<UnclassifiedReceipt[] | null>(null);
  const [state, setState] = useState<"closed" | "loading" | "failed" | "open">("closed");
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setState("loading");
    try {
      const res = await fetch("/api/v1/admin/receipts?unclassified=1", { cache: "no-store" });
      const body = (await res.json().catch(() => null)) as { data?: UnclassifiedReceipt[] } | null;
      if (!res.ok || !Array.isArray(body?.data)) return setState("failed");
      setRows(body.data);
      setState("open");
    } catch {
      setState("failed");
    }
  }, []);
  return (
    <section className={`${card} p-5`} aria-labelledby="unclassified-receipts">
      <h2 id="unclassified-receipts" className={`text-sm font-bold ${isDark ? "text-amber-300" : "text-amber-700"}`}>إيصالات قديمة تحتاج تصنيفاً</h2>
      <p className={`mt-1 text-[12px] leading-6 ${isDark ? "text-gray-300" : "text-gray-700"}`}>
        عددها {countTileAr(count)} وإجماليها <span className="font-bold">{formatSarAr(total)}</span>. صدرت من غير بيان حصة مقدم الخدمة، فهي لا تدخل في إيراد المنصة حتى تُصنَّف.
      </p>
      {state !== "open" && (
        <button type="button" disabled={state === "loading"} onClick={() => void load()}
          className="mt-3 rounded-xl bg-[#C8A762] px-4 py-2 text-[11px] font-bold text-black disabled:opacity-60">
          {state === "loading" ? "جارٍ التحميل…" : state === "failed" ? "إعادة المحاولة" : "عرض الإيصالات وتصنيفها"}
        </button>
      )}
      {state === "failed" && <p role="alert" className={`mt-2 text-[11px] ${isDark ? "text-rose-300" : "text-rose-700"}`}>تعذّرت قراءة الإيصالات الآن. حاول بعد قليل.</p>}
      {state === "open" && rows && (
        <ul className="mt-3 space-y-2">
          {rows.map((r) => (
            <li key={r.id} className={`rounded-xl border px-3 py-2 ${isDark ? "border-[#2d3748]" : "border-zinc-200"}`}>
              <p className={`text-[12px] font-bold ${isDark ? "text-white" : "text-gray-900"}`}><bdi>{r.serial}</bdi> · {formatSarAr(Number(r.amount))}</p>
              <p className={`break-words text-[11px] ${muted}`}>
                {r.payer_name ? `${r.payer_name} · ` : ""}{new Date(r.issued_at).toLocaleDateString("ar-SA-u-ca-gregory-nu-arab", { timeZone: "Asia/Riyadh" })}{r.request_id ? <> · الطلب <bdi>{r.request_id}</bdi></> : null}
              </p>
              <ReceiptShare receipt={r} isDark={isDark} onSaved={() => { void load(true); onSaved(); }} />
            </li>
          ))}
          {count > rows.length && <li className={`text-[11px] ${muted}`}>المعروض أحدث {countTileAr(rows.length)} من {countTileAr(count)}. يظهر الباقي بعد تصنيف هذه.</li>}
        </ul>
      )}
    </section>
  );
}

/** Real rows only, downloaded as CSV — the reason the export button still exists. */
function downloadMonthsCsv(months: MonthlyBucket[]) {
  const header = "الشهر,الإجمالي (ر.س),عدد الحركات\n";
  const rows = months
    .map((m) => `${m.labelAr} ${m.year},${m.total.toFixed(2)},${m.count}`)
    .join("\n");
  const csv = "﻿" + header + rows; // BOM so Excel reads the Arabic header correctly
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `revenue-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function AdminRevenuePage() {
  const { isDark } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [read, setRead] = useState<ListRead<MonthlyBucket> | null>(null);
  const [meta, setMeta] = useState<RevenueMeta | null>(null);
  // Starts `true`: the fetch effect fires on mount, and a `false` start would
  // paint «لا إيرادات مسجَّلة بعد» for one frame before the request is even sent.
  const [loading, setLoading] = useState(true);

  useEffect(() => setMounted(true), []);

  // quiet: the figures change under an open list (a receipt was classified) without closing it
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const res = await fetch("/api/v1/admin/revenue");
      if (!res.ok) {
        setRead(listFailed<MonthlyBucket>());
        setMeta(null);
        return;
      }
      const json: RevenueApiResponse = await res.json();
      setRead(listFromApi<MonthlyBucket>(json));
      setMeta(
        json.degraded
          ? null
          : {
              activePaidSubscriptions: Number(json.activePaidSubscriptions ?? 0),
              refundsTotal: Number(json.refundsTotal ?? 0),
              refundsCount: Number(json.refundsCount ?? 0),
              collectionsTotal: Number(json.collectionsTotal ?? 0),
              collectionsCount: Number(json.collectionsCount ?? 0),
              receiptSharesTotal: Number(json.receiptSharesTotal ?? 0),
              receiptSharesCount: Number(json.receiptSharesCount ?? 0),
              unclassified: json.unclassifiedReceipts ?? null,
            },
      );
    } catch {
      setRead(listFailed<MonthlyBucket>());
      setMeta(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (!mounted) return null;

  const state = listViewState(loading, read);
  const months = itemsOf(read);
  // The signal for "no revenue at all" — NOT `months.length === 0` (the route
  // always returns exactly six month buckets). A month can be a real row that
  // still exists with `count: 0`.
  const hasLedgerData = months.some((m) => m.count > 0);

  const bg = isDark ? "bg-[#0c0f12]" : "bg-gray-50";
  const card = `rounded-2xl border ${isDark ? "bg-[#161b22] border-[#2d3748]" : "bg-white border-gray-200"}`;
  const muted = isDark ? "text-gray-400" : "text-gray-500";

  const lastMonth = months[months.length - 1];
  const prevMonth = months[months.length - 2];
  const growthPct = lastMonth && prevMonth ? monthGrowthPct(lastMonth, prevMonth) : null;
  const avgMonthly = months.length > 0 ? sumBuckets(months) / months.length : 0;
  const maxTotal = Math.max(1, ...months.map((m) => m.total));

  const canExport = state === "ready" && hasLedgerData;

  return (
    <div className={`${bg} min-h-screen`} dir="rtl">
      <div className="max-w-4xl mx-auto p-4 md:p-8 space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className={`w-11 h-11 rounded-2xl flex items-center justify-center ${isDark ? "bg-emerald-500/10" : "bg-emerald-50"}`}><ChartLine size={22} weight="duotone" className={isDark ? "text-emerald-400" : "text-emerald-600"} /></div>
            <div><h1 className={`text-lg font-black ${isDark ? "text-white" : "text-gray-900"}`}>تقارير الإيرادات</h1><p className={`text-xs ${muted}`}>رسوم المنصة وعمولاتها في الستة أشهر الماضية</p></div>
          </div>
          <button
            type="button"
            disabled={!canExport}
            onClick={() => canExport && downloadMonthsCsv(months)}
            title={canExport ? "تصدير الجدول الشهري الحقيقي" : "لا توجد بيانات لتصديرها بعد"}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition ${
              canExport
                ? isDark ? "bg-white/5 text-gray-400 hover:bg-white/10" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                : "opacity-40 cursor-not-allowed " + (isDark ? "bg-white/5 text-gray-500" : "bg-gray-100 text-gray-400")
            }`}
          >
            <DownloadSimple size={14} /> تصدير
          </button>
        </div>

        {state === "loading" && (
          <div className={`${card} p-8 text-center text-[13px] ${muted}`}>جارٍ تحميل بيانات الإيرادات…</div>
        )}

        {state === "unreadable" && (
          <div className={`${card} p-8 text-center`}>
            <Warning size={20} weight="fill" className="mx-auto mb-2 text-amber-500" />
            <p className={`text-[13px] font-bold ${isDark ? "text-zinc-200" : "text-slate-700"}`}>تعذّرت قراءة بيانات الإيرادات</p>
            <p className={`text-[11px] mt-1 ${muted}`}>هذه ليست نتيجة فارغة — لم نتمكن من قراءة السجل المالي.</p>
            <button type="button" onClick={() => { void load(); }}
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#C8A762] px-4 py-2 text-[11px] font-bold text-black">
              <ArrowClockwise size={12} weight="bold" /> إعادة المحاولة
            </button>
          </div>
        )}

        {state === "ready" && !hasLedgerData && (
          <div className={`${card} p-8 text-center`}>
            <ChartLine size={20} weight="duotone" className={`mx-auto mb-2 ${muted}`} />
            <p className={`text-[13px] font-bold ${isDark ? "text-zinc-200" : "text-slate-700"}`}>لا إيرادات مسجَّلة بعد</p>
            <p className={`text-[11px] mt-1 ${muted}`}>{meta?.unclassified?.count ? "لا رسوم ولا عمولات مسجّلة للمنصة خلال الستة أشهر الماضية، وتوجد إيصالات تحتاج تصنيفاً." : "لا سندات قبض ولا مدفوعات مسجّلة خلال الستة أشهر الماضية."}</p>
          </div>
        )}

        {state === "ready" && (
          <div className={`${card} p-4 text-[11px] leading-6 ${muted}`}>
            <p>
              الإيراد هنا رسوم المنصة وعمولاتها فقط: طلبات الدفع الحية، وروابط السداد، وحصة المنصة من سندات القبض التي يصدرها فريقها.
              {meta && meta.collectionsCount > 0 && (
                <> تحصيلات المحامين والمكاتب عبر بيانات الأتعاب لحسابهم في الفترة نفسها: <span className="font-bold">{formatSarAr(meta.collectionsTotal)}</span> ({countTileAr(meta.collectionsCount)} عملية)، وهي ليست إيراداً للمنصة.</>
              )}
              {meta && meta.receiptSharesCount > 0 && (
                <> حصص مقدمي الخدمة من سندات القبض في الفترة نفسها: <span className="font-bold">{formatSarAr(meta.receiptSharesTotal)}</span> ({countTileAr(meta.receiptSharesCount)} سند)، وهي ليست إيراداً للمنصة.</>
              )}
            </p>
            <p className="mt-1">هذه الأرقام للمتابعة الداخلية، وليست إقراراً ضريبياً.</p>
          </div>
        )}

        {state === "ready" && meta?.unclassified && meta.unclassified.count > 0 && (
          <UnclassifiedReceipts count={meta.unclassified.count} total={meta.unclassified.total} isDark={isDark} card={card} muted={muted} onSaved={() => void load(true)} />
        )}

        {state === "ready" && hasLedgerData && (
          <>
            {/* KPIs — the platform's own orders, payment links, receipts and subscriptions (rule ح٢٠: never public.payments) */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={`${card} p-4 shadow-sm`}>
                <p className={`text-lg font-black mb-0.5 ${isDark ? "text-white" : "text-gray-900"}`}>{formatSarAr(lastMonth?.total ?? 0)}</p>
                {growthPct !== null ? (
                  <div className="flex items-center gap-1.5">
                    {growthPct >= 0 ? <TrendUp size={12} weight="fill" className="text-emerald-500" /> : <TrendDown size={12} weight="fill" className="text-rose-500" />}
                    <span className={`text-[10px] font-bold ${growthPct >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{growthPct >= 0 ? "+" : "-"}{toArabicDigits(Math.abs(growthPct).toFixed(0))}٪</span>
                  </div>
                ) : (
                  <p className={`text-[10px] ${muted}`}>لا يوجد شهر سابق للمقارنة</p>
                )}
                <p className={`text-[10px] mt-1 ${muted}`}>إجمالي إيرادات {lastMonth?.labelAr}</p>
              </motion.div>

              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.07 }} className={`${card} p-4 shadow-sm`}>
                <p className={`text-lg font-black mb-0.5 ${isDark ? "text-white" : "text-gray-900"}`}>{formatSarAr(avgMonthly)}</p>
                <p className={`text-[10px] ${muted}`}>خلال {toArabicDigits(months.length)} أشهر</p>
                <p className={`text-[10px] mt-1 ${muted}`}>متوسط الإيراد الشهري</p>
              </motion.div>

              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.14 }} className={`${card} p-4 shadow-sm`}>
                <p className={`text-lg font-black mb-0.5 ${isDark ? "text-white" : "text-gray-900"}`}>{countTileAr(meta?.activePaidSubscriptions ?? 0)}</p>
                <p className={`text-[10px] ${muted}`}>باقة غير مجانية، نشطة الآن</p>
                <p className={`text-[10px] mt-1 ${muted}`}>الاشتراكات المدفوعة النشطة</p>
              </motion.div>

              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.21 }} className={`${card} p-4 shadow-sm`}>
                <p className={`text-lg font-black mb-0.5 ${isDark ? "text-white" : "text-gray-900"}`}>{formatSarAr(meta?.refundsTotal ?? 0)}</p>
                <p className={`text-[10px] ${muted}`}>{countTileAr(meta?.refundsCount ?? 0)} عملية خلال ٦ أشهر</p>
                <p className={`text-[10px] mt-1 ${muted}`}>المسترجعات</p>
              </motion.div>
            </div>

            {/* Bar chart — the platform's monthly revenue (orders, payment links, receipts) */}
            <div className={`${card} p-5 shadow-sm`}>
              <h3 className={`text-sm font-bold mb-5 ${isDark ? "text-white" : "text-gray-900"}`}>الإيراد الشهري (ر.س)</h3>
              <div className="flex items-end gap-3 h-36">
                {months.map((m) => (
                  <div key={m.key} className="flex-1 flex flex-col items-center gap-1.5">
                    <span className={`text-[9px] font-bold ${isDark ? "text-gray-400" : "text-gray-500"}`}>
                      {m.total >= 1000 ? `${toArabicDigits((m.total / 1000).toFixed(0))}k` : countTileAr(m.total)}
                    </span>
                    <motion.div initial={{ height: 0 }} animate={{ height: `${(m.total / maxTotal) * 100}%` }} transition={{ duration: 0.6 }}
                      className={`w-full rounded-t-lg min-h-[4px] ${m.count > 0 ? "bg-gradient-to-t from-emerald-600 to-emerald-400" : (isDark ? "bg-white/5" : "bg-gray-200")}`} />
                    <span className={`text-[9px] ${muted}`}>{m.labelAr}</span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
