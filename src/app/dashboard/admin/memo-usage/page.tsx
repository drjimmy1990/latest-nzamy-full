"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowClockwise, Copy, WhatsappLogo } from "@phosphor-icons/react";
import {
  MEMO_PATH_AR,
  MEMO_SOURCE_AR,
  MEMO_STATUS_AR,
  MEMO_USAGE_FILTERS,
  memoKindLabel,
  memoUsageFilter,
  type MemoUsageFilter,
  type MemoUsageLine,
} from "@/lib/membership/freeMemo";

/**
 * «استهلاك المذكرات» (owner v4.5 file 03 §5, TC-13; batch l21 «memo»).
 * One table: every LAWYER30 free memo, founder drafting work and single
 * drafter work, by the team (طلب خدمة) or by الصائغ القانوني (آلي), per
 * lawyer — with his phone and e-mail to follow him up. GET
 * /api/v1/admin/memo-usage (orders.manage). The console is always dark.
 */

const STANDING_AR: Record<MemoUsageLine["standing"], string> = {
  lawyer30: "عرض مكتبة",
  founder: "مؤسس",
  paid: "مدفوع",
};

function dateAr(v: string | null): string {
  if (!v) return "—";
  const t = Date.parse(v);
  if (!Number.isFinite(t)) return "—";
  return new Date(t).toLocaleDateString("ar-SA-u-ca-gregory", { year: "numeric", month: "short", day: "numeric" });
}

export default function MemoUsagePage() {
  const [lines, setLines] = useState<MemoUsageLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [filter, setFilter] = useState<MemoUsageFilter>("all");
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/memo-usage", { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as { lines?: MemoUsageLine[]; error?: string; migrationMissing?: boolean } | null;
      if (!res.ok || !json || !Array.isArray(json.lines)) {
        setError(json?.error ?? "تعذّر تحميل استهلاك المذكرات.");
        return;
      }
      setMissing(json.migrationMissing === true);
      setLines(json.lines);
    } catch {
      setError("تعذّر تحميل استهلاك المذكرات.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => (lines ? memoUsageFilter(lines, filter, new Date()) : []), [lines, filter]);

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      // the value stays visible to copy by hand
    }
  }

  return (
    <div className="space-y-5 p-5 md:p-7" dir="rtl">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1">
          <h1 className="text-xl font-bold text-white">استهلاك المذكرات</h1>
          <p className="text-[12px] text-zinc-400">
            منحة LAWYER30 وأعمال المؤسس والشراء المنفرد — تنفيذ الفريق والتنفيذ الآلي في جدول واحد، مع وسائل التواصل للمتابعة.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-2 text-[12px] font-semibold text-zinc-300 hover:text-white"
        >
          <ArrowClockwise size={14} /> تحديث
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {MEMO_USAGE_FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${
              filter === f.key ? "bg-[#C8A762] text-zinc-950" : "bg-white/5 text-zinc-400 hover:text-zinc-300"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {missing && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-[12px] text-amber-300">
          لم يُنفَّذ ملف قاعدة البيانات 20261220_20 بعد؛ يظهر الجدول بعد تنفيذه.
        </p>
      )}
      {error && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-[12px] text-red-300">{error}</p>}
      {!lines && !error && <p className="text-[12px] text-zinc-500">جارٍ التحميل…</p>}

      {lines && (
        <div className="overflow-x-auto rounded-2xl border border-white/[0.06]">
          <table className="w-full min-w-[1100px] text-right text-[12px]">
            <thead className="bg-white/[0.03] text-[11px] text-zinc-400">
              <tr>
                <th className="px-3 py-2 font-semibold">المحامي</th>
                <th className="px-3 py-2 font-semibold">التواصل</th>
                <th className="px-3 py-2 font-semibold">المصدر</th>
                <th className="px-3 py-2 font-semibold">المسار</th>
                <th className="px-3 py-2 font-semibold">المستخدم / المتبقي</th>
                <th className="px-3 py-2 font-semibold">نوع المذكرة</th>
                <th className="px-3 py-2 font-semibold">الحالة</th>
                <th className="px-3 py-2 font-semibold">تاريخ الطلب</th>
                <th className="px-3 py-2 font-semibold">تاريخ التسليم</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04] text-zinc-300">
              {shown.length === 0 && (
                <tr><td colSpan={9} className="px-3 py-6 text-center text-zinc-500">لا توجد صفوف لهذا الفلتر.</td></tr>
              )}
              {shown.map((l, i) => {
                const key = `${l.userId}-${l.requestId ?? l.requestedAt ?? i}-${i}`;
                return (
                  <tr key={key} className="align-top">
                    <td className="px-3 py-2">
                      <p className="font-semibold text-white">{l.name ?? "—"}</p>
                      <p className="text-[11px] text-zinc-500">رخصة: {l.licence ?? "—"} · {STANDING_AR[l.standing]}</p>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-col gap-1">
                        {l.phone && (
                          <span className="flex items-center gap-1.5" dir="ltr">
                            <button type="button" onClick={() => void copy(l.phone!, `p-${key}`)} title="نسخ الجوال" className="text-zinc-500 hover:text-zinc-300"><Copy size={12} /></button>
                            {l.phone}
                            {l.whatsappHref && (
                              <a href={l.whatsappHref} target="_blank" rel="noopener noreferrer" title="فتح واتساب" className="text-emerald-400"><WhatsappLogo size={14} /></a>
                            )}
                            {copied === `p-${key}` && <span className="text-[10px] text-emerald-400">نُسخ</span>}
                          </span>
                        )}
                        {l.email && (
                          <span className="flex items-center gap-1.5" dir="ltr">
                            <button type="button" onClick={() => void copy(l.email!, `e-${key}`)} title="نسخ البريد" className="text-zinc-500 hover:text-zinc-300"><Copy size={12} /></button>
                            {l.email}
                            {copied === `e-${key}` && <span className="text-[10px] text-emerald-400">نُسخ</span>}
                          </span>
                        )}
                        {!l.phone && !l.email && <span className="text-zinc-500">—</span>}
                      </div>
                    </td>
                    <td className="px-3 py-2">{MEMO_SOURCE_AR[l.source]}</td>
                    <td className="px-3 py-2">{l.path ? MEMO_PATH_AR[l.path] : "—"}</td>
                    <td className="px-3 py-2">{l.used !== null && l.remaining !== null ? `${l.used} / ${l.remaining}` : "—"}</td>
                    <td className="px-3 py-2">{memoKindLabel(l.kind)}</td>
                    <td className="px-3 py-2">
                      {l.status === "not_requested" ? "لم يطلب بعد" : l.status ? MEMO_STATUS_AR[l.status] ?? l.status : "—"}
                      {l.requestId && (
                        <span className="mr-1 block text-[10px] text-zinc-500" dir="ltr" title="رقم الطلب في «طلبات الخدمات»">{l.requestId.slice(0, 8)}</span>
                      )}
                    </td>
                    <td className="px-3 py-2">{dateAr(l.requestedAt)}</td>
                    <td className="px-3 py-2">{dateAr(l.deliveredAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
