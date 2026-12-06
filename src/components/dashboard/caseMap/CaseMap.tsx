"use client";

/**
 * CaseMap — ENH-15: «خريطة القضية» on the lawyer, firm and (l27, owner 6 Dec
 * 2026 section ٦) company case files — one component for all three; the old
 * hand-drawn canvas is deleted.
 *
 * `audience="company"` (the company case file): the same two views, saved to
 * the company's OWN map and quick board of the case (the routes pick that
 * store for a company account — src/lib/services/caseMapSide.ts), never the
 * lawyer's. The named boards and «استيراد من القضية» (with the law-card
 * suggestion that rides on it) are the lawyer's tools over the lawyer's data,
 * so the company bar shows neither.
 *
 * ONE bar: [«خريطة استراتيجية» | «لوحة سريعة»] [named boards — strategic
 * only] [the open view's own buttons, through CaseMapToolbarSlot] [full screen].
 *
 * ONE live view at a time: both views autosave and listen to the keyboard,
 * so the other one is unmounted (its unmount sends what is unsaved). Full
 * screen only changes this element's class — the open view is never mounted
 * a second time, so there is never a hidden copy to undo with it or to save
 * a stale board over the lawyer's work.
 */
import { useEffect, useState } from "react";
import { ArrowsIn, ArrowsOut, Graph } from "@phosphor-icons/react";
import CaseMapModeSwitch from "@/components/dashboard/caseBoard/CaseMapModeSwitch";
import type { CaseMapMode } from "@/components/dashboard/caseBoard/caseMapMode";
import CaseFreeBoard from "@/components/dashboard/caseBoard/CaseFreeBoard";
import CaseBoardSwitcher from "@/app/dashboard/business/kanban/CaseBoardSwitcher";
import { isEditableTarget } from "@/app/dashboard/business/kanban/_graph-history";
import StrategicMapCanvas from "./StrategicMapCanvas";
import { CaseMapToolbarProvider } from "./CaseMapToolbarSlot";

export default function CaseMap({
  caseId,
  caseTitle,
  isDark,
  mode,
  onModeChange,
  height = 580,
  audience = "office",
}: {
  caseId: string;
  caseTitle?: string;
  isDark: boolean;
  mode: CaseMapMode;
  onModeChange: (m: CaseMapMode) => void;
  height?: number;
  /** "office": the lawyer / firm case file (everything). "company": the company case file. */
  audience?: "office" | "company";
}) {
  const office = audience === "office";
  // null = the case's default board; a rename bumps the revision so the open board reloads.
  const [board, setBoard] = useState<string | null>(null);
  const [rev, setRev] = useState(0);
  const [full, setFull] = useState(false);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || isEditableTarget(document.activeElement as HTMLElement | null)) return;
      setFull(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  return (
    <div
      dir="rtl"
      className={
        full
          ? "fixed inset-0 z-[200] flex flex-col"
          : `flex flex-col overflow-hidden rounded-2xl border ${isDark ? "border-white/[0.06] bg-zinc-900/60" : "border-slate-100 bg-white shadow-[0_2px_12px_-4px_rgba(0,0,0,0.06)]"}`
      }
      style={full ? { background: isDark ? "#0f0f0f" : "#f8f8f8" } : { height }}
    >
      <div className={`flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2 ${isDark ? "border-white/[0.06] bg-zinc-900" : "border-slate-200 bg-white"}`}>
        {full && (
          <p className={`flex min-w-0 max-w-[18rem] items-center gap-1.5 truncate text-[13px] font-semibold ${isDark ? "text-zinc-300" : "text-slate-700"}`}>
            <Graph size={15} weight="duotone" className="shrink-0 text-royal" />
            <span className="truncate">خريطة القضية{caseTitle ? ` — ${caseTitle}` : ""}</span>
          </p>
        )}
        <CaseMapModeSwitch value={mode} onChange={onModeChange} isDark={isDark} />
        {mode === "strategic" && office && (
          <CaseBoardSwitcher caseId={caseId} value={board} onChange={setBoard} onRenamed={() => setRev((n) => n + 1)} isDark={isDark} />
        )}
        <div ref={setSlot} className="flex min-w-0 flex-1 flex-wrap items-center gap-2" />
        <button
          type="button"
          onClick={() => setFull((f) => !f)}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[12px] font-semibold transition-colors ${
            isDark ? "text-zinc-300 hover:bg-white/[0.06]" : "text-slate-600 hover:bg-slate-100"
          }`}
          title={full ? "خروج من ملء الشاشة (Esc)" : "ملء الشاشة"}
          aria-pressed={full}
        >
          {full ? <ArrowsIn size={14} /> : <ArrowsOut size={14} />}
          {full ? "خروج" : <span className="sr-only">ملء الشاشة</span>}
        </button>
      </div>
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0">
          <CaseMapToolbarProvider target={slot}>
            {mode === "quick" ? (
              <CaseFreeBoard caseId={caseId} isDark={isDark} />
            ) : (
              <StrategicMapCanvas key={`${board ?? "main"}:${rev}`} caseId={caseId} boardId={board} isDark={isDark} enableCaseImport={office} />
            )}
          </CaseMapToolbarProvider>
        </div>
      </div>
    </div>
  );
}
