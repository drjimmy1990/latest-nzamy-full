"use client";

import { CheckCircle } from "@phosphor-icons/react";
import { RESEARCH_REFS_MAX } from "@/lib/ai/legalResearch";
import type { OutputType, SearchDepth } from "../_types";
import type { AGENTS_DEEP } from "../_constants";

interface SettingsStepProps {
  isDark: boolean;
  card: string;
  selectedType: OutputType | "";
  agents: typeof AGENTS_DEEP;
  searchDepth: SearchDepth;
  setSearchDepth: (d: SearchDepth) => void;
  memoStructure: { facts: boolean; legal: boolean; recommendation: boolean; attachments: boolean };
  setMemoStructure: (fn: (prev: { facts: boolean; legal: boolean; recommendation: boolean; attachments: boolean }) => { facts: boolean; legal: boolean; recommendation: boolean; attachments: boolean }) => void;
  memoDetailLevel: "brief" | "detailed" | "comprehensive";
  setMemoDetailLevel: (l: "brief" | "detailed" | "comprehensive") => void;
  researchSources: { nzamy: boolean; laws: boolean; judgments: boolean; decrees: boolean };
  setResearchSources: (fn: (prev: { nzamy: boolean; laws: boolean; judgments: boolean; decrees: boolean }) => { nzamy: boolean; laws: boolean; judgments: boolean; decrees: boolean }) => void;
  researchLimit: "5" | "10" | "unlimited";
  setResearchLimit: (l: "5" | "10" | "unlimited") => void;
  /** OP-2: this account may run the automatic search, so the step says what the choices mean there. */
  researchAutomatic?: boolean;
  /** OP-3: the account may run the automatic study; the depth is the team order's alone. */
  studyAutomatic?: boolean;
}

