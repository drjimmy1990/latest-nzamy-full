"use client";

/**
 * StrategicMapToolbar — ENH-15: the ONE bar of the strategic case map.
 * Order: «+ بطاقة ▾» · «استيراد من القضية» · «⚡ اقترح سنداً نظامياً» ·
 * «ترتيب» · ↶ ↷ · − + «ملء» · «وسيلة الإيضاح».
 * A button that does not apply here is not shown (never a dead, disabled
 * button): import only on the lawyer / firm case files, the AI card only for
 * the accounts that may use the lawyer tools.
 *
 * It draws buttons only; every action is the canvas's.
 */
import { useRef, useState } from "react";
import Link from "next/link";
import { useStore } from "@xyflow/react";
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  CaretDown,
  CircleNotch,
  CornersOut,
  DownloadSimple,
  Lightning,
  MagicWand,
  Minus,
  Palette,
  Plus,
} from "@phosphor-icons/react";
import { EDGE_CONFIG, TYPE_CONFIG, type EdgeType, type NodeType } from "@/app/dashboard/business/kanban/_graph-model";
import { CANVAS_CARD_TOPUP_HREF } from "@/app/dashboard/business/kanban/_graph-ai-card";
import { aiToolPriceText } from "@/lib/ai/toolPointsDisplay";
import { toArabicDigits } from "@/lib/services/arabicCount";
import { EDGE_TYPE_LABELS } from "./caseMapModel";
import { PaneMenu } from "./CaseMapMenus";

export interface StrategicMapToolbarProps {
  isDark: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onAddCard: (kind: NodeType) => void;
  onImport?: () => void;
  onSuggest?: () => void;
  aiBusy: boolean;
  aiNote: string | null;
  aiTopup: boolean;
  selectedCount: number;
  onArrange: () => void;
  canArrange: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  onZoomReset: () => void;
  legendOpen: boolean;
  onToggleLegend: () => void;
}

/**
 * The zoom as a percentage; a click goes back to 100% (the old canvas's chip,
 * «إعادة التكبير لـ 100٪»). Reads only the zoom from the store, so panning
 * re-renders this chip and nothing else.
 */
function ZoomResetChip({ isDark, onReset }: { isDark: boolean; onReset: () => void }) {
  const zoom = useStore((s) => s.transform[2]);
  return (
    <button
      type="button"
      onClick={onReset}
      title="إعادة التكبير لـ 100٪"
      aria-label={`التكبير ${toArabicDigits(Math.round(zoom * 100))}٪ — إعادة التكبير لـ 100٪`}
      className={`rounded-lg px-2 py-1 font-mono text-[10px] font-bold transition-colors ${isDark ? "bg-white/[0.04] text-zinc-400 hover:text-zinc-200" : "bg-zinc-100 text-zinc-500 hover:text-zinc-700"}`}
    >
      {toArabicDigits(Math.round(zoom * 100))}٪
    </button>
  );
}

