"use client";
/**
 * LAWYER30 at a glance, at the top of /dashboard/admin/offers (owner package
 * 2026-12-07 §١ item 7): how many lawyers activated the code, how many passes
 * are running, and where the code and the welcome offer stand. Read-only:
 * the code is the campaign's (public.verified_library_trial_campaign), so this
 * card never creates a coupon. GET /api/v1/admin/campaigns/lawyer30.
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowClockwise, Scales } from "@phosphor-icons/react";
import { toArabicDigits } from "@/lib/services/arabicCount";
import type { Lawyer30PhaseView, Lawyer30Stats } from "@/lib/campaigns/lawyer30Admin";

interface Lawyer30Reply {
  configured: boolean;
  couponCode: string | null;
  trialDays: number | null;
  phase: Lawyer30PhaseView;
  stats: Lawyer30Stats;
  testFilterComplete: boolean;
  /** Pages the viewer's role may open (the route decides). */
  links: { memoUsage: boolean; libraryPasses: boolean };
}

const card = "rounded-2xl border border-white/[0.06] bg-zinc-900/60";
const n = (v: number) => toArabicDigits(v);

export default function Lawyer30Card() {
  const [data, setData] = useState<Lawyer30Reply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/v1/admin/campaigns/lawyer30", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok || !body.stats) {
        setError(body.error ?? "تعذّر تحميل بيانات LAWYER30");
        return;
      }
      setData(body as Lawyer30Reply);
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

  const stats = data?.stats;
  const phase = data?.phase;
  const tiles: [string, number][] = stats
    ? [
        ["فعّلوا الكود", stats.activated],
        ["اشتراكهم المجاني سارٍ", stats.activeNow],
        ["انتهت مدته", stats.ended],
        ["أُلغي من الإدارة", stats.revoked],
        ["آخر ٢٤ ساعة", stats.last24h],
        ["آخر ٧ أيام", stats.last7d],
      ]
    : [];

  return (
    <section className={`${card} space-y-4 p-4`} aria-labelledby="lawyer30-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="lawyer30-title" className="flex items-center gap-2 text-[15px] font-bold text-white">
          <Scales size={18} weight="duotone" className="text-[#C8A762]" /> حملة LAWYER30 (الشهر المجاني للمحامين)
        </h2>
        <button type="button" onClick={() => void load()} className="flex items-center gap-1 rounded-lg border border-white/10 px-3 py-1.5 text-[12px] text-zinc-300 hover:bg-white/5">
          <ArrowClockwise size={13} /> تحديث
        </button>
      </div>
      <p className="text-[12px] text-zinc-400">
        الكود تابع للحملة نفسها ولا يُنشأ له كوبون في قائمة العروض أو الكوبونات؛ يكفي متابعته من هنا.
      </p>
      {error ? <p role="alert" className="rounded-xl bg-red-950 p-3 text-[13px] text-red-200">{error}</p> : null}
      {loading && !data ? <p className="text-[13px] text-zinc-400">جارٍ التحميل…</p> : null}
      {phase && stats ? (
        <>
          <div className="space-y-1 text-[13px]">
            <p className={phase.codeOpen ? "text-emerald-300" : "text-zinc-300"}>{phase.codeAr}</p>
            <p className="text-zinc-300">{phase.stageAr}</p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {tiles.map(([label, value]) => (
              <div key={label} className="rounded-xl border border-white/[0.06] bg-zinc-950/50 p-3">
                <p className="text-[11px] text-zinc-400">{label}</p>
                <p className="mt-1 text-lg font-bold text-white">{n(value)}</p>
              </div>
            ))}
          </div>
          <ul className="space-y-1 text-[12px] text-zinc-400">
            <li>
              أخذوا العرض حسب المرحلة: مجاناً بالكود {n(stats.claimedFree)}، وبالمرحلة المدفوعة الأولى {n(stats.claimsByStage.paid150)}، وبالثانية {n(stats.claimsByStage.paid300)}.
            </li>
            <li>حصلوا على النقاط البديلة (لأن أسئلتهم المجانية المتبقية أقل من خمسة): {n(stats.withFallbackPoints)}.</li>
            <li>
              {data.testFilterComplete
                ? `حسابات الاختبار مستبعدة من الأرقام (${n(stats.testExcluded)} تفعيل).`
                : "تعذّرت قراءة قائمة حسابات الاختبار الآن، فقد تشمل الأرقام بعضها."}
            </li>
          </ul>
          {data.links.memoUsage || data.links.libraryPasses ? (
            <div className="flex flex-wrap gap-3 text-[12px]">
              {data.links.memoUsage ? (
                <Link href="/dashboard/admin/memo-usage" className="text-[#C8A762] underline">
                  استهلاك المذكرة المجانية
                </Link>
              ) : null}
              {data.links.libraryPasses ? (
                <Link href="/dashboard/admin/library-subscriptions" className="text-[#C8A762] underline">
                  اشتراكات المكتبة
                </Link>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