export function SettingsStep({
  isDark, card, selectedType, agents,
  searchDepth, setSearchDepth,
  memoStructure, setMemoStructure,
  memoDetailLevel, setMemoDetailLevel,
  researchSources, setResearchSources,
  researchLimit, setResearchLimit, researchAutomatic = false, studyAutomatic = false,
}: SettingsStepProps) {
  return (
    <div className="space-y-4">
      {/* Depth - shown for study/memo */}
      {(selectedType === "study" || selectedType === "legal-memo") && (
        <div className={`${card} p-4`}>
          <p className={`text-[10px] font-black uppercase tracking-wider mb-3 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>عمق البحث</p>
          {/* time/agents estimates removed (Task C4 fix pass) — "~١ دقيقة ·
              ٢ وكلاء" etc. asserted an automated turnaround and agent count
              the system doesn't run or enforce; the depth choice itself
              (quick/deep/comprehensive → how many sources to draw on) is
              genuine and still reaches intake.settings.searchDepth. */}
          <div className="grid grid-cols-3 gap-2">
            {([
              { key: "quick" as SearchDepth, label: "سريع", desc: "نظامي DB فقط" },
              { key: "deep" as SearchDepth, label: "عميق", desc: "متعدد المصادر" },
              { key: "comprehensive" as SearchDepth, label: "شامل", desc: "كل المصادر + تحليل" },
            ] as const).map(d => (
              <button key={d.key} onClick={() => setSearchDepth(d.key)}
                className={`rounded-xl border p-3 text-center transition-all ${searchDepth === d.key
                  ? "border-[#0B3D2E]/40 bg-[#0B3D2E]/10"
                  : isDark ? "border-white/[0.06] hover:border-white/[0.10]" : "border-slate-200 hover:border-slate-300"
                }`}>
                <p className={`text-[12px] font-bold ${searchDepth === d.key ? "text-[#0B3D2E] dark:text-emerald-400" : isDark ? "text-zinc-300" : "text-slate-700"}`}>{d.label}</p>
                <p className={`text-[10px] mt-0.5 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>{d.desc}</p>
              </button>
            ))}
          </div>
          {selectedType === "study" && studyAutomatic && (
            <p className={`mt-2 text-[11px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
              هذا الاختيار لطلب الفريق. الدراسة الآلية تبحث في مكتبة نظامي وتقرأ مرفقاتك في كل حال.
            </p>
          )}
        </div>
      )}

      {/* OP-1 (owner 20 Dec 2026): the study's stage is chosen on its classification card (ContextStudy). */}

      {/* Memo-specific: Structure checkboxes */}
      {selectedType === "legal-memo" && (
        <div className={`${card} p-4`}>
          <p className={`text-[10px] font-black uppercase tracking-wider mb-3 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>هيكل المذكرة</p>
          <div className="grid grid-cols-2 gap-2">
            {([
              { key: "facts" as const,           label: "الوقائع" },
              { key: "legal" as const,           label: "الأساس النظامي" },
              { key: "recommendation" as const,  label: "التوصية" },
              { key: "attachments" as const,     label: "الملاحق" },
            ]).map(({ key, label }) => {
              const active = memoStructure[key];
              return (
                <button key={key} onClick={() => setMemoStructure(prev => ({ ...prev, [key]: !prev[key] }))}
                  className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-[12px] transition-all ${
                    active
                      ? isDark ? "border-emerald-700/30 bg-emerald-900/10 text-emerald-400" : "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : isDark ? "border-white/[0.07] text-zinc-400 hover:border-white/[0.12]" : "border-slate-200 text-slate-500 hover:border-slate-300"
                  }`}>
                  <CheckCircle size={13} weight={active ? "fill" : "regular"} className={active ? "text-emerald-500" : isDark ? "text-zinc-600" : "text-slate-400"} />
                  {label}
                </button>
              );
            })}
          </div>
          <div className="mt-3">
            <p className={`text-[10px] font-black uppercase tracking-wider mb-2 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>درجة التفصيل</p>
            <div className="flex gap-2">
              {([
                { key: "brief" as const,         label: "موجز" },
                { key: "detailed" as const,      label: "مفصّل" },
                { key: "comprehensive" as const, label: "شامل" },
              ]).map(({ key, label }) => (
                <button key={key} onClick={() => setMemoDetailLevel(key)}
                  className={`flex-1 py-2 rounded-xl border text-[12px] font-medium transition-all ${
                    memoDetailLevel === key
                      ? isDark ? "border-[#C8A762]/40 bg-[#C8A762]/10 text-[#C8A762]" : "border-[#C8A762]/50 bg-[#C8A762]/8 text-[#0B3D2E] font-semibold"
                      : isDark ? "border-white/[0.07] text-zinc-400 hover:border-[#C8A762]/20" : "border-slate-200 text-slate-500 hover:border-[#C8A762]/30"
                  }`}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Research-specific: Sources filter */}
      {selectedType === "research" && (
        <div className={`${card} p-4`}>
          <p className={`text-[10px] font-black uppercase tracking-wider mb-3 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>مصادر البحث</p>
          <div className="grid grid-cols-2 gap-2">
            {([
              { key: "nzamy" as const,    label: "قاعدة نظامي" },
              { key: "laws" as const,     label: "الأنظمة واللوائح" },
              { key: "judgments" as const, label: "الأحكام القضائية" },
              { key: "decrees" as const,  label: "المراسيم الملكية" },
            ]).map(({ key, label }) => {
              const active = researchSources[key];
              return (
                <button key={key} onClick={() => setResearchSources(prev => ({ ...prev, [key]: !prev[key] }))}
                  className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-[11px] transition-all ${
                    active
                      ? isDark ? "border-purple-700/30 bg-purple-900/10 text-purple-400" : "border-purple-200 bg-purple-50 text-purple-700"
                      : isDark ? "border-white/[0.07] text-zinc-400 hover:border-purple-500/20" : "border-slate-200 text-slate-500 hover:border-purple-200"
                  }`}>
                  <CheckCircle size={12} weight={active ? "fill" : "regular"} className={active ? "text-purple-500" : isDark ? "text-zinc-600" : "text-slate-400"} />
                  {label}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex gap-2 items-center">
            <p className={`text-[11px] font-semibold ${isDark ? "text-zinc-500" : "text-slate-500"}`}>حد النتائج:</p>
            {([
              { key: "5" as const,         label: "٥" },
              { key: "10" as const,        label: "١٠" },
              { key: "unlimited" as const, label: "غير محدود" },
            ]).map(({ key, label }) => (
              <button key={key} onClick={() => setResearchLimit(key)}
                className={`px-3 py-1.5 rounded-lg border text-[11px] font-medium transition-all ${
                  researchLimit === key
                    ? isDark ? "border-purple-500/40 bg-purple-900/15 text-purple-400" : "border-purple-300 bg-purple-50 text-purple-700"
                    : isDark ? "border-white/[0.07] text-zinc-400 hover:border-purple-500/20" : "border-slate-200 text-slate-500 hover:border-purple-200"
                }`}>{label}</button>
            ))}
          </div>
          {researchAutomatic && (
            <p className={`mt-2 text-[11px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
              في البحث الآلي: «قاعدة نظامي» تعني أقسام المكتبة كلها، و«غير محدود» تعني {RESEARCH_REFS_MAX.toLocaleString("ar-SA")} مرجعاً على الأكثر.
            </p>
          )}
        </div>
      )}

      {/* Agent preview — HIDDEN (Task C4): this card claimed a list of AI
          agents would process the request. Requests are now fulfilled
          manually by a human admin, not by a multi-agent AI pipeline, so the
          claim was no longer true. Kept (not deleted) for when real
          multi-agent processing lands — `agents` stays a required prop so
          this component's call sites don't need to change either way. */}
      {false && (
        <div className={`${card} p-4`}>
          <p className={`text-[10px] font-black uppercase tracking-wider mb-3 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>الوكلاء الذين سيعملون</p>
          <div className={`grid gap-2 ${agents.length <= 2 ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3"}`}>
            {agents.map((agent) => {
              const Icon = agent.icon;
              return (
                <div key={agent.key} className={`rounded-xl border p-2.5 flex items-center gap-2 ${agent.border} ${agent.bg}`}>
                  <Icon size={13} className={agent.color} />
                  <div className="min-w-0">
                    <p className={`text-[10px] font-bold truncate ${agent.color}`}>{agent.label}</p>
                    <p className={`text-[9px] truncate ${isDark ? "text-zinc-700" : "text-slate-400"}`}>{agent.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
