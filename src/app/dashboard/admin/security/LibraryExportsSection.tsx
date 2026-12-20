"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowClockwise } from "@phosphor-icons/react";
import type { ExportRowDto, ExportTopDto } from "@/lib/library/exportLog";

/**
 * «النسخ والطباعة والتنزيل» in «نشاط المكتبة» (owner v10, 19 Dec 2026, R30 Q22):
 * who took what out of the library, when and how much. Counts only — the text
 * is never recorded — and no account is labelled or stopped for it: the owner
 * has not set a number.
 *   GET /api/v1/admin/library-monitor/exports?range=today|week
 */

interface Reply {
  accounts: ExportTopDto[];
  latest: ExportRowDto[];
  migrationMissing: boolean;
  message?: string;
}

const LOAD_ERROR = "تعذّر تحميل سجل النسخ والتنزيل.";
const n = (v: number) => v.toLocaleString("en-US");
const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("ar-SA-u-ca-gregory-nu-latn", { timeZone: "Asia/Riyadh", dateStyle: "medium", timeStyle: "short" });
};

export default function LibraryExportsSection({ isDark, card }: { isDark: boolean; card: string }) {
  const [range, setRange] = useState<"today" | "week">("today");
  const [data, setData] = useState<Reply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const tp = isDark ? "text-white" : "text-slate-800";
  const ts = isDark ? "text-zinc-400" : "text-slate-500";
  const line = isDark ? "border-white/[0.06]" : "border-slate-100";
  const pill = (on: boolean) =>
    `rounded-lg px-3 py-1.5 text-[11px] font-bold ${on ? (isDark ? "bg-white/10 text-white" : "bg-slate-800 text-white") : ts}`;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/library-monitor/exports?range=${range}`, { cache: "no-store" });
      const body = (await res.json().catch(() => null)) as (Reply & { error?: string }) | null;
      if (!res.ok || !body || !Array.isArray(body.accounts) || !Array.isArray(body.latest)) {
        setData(null);
        setError(body?.error ?? LOAD_ERROR);
      } else {
        setData(body);
      }
    } catch {
      setData(null);
      setError(LOAD_ERROR);
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => { void load(); }, [load]);

  const person = (u: { name: string | null; email: string | null }, id: string) => (
    <Link href={`/dashboard/admin/users/${encodeURIComponent(id)}`} className={`text-[12px] font-bold underline decoration-dotted underline-offset-4 ${tp}`}>
      {u.name || u.email || id}
    </Link>
  );
  const head = (titles: string[]) => (
    <thead>
      <tr className={`border-b ${line}`}>
        {titles.map((t) => <th key={t} scope="col" className={`px-2 py-2 text-[10px] font-bold ${ts}`}>{t}</th>)}
      </tr>
    </thead>
  );
  const cell = `px-2 py-2 text-[12px] ${ts}`;

  return (
    <section className={`${card} p-5`} aria-labelledby="library-exports-title">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 id="library-exports-title" className={`text-[12px] font-bold ${tp}`}>النسخ والطباعة والتنزيل</h3>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setRange("today")} aria-pressed={range === "today"} className={pill(range === "today")}>اليوم</button>
          <button type="button" onClick={() => setRange("week")} aria-pressed={range === "week"} className={pill(range === "week")}>آخر ٧ أيام</button>
          <button type="button" onClick={() => void load()} className={`inline-flex items-center gap-1 px-2 text-[11px] ${ts}`}>
            <ArrowClockwise size={12} aria-hidden="true" /> تحديث
          </button>
        </div>
      </div>
      <p className={`mb-3 text-[11px] leading-relaxed ${ts}`}>
        كل نسخ أو طباعة أو تنزيل يأخذه حساب مسجّل من المكتبة: من، وماذا، ومتى، وكم حرفاً. لا يُحفظ النص نفسه. الأرقام هي الحد الأدنى، فالموقع لا يرى تصوير
        الشاشة ولا نصاً طُبع بعد حفظه، ولا يُحسب عدد الحروف عند الطباعة. للعرض فقط: لا يُصنَّف أي حساب ولا يُوقَف بسببها، إلى أن يُعتمد حدّ رقمي.
      </p>

      {loading ? (
        <p role="status" className={`py-6 text-center text-[12px] ${ts}`}>جارِ التحميل…</p>
      ) : error ? (
        <p role="alert" className={`rounded-xl px-4 py-2.5 text-[12px] ${isDark ? "bg-red-500/10 text-red-300" : "bg-red-50 text-red-800"}`}>{error}</p>
      ) : data?.migrationMissing ? (
        <p className={`rounded-xl px-4 py-2.5 text-[12px] ${isDark ? "bg-amber-500/10 text-amber-300" : "bg-amber-50 text-amber-800"}`}>{data.message}</p>
      ) : !data || data.accounts.length === 0 ? (
        <p className={`py-6 text-center text-[12px] ${ts}`}>لا نسخ ولا تنزيل مسجّل في هذه الفترة.</p>
      ) : (
        <div className="space-y-5">
          <div className="overflow-x-auto">
            <table className="w-full text-right">
              <caption className={`pb-1 text-right text-[11px] font-bold ${tp}`}>المجموع لكل حساب</caption>
              {head(["الحساب", "نسخ بالزر", "نسخ مظلَّل", "ملفات", "طباعة", "صور", "وثائق مختلفة", "حروف", "آخر مرة"])}
              <tbody>
                {data.accounts.map((a) => (
                  <tr key={a.userId} className={`border-b ${line}`}>
                    <td className="px-2 py-2">{person(a.user, a.userId)}</td>
                    {[a.copies, a.selections, a.files, a.prints, a.images, a.documents, a.chars].map((v, i) => <td key={i} className={cell}>{n(v)}</td>)}
                    <td className={`px-2 py-2 text-[10px] ${ts}`}>{when(a.lastAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right">
              <caption className={`pb-1 text-right text-[11px] font-bold ${tp}`}>آخر ما سُجّل (كل سطر يجمع التكرار في الساعة نفسها)</caption>
              {head(["الحساب", "النوع", "المصدر", "المرات", "العناصر", "الحروف", "الوقت"])}
              <tbody>
                {data.latest.map((r, i) => (
                  <tr key={`${r.userId}-${r.lastAt}-${i}`} className={`border-b ${line}`}>
                    <td className="px-2 py-2">{person(r.user, r.userId)}</td>
                    <td className={cell}>{r.kind}</td>
                    <td className={`${cell} max-w-[220px]`}>
                      {r.source}
                      {r.href && <Link href={r.href} dir="auto" className="block truncate text-[10px] underline underline-offset-2">{r.ref}</Link>}
                    </td>
                    <td className={cell}>{n(r.times)}</td>
                    <td className={cell}>{n(r.items)}</td>
                    <td className={cell}>{r.chars > 0 ? n(r.chars) : "—"}</td>
                    <td className={`px-2 py-2 text-[10px] ${ts}`}>{when(r.lastAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
