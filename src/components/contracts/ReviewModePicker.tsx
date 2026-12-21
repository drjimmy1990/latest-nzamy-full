import { REVIEW_CATEGORY_AR, REVIEW_MODE_AR, REVIEW_MODE_HINT_AR, type ReviewCategory, type ReviewScope } from "@/components/contracts/contractReviewRun";
import { REVIEW_CATEGORIES } from "@/lib/ai/tools";
import { REVIEW_FOCUS_MAX, REVIEW_MODES } from "@/lib/contracts/reviewStaging";

/** C2: the owner's first three modes, and the axes of «الفحص البؤري». */
export function ReviewModePicker({ scope, onChange, disabled, isDark }: { scope: ReviewScope; onChange: (scope: ReviewScope) => void; disabled: boolean; isDark: boolean }) {
  const card = isDark ? "bg-zinc-900 border border-white/[0.07] rounded-2xl" : "bg-white border border-zinc-200/70 rounded-2xl";
  const title = `text-[13px] font-bold ${isDark ? "text-zinc-100" : "text-zinc-900"}`;
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";
  const choice = (on: boolean) =>
    `cursor-pointer rounded-xl border px-3 py-2 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#C8A762] ${on
      ? isDark ? "border-[#C8A762]/60 bg-[#C8A762]/10 text-zinc-100" : "border-[#0B3D2E]/50 bg-[#0B3D2E]/5 text-zinc-900"
      : isDark ? "border-white/[0.07] text-zinc-300" : "border-zinc-200 text-zinc-700"}`;
  const toggle = (axis: ReviewCategory) => onChange({
    ...scope,
    focus: scope.focus.includes(axis) ? scope.focus.filter((f) => f !== axis) : [...scope.focus, axis],
  });

  return (
    <div className={`${card} space-y-4 p-5`}>
      <fieldset disabled={disabled}>
        <legend className={`mb-2 ${title}`}>نمط المراجعة</legend>
        <div className="grid gap-2 md:grid-cols-3">
          {REVIEW_MODES.map((mode) => (
            <label key={mode} className={choice(scope.mode === mode)}>
              <input type="radio" name="contract-review-mode" value={mode} checked={scope.mode === mode} onChange={() => onChange({ ...scope, mode })} className="sr-only" />
              <span className="block text-[12.5px] font-bold">{REVIEW_MODE_AR[mode]}</span>
              <span className={`block text-[11px] leading-relaxed ${muted}`}>{REVIEW_MODE_HINT_AR[mode]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {scope.mode === "focused" && (
        <fieldset disabled={disabled}>
          <legend className={`mb-2 ${title}`}>محاور الفحص (من واحد إلى أربعة)</legend>
          <div className="flex flex-wrap gap-2">
            {REVIEW_CATEGORIES.filter((c) => c !== "other").map((axis) => {
              const on = scope.focus.includes(axis);
              return (
                <label key={axis} className={`${choice(on)} text-[12px] font-semibold ${!on && scope.focus.length >= REVIEW_FOCUS_MAX ? "opacity-40" : ""}`}>
                  <input type="checkbox" checked={on} disabled={!on && scope.focus.length >= REVIEW_FOCUS_MAX} onChange={() => toggle(axis)} className="sr-only" />
                  {REVIEW_CATEGORY_AR[axis]}
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
    </div>
  );
}
