"use client";

/**
 * CaseMapModeSwitch — «خريطة استراتيجية» / «لوحة سريعة» inside «خريطة القضية»
 * (owner item ١٦, batch l24). Two toggle buttons (aria-pressed): each is a tab
 * stop and opens with Enter or Space. The caller mounts ONE view at a time —
 * both autosave and both listen to the keyboard.
 */
import { Graph, NotePencil } from "@phosphor-icons/react";
import { CASE_MAP_MODES, type CaseMapMode } from "./caseMapMode";

const ICONS: Record<CaseMapMode, React.ElementType> = { strategic: Graph, quick: NotePencil };

export default function CaseMapModeSwitch({
  value,
  onChange,
  isDark,
}: {
  value: CaseMapMode;
  onChange: (mode: CaseMapMode) => void;
  isDark: boolean;
}) {
  return (
    <div role="group" aria-label="طريقة عرض خريطة القضية" dir="rtl"
      className={`inline-flex items-center gap-0.5 rounded-xl p-0.5 ${isDark ? "bg-zinc-950/60 border border-white/[0.08]" : "bg-slate-100 border border-slate-200"}`}>
      {CASE_MAP_MODES.map((m) => {
        const Icon = ICONS[m.id];
        const on = m.id === value;
        return (
          <button key={m.id} type="button" aria-pressed={on} title={m.title}
            onClick={() => { if (!on) onChange(m.id); }}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-royal ${on
              ? isDark ? "bg-white/[0.10] text-white shadow-sm" : "bg-white text-slate-800 shadow-sm"
              : isDark ? "text-zinc-400 hover:text-white" : "text-slate-500 hover:text-slate-800"}`}>
            <Icon size={12} weight={on ? "duotone" : "regular"} aria-hidden="true" />
            {m.label}
          </button>
        );
      })}
    </div>
  );
}