export default function StrategicMapToolbar(p: StrategicMapToolbarProps) {
  const { isDark } = p;
  const addRef = useRef<HTMLButtonElement>(null);
  const [addAt, setAddAt] = useState<{ x: number; y: number } | null>(null);
  const btn = `inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[12px] font-bold transition-colors disabled:opacity-40 ${
    isDark ? "border-white/10 text-zinc-300 hover:bg-white/[0.06]" : "border-zinc-200 text-zinc-600 hover:bg-zinc-100"
  }`;
  const icon = `inline-flex h-8 w-8 items-center justify-center rounded-xl border transition-colors disabled:opacity-30 ${
    isDark ? "border-white/10 text-zinc-300 hover:bg-white/[0.06]" : "border-zinc-200 text-zinc-600 hover:bg-zinc-100"
  }`;
  const sep = <span className={`mx-0.5 w-px self-stretch ${isDark ? "bg-white/10" : "bg-zinc-200"}`} />;

  return (
    <div dir="rtl" className="flex flex-wrap items-center gap-1.5">
      <button
        ref={addRef}
        type="button"
        className={`inline-flex items-center gap-1 rounded-xl bg-[#C8A762] px-2.5 py-1.5 text-[12px] font-bold text-zinc-950 hover:brightness-105`}
        aria-haspopup="menu"
        aria-expanded={addAt !== null}
        onClick={() => {
          const r = addRef.current?.getBoundingClientRect();
          setAddAt(r ? { x: r.left, y: r.bottom + 4 } : { x: 16, y: 16 });
        }}
      >
        <Plus size={13} weight="bold" /> بطاقة <CaretDown size={11} />
      </button>
      {addAt && (
        <PaneMenu
          at={addAt}
          isDark={isDark}
          onClose={() => setAddAt(null)}
          onAdd={(kind) => {
            p.onAddCard(kind);
            setAddAt(null);
          }}
        />
      )}

      {p.onImport && (
        <button type="button" className={btn} onClick={p.onImport} title="أضف جلسات القضية ومراحلها ومستنداتها وأطرافها بطاقات">
          <DownloadSimple size={14} /> استيراد من القضية
        </button>
      )}

      {p.onSuggest && (
        <button
          type="button"
          onClick={p.onSuggest}
          disabled={p.aiBusy}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[12px] font-bold transition-colors disabled:opacity-40 ${
            isDark ? "border-[#C8A762]/30 text-[#C8A762] hover:bg-[#C8A762]/10" : "border-[#C8A762]/50 text-amber-700 hover:bg-amber-50"
          }`}
          title={
            p.selectedCount > 0
              ? `يبحث في مكتبة الأنظمة عن مواد تتصل بالبطاقات المختارة ويضيفها بطاقات (${aiToolPriceText("canvas-card", "ar")})`
              : "اختر بطاقة أو أكثر أولاً"
          }
        >
          {p.aiBusy ? <CircleNotch size={13} className="animate-spin" /> : <Lightning size={13} weight="fill" />}
          {p.aiBusy ? "جارٍ البحث..." : "اقترح سنداً نظامياً"}
        </button>
      )}
      {/* Mounted from the first render, out of the layout while empty: the first note is read. */}
      <span
        role="status"
        className={p.aiNote ? `max-w-[260px] truncate text-[11px] ${isDark ? "text-zinc-400" : "text-zinc-500"}` : "sr-only"}
        title={p.aiNote ?? undefined}
      >
        {p.aiNote}
      </span>
      {p.aiTopup && (
        <Link href={CANVAS_CARD_TOPUP_HREF} className={`text-[11px] font-bold underline ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>
          اشحن رصيدك
        </Link>
      )}

      {sep}
      <button type="button" className={btn} onClick={p.onArrange} disabled={!p.canArrange} title="رتّب البطاقات حسب الأسهم بينها (يمكن التراجع بخطوة واحدة)">
        <MagicWand size={14} /> ترتيب
      </button>
      <button type="button" className={icon} onClick={p.onUndo} disabled={!p.canUndo} title="تراجع (Ctrl+Z)" aria-label="تراجع">
        <ArrowCounterClockwise size={15} />
      </button>
      <button type="button" className={icon} onClick={p.onRedo} disabled={!p.canRedo} title="إعادة (Ctrl+Y)" aria-label="إعادة">
        <ArrowClockwise size={15} />
      </button>

      {sep}
      <button type="button" className={icon} onClick={p.onZoomOut} title="تصغير" aria-label="تصغير">
        <Minus size={15} />
      </button>
      <button type="button" className={icon} onClick={p.onZoomIn} title="تكبير" aria-label="تكبير">
        <Plus size={15} />
      </button>
      <button type="button" className={btn} onClick={p.onFit} title="اعرض كل البطاقات">
        <CornersOut size={14} /> ملء
      </button>
      <ZoomResetChip isDark={isDark} onReset={p.onZoomReset} />

      {sep}
      <button
        type="button"
        onClick={p.onToggleLegend}
        aria-pressed={p.legendOpen}
        className={`${btn} ${p.legendOpen ? (isDark ? "!border-[#C8A762]/40 bg-[#C8A762]/10 !text-[#C8A762]" : "!border-[#C8A762]/50 bg-amber-50 !text-amber-700") : ""}`}
        title="دليل أنواع البطاقات والأسهم"
      >
        <Palette size={14} /> وسيلة الإيضاح
      </button>
    </div>
  );
}

/** «وسيلة الإيضاح»: what each kind of card and each arrow style means. */
export function StrategicMapLegend({ isDark, selectedCount }: { isDark: boolean; selectedCount: number }) {
  const heading = `mb-2 text-[10px] font-bold ${isDark ? "text-zinc-500" : "text-zinc-400"}`;
  const text = `text-[11px] ${isDark ? "text-zinc-300" : "text-zinc-600"}`;
  return (
    <div
      dir="rtl"
      className={`absolute bottom-4 start-4 z-20 w-56 rounded-2xl border p-3 shadow-lg ${isDark ? "border-white/[0.08] bg-zinc-900/95" : "border-zinc-200 bg-white/95"}`}
    >
      <p className={heading}>أنواع البطاقات</p>
      <div className="mb-3 space-y-1">
        {(Object.keys(TYPE_CONFIG) as NodeType[]).map((t) => {
          const c = TYPE_CONFIG[t];
          const Icon = c.icon;
          return (
            <div key={t} className="flex items-center gap-2">
              <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${c.bg}`}>
                <Icon size={11} weight="duotone" className={c.text} />
              </span>
              <span className={text}>{c.label}</span>
            </div>
          );
        })}
      </div>
      <p className={heading}>أنواع الأسهم</p>
      <div className="space-y-1.5">
        {(Object.keys(EDGE_CONFIG) as EdgeType[]).map((t) => (
          <div key={t} className="flex items-center gap-2">
            <svg width="28" height="6" className="shrink-0" aria-hidden>
              <line x1="0" y1="3" x2="28" y2="3" stroke={EDGE_CONFIG[t].color} strokeWidth="2" strokeDasharray={EDGE_CONFIG[t].dash || undefined} />
            </svg>
            <span className={text}>{EDGE_TYPE_LABELS[t]}</span>
          </div>
        ))}
      </div>
      <p className={`mt-3 text-[10px] leading-relaxed ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>
        زر الفأرة الأيمن على المساحة يضيف بطاقة، والسحب من نقطة على حافة بطاقة يربطها بأخرى.
        {selectedCount > 1 ? ` ${toArabicDigits(selectedCount)} بطاقات محددة — Ctrl+G يجمعها.` : ""}
      </p>
    </div>
  );
}
