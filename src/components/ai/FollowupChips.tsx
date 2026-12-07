"use client";

/**
 * FollowupChips — batch l28 Track F: «أسئلة مقترحة», the two or three
 * questions the model suggested after an answer (output.followups), as chips.
 * A click hands the question to `onPick`, which FILLS the page's question box
 * for the reader to read, edit and send himself: a chip never sends anything
 * and never costs a point. The items are cleaned again here (followups.ts):
 * at most three short questions, no link, no marker.
 *
 * Used on /laws/research (ResearchTurnView). The advisor's quick and chat
 * modes take it the same way (see the l28-hf report).
 */
import { Lightbulb } from "@phosphor-icons/react";
import { cleanFollowups } from "@/lib/ai/followups";
import { FOLLOWUPS_LABEL_AR } from "@/lib/ai/runOutputBlocks";

export default function FollowupChips({
  items,
  onPick,
  isDark,
}: {
  /** The output's `followups` as stored (anything else draws nothing). */
  items: unknown;
  /** Fills the question box with this question (never sends it). */
  onPick: (question: string) => void;
  isDark: boolean;
}) {
  const list = cleanFollowups(items);
  if (list.length === 0) return null;
  return (
    <div data-followups="" className="space-y-1.5">
      <p className={`flex items-center gap-1.5 text-[11.5px] font-bold ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
        <Lightbulb size={13} weight="duotone" className="text-[#C8A762]" aria-hidden="true" />
        {FOLLOWUPS_LABEL_AR}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {list.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => onPick(q)}
            title="يُكتب في خانة السؤال لتراجعه ثم ترسله"
            className={`rounded-full border px-3 py-1.5 text-start text-[12px] leading-snug transition-transform motion-safe:active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${
              isDark
                ? "border-white/10 bg-white/[0.03] text-zinc-300 hover:border-[#C8A762]/50 hover:text-[#C8A762]"
                : "border-slate-200 bg-white text-slate-700 hover:border-[#0B3D2E]/40 hover:text-[#0B3D2E]"
            }`}
          >
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}
