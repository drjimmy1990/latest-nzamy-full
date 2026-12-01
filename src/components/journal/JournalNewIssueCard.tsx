"use client";

/**
 * JournalNewIssueCard — «العدد الجديد» on /laws beside the in-force countdown
 * (batch l21-journal; delivery 30 Nov §1.5). Nothing at all unless the
 * journal switch is on AND an approved issue exists (GET
 * /api/v1/journal/status) — no «قريباً» card, no empty shell.
 */
import Link from "next/link";
import { Newspaper } from "@phosphor-icons/react";
import { useJournalStatus } from "@/lib/journal/useJournalStatus";
import { periodLabelAr } from "@/lib/journal/journal";

export default function JournalNewIssueCard({ isDark }: { isDark: boolean }) {
  const { enabled, latest } = useJournalStatus();
  if (!enabled || !latest) return null;
  return (
    <section
      aria-label="العدد الجديد من المجلة التشريعية"
      className={`overflow-hidden rounded-2xl border ${isDark ? "border-white/10 bg-[#161B22]" : "border-slate-200 bg-white shadow-sm"}`}
    >
      <div className="flex items-center gap-2 bg-[#0B3D2E] px-4 py-2 text-sm font-bold text-white">
        <Newspaper size={18} weight="duotone" className="text-[#C8A762]" />
        العدد الجديد
      </div>
      <div className="flex gap-3 p-4">
        {latest.coverPath && (
          // eslint-disable-next-line @next/next/no-img-element -- a hosted /journal/ file, already sized
          <img
            src={latest.coverPath}
            alt=""
            width={62}
            height={88}
            loading="lazy"
            className={`h-[88px] w-[62px] flex-shrink-0 rounded-md border object-cover ${isDark ? "border-white/10" : "border-slate-200"}`}
          />
        )}
        <div className="min-w-0">
          <p className={`text-sm font-bold leading-relaxed ${isDark ? "text-white" : "text-slate-900"}`}>{latest.title}</p>
          <p className={`mt-0.5 text-xs ${isDark ? "text-slate-400" : "text-slate-500"}`}>{periodLabelAr(latest.periodMonth)}</p>
          <Link href="/journal" className={`mt-2 inline-block text-sm font-bold underline ${isDark ? "text-[#d9bd80]" : "text-[#7D5F1C]"}`}>
            اقرأ العدد
          </Link>
        </div>
      </div>
    </section>
  );
}
