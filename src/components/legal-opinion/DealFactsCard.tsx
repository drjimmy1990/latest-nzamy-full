"use client";

/**
 * DealFactsCard — «بيانات الصفقة» (OP-4; owner's prompt BIZ-02): the deal's structure, the filters that
 * decide which Saudi approvals are looked at, and the data room, so that what was not shown is said.
 * The lists live in dueDiligenceDeal.ts.
 */
import { DEAL_CHOICES, DEAL_TEXT_MAX, DEAL_TEXTS, type DealFacts } from "@/lib/services/dueDiligenceDeal";

export default function DealFactsCard({ value, onChange, required, isDark, card }: {
  value: DealFacts;
  onChange: (next: DealFacts) => void;
  /** The automatic memo needs every row; the team's order does not. */
  required: boolean;
  isDark: boolean;
  card: string;
}) {
  const chip = (on: boolean) =>
    `rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${
      on
        ? isDark ? "border-red-500/40 bg-red-900/15 text-red-400" : "border-red-300 bg-red-50 text-red-700"
        : isDark ? "border-white/[0.08] text-zinc-400 hover:border-white/20" : "border-slate-200 text-slate-600 hover:border-slate-300"
    }`;
  const label = `mb-2 block text-[11px] font-bold ${isDark ? "text-zinc-400" : "text-slate-500"}`;

  return (
    <div className={`${card} p-4 space-y-4`}>
      <div>
        <p className={`text-[12px] font-bold ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>بيانات الصفقة{required ? "" : " (اختيارية)"}</p>
        <p className={`text-[11px] mt-0.5 leading-relaxed ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
          تحدد الموافقات التي يبحث عنها الفحص، وما يُقال إنه لم يُفحص.{required ? " اختر واحداً من كل سطر لتكتب المنصة المذكرة." : ""}
        </p>
      </div>
      {DEAL_CHOICES.map((c) => (
        <fieldset key={c.key}>
          <legend className={label}>{c.title}</legend>
          <div className="flex flex-wrap gap-1.5">
            {c.options.map((opt) => {
              const on = value[c.key] === opt;
              return (
                // A second press takes the answer back: the team's order does not need one.
                <button key={opt} type="button" aria-pressed={on} onClick={() => onChange({ ...value, [c.key]: on ? "" : opt })} className={chip(on)}>
                  {opt}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {DEAL_TEXTS.map((t) => (
          <label key={t.key} className="block">
            <span className={label}>{t.title} (اختياري)</span>
            <input type="text" value={value[t.key]} maxLength={DEAL_TEXT_MAX} placeholder={t.placeholder}
              onChange={(e) => onChange({ ...value, [t.key]: e.target.value })}
              className={`w-full rounded-xl border px-3.5 py-2.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${
                isDark ? "border-white/[0.07] bg-zinc-800/50 text-zinc-200 placeholder:text-zinc-500" : "border-slate-200 bg-slate-50 text-zinc-800 placeholder:text-zinc-500"}`} />
          </label>
        ))}
      </div>
    </div>
  );
}
