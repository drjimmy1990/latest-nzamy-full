"use client";

/**
 * «أين تُستعمل النقاط؟» — owner v9 (16 Dec 2026), rule ح١٣: what each account type can
 * run with points today, from the registry and the live switches
 * (src/lib/ai/pointsAudience.ts). Nothing is drawn until the answer is known.
 */
import { pointsAudienceTable, PRICE_LIST_ROW_AR } from "@/lib/ai/pointsAudience";
import { useAiToolsLive } from "./useAiToolsLive";

const LONG_ROW = 4;

export default function PointsAudienceTable() {
  const rows = pointsAudienceTable(useAiToolsLive());
  if (!rows) return null;
  return (
    <section dir="rtl" aria-labelledby="points-audience-title" className="mt-12">
      <h3 id="points-audience-title" className="mb-2 text-center font-brand text-lg font-bold text-ink">أين تُستعمل النقاط؟</h3>
      <p className="mb-4 text-center text-xs text-ink-muted dark:text-gray-400">
        الأدوات المفتوحة اليوم لكل نوع حساب وتكلفة كل تشغيل. لا تشحن رصيداً قبل أن تجد أداة تحتاجها في صف حسابك.
      </p>
      <div className="overflow-hidden rounded-2xl border border-slate-200/50 bg-white dark:border-white/10 dark:bg-dark-card">
        <table className="w-full text-right">
          <thead>
            <tr className="border-b border-slate-100 dark:border-white/10">
              <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-ink-faint">نوع الحساب</th>
              <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold text-ink-faint">الأدوات المفتوحة بالنقاط</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-b border-slate-50 align-top last:border-0 dark:border-white/5">
                <th scope="row" className="whitespace-nowrap px-4 py-3 text-[13px] font-bold text-ink">{row.label}</th>
                <td className="px-4 py-3 text-[12px] leading-6 text-ink-muted dark:text-gray-300">
                  {row.tools.length === 0
                    ? "لا توجد أداة مفتوحة بالنقاط الآن"
                    : row.tools.length > LONG_ROW
                      ? PRICE_LIST_ROW_AR
                      : row.tools.map((t) => <span key={t.id} className="block">{t.name}: {t.price}</span>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
