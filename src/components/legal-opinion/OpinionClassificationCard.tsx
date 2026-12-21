"use client";

/**
 * OpinionClassificationCard — «الرأي الفصل» classifies a study first (owner
 * 20 Dec 2026, his preview legal-opinion.html): the case type, the procedural
 * stage and the client's position, one choice each, and the focus line the
 * chosen position gives the study. Replaces «غرض الدراسة» and the separate
 * «مرحلة التقاضي» step. The lists live in opinionClassification.ts.
 */
import {
  OPINION_CASE_STAGES,
  OPINION_CASE_TYPES,
  OPINION_CLIENT_POSITIONS,
  OPINION_POSITION_FOCUS,
  type OpinionClassificationDraft,
  type OpinionClientPosition,
} from "@/lib/services/opinionClassification";

const GROUPS = [
  { key: "caseType", title: "نوع القضية", options: OPINION_CASE_TYPES },
  { key: "stage", title: "المرحلة الإجرائية", options: OPINION_CASE_STAGES },
  { key: "position", title: "موقف العميل", options: OPINION_CLIENT_POSITIONS },
] as const;

export default function OpinionClassificationCard({ value, onChange, isDark, card }: {
  value: OpinionClassificationDraft;
  onChange: (next: OpinionClassificationDraft) => void;
  isDark: boolean;
  card: string;
}) {
  const focus = value.position ? OPINION_POSITION_FOCUS[value.position as OpinionClientPosition] : undefined;
  const chip = (on: boolean) =>
    `rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${
      on
        ? isDark ? "border-[#C8A762]/50 bg-[#C8A762]/10 text-[#C8A762]" : "border-[#0B3D2E]/40 bg-[#0B3D2E]/5 text-[#0B3D2E]"
        : isDark ? "border-white/[0.08] text-zinc-400 hover:border-white/20" : "border-slate-200 text-slate-600 hover:border-slate-300"
    }`;

  return (
    <div className={`${card} p-4 space-y-4`}>
      <div>
        <p className={`text-[12px] font-bold ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>تصنيف الدراسة</p>
        <p className={`text-[11px] mt-0.5 ${isDark ? "text-zinc-500" : "text-slate-500"}`}>
          نوع القضية ومرحلتها وموقف العميل تغيّر محور الدراسة ومنهجها؛ اختر واحداً من كل سطر.
        </p>
      </div>
      {GROUPS.map((g) => (
        <fieldset key={g.key}>
          <legend className={`mb-2 text-[11px] font-bold ${isDark ? "text-zinc-400" : "text-slate-500"}`}>{g.title}</legend>
          <div className="flex flex-wrap gap-1.5">
            {g.options.map((opt) => {
              const on = value[g.key] === opt;
              return (
                <button key={opt} type="button" aria-pressed={on} onClick={() => onChange({ ...value, [g.key]: opt })} className={chip(on)}>
                  {opt}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
      {focus && (
        <p role="status" className={`rounded-xl px-3 py-2 text-[11px] leading-relaxed ${isDark ? "bg-[#C8A762]/[0.06] text-zinc-300" : "bg-[#0B3D2E]/[0.04] text-zinc-700"}`}>
          <span className="font-bold">محور التركيز: </span>{focus}
        </p>
      )}
    </div>
  );
}
