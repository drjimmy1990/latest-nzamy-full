import { CheckCircle } from "@phosphor-icons/react";

/** C2: the five steps of the owner's review (contracts.html), in his words and order. */
export const CONTRACT_REVIEW_STEPS = ["بيانات العقد", "خريطة المراجع", "القواعد الآمرة", "البنود", "التقرير"] as const;

export function ContractStageBar({ at, note, isDark }: { at: 0 | 1 | 2 | 3 | 4; note?: string; isDark: boolean }) {
  return (
    <nav aria-label="مراحل مراجعة العقد" className={`rounded-2xl border p-3 print:hidden ${isDark ? "border-white/[0.06] bg-zinc-900" : "border-zinc-200/70 bg-white"}`}>
      <ol className="flex flex-wrap items-center gap-1">
        {CONTRACT_REVIEW_STEPS.map((label, n) => (
          <li
            key={label}
            aria-current={n === at ? "step" : undefined}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
              n === at
                ? isDark ? "bg-[#C8A762]/15 text-[#C8A762]" : "bg-[#0B3D2E]/10 text-[#0B3D2E]"
                : n < at
                  ? isDark ? "text-emerald-300" : "text-emerald-700"
                  : isDark ? "text-zinc-400" : "text-zinc-500"
            }`}
          >
            {n < at && <CheckCircle size={12} weight="fill" aria-hidden="true" />}
            {label}
          </li>
        ))}
      </ol>
      {note && <p role="status" className={`mt-2 text-[11.5px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>{note}</p>}
    </nav>
  );
}
