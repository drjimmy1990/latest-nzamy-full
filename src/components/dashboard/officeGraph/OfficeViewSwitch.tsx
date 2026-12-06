"use client";

/**
 * OfficeViewSwitch — ENH-15: «خريطة المكتب» / «مساحة التفكير الحر» on the office
 * map page. Two toggle buttons (aria-pressed), the same look as
 * CaseMapModeSwitch. The page mounts ONE view at a time.
 */
import { Lightbulb, TreeStructure } from "@phosphor-icons/react";
import type { OfficeView } from "./officeView";

const VIEWS: { id: OfficeView; label: string; title: string; icon: React.ElementType }[] = [
  { id: "map", label: "خريطة المكتب", title: "قضاياك وموكّلوك وما يرتبط بها، مرسومة تلقائياً", icon: TreeStructure },
  { id: "space", label: "مساحة التفكير الحر", title: "لوحتك الخاصة: بطاقات حرة وقضايا تربط بينها كما تريد", icon: Lightbulb },
];

export default function OfficeViewSwitch({
  value,
  onChange,
  isDark,
}: {
  value: OfficeView;
  onChange: (view: OfficeView) => void;
  isDark: boolean;
}) {
  return (
    <div role="group" aria-label="عرض صفحة خريطة المكتب" dir="rtl"
      className={`inline-flex items-center gap-0.5 rounded-xl p-0.5 ${isDark ? "bg-zinc-950/60 border border-white/[0.08]" : "bg-slate-100 border border-slate-200"}`}>
      {VIEWS.map((v) => {
        const Icon = v.icon;
        const on = v.id === value;
        return (
          <button key={v.id} type="button" aria-pressed={on} title={v.title}
            onClick={() => { if (!on) onChange(v.id); }}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-royal ${on
              ? isDark ? "bg-white/[0.10] text-white shadow-sm" : "bg-white text-slate-800 shadow-sm"
              : isDark ? "text-zinc-400 hover:text-white" : "text-slate-500 hover:text-slate-800"}`}>
            <Icon size={12} weight={on ? "duotone" : "regular"} aria-hidden="true" />
            {v.label}
          </button>
        );
      })}
    </div>
  );
}
