"use client";

/**
 * «تعديلات المادة (N)» — l26, library item 2.7ب-3 (priority).
 *
 * The library writes an amendment it did NOT merge into the article's text
 * («صدر القرار … المتضمن …», newer than the text) in a `<details>` titled
 * «تعديلات المادة». Under «الإصدارات السابقة» a reader took it for OLD text.
 * The parser flags its cards (article_amendments.unmerged, 20261226_30) and
 * the reader shows them here, in their own fold:
 *   - whatever the article's status says (an unmerged change leaves it «سارية»);
 *   - the text is the amending instrument's own: shown as written, never
 *     compared with today's text (no «إظهار الفروق»);
 *   - for a non-subscriber the instrument and its date are withheld (the lock
 *     line), and the law API already took the number and date out of the
 *     description and the text (summaryForViewer, ٣١٩);
 *   - a search match inside opens it, like the history fold.
 */
import { useMemo } from "react";
import { NotePencil } from "@phosphor-icons/react";
import { Hl, useTextHasHighlight } from "@/components/search/MultiColorHighlight";
import type { PreviousVersionCard } from "./_previous-versions";
import { PreviousVersionText } from "./_word-diff";

export function UnmergedAmendmentsFold({ cards, isDark, isRTL = true }: { cards: ReadonlyArray<PreviousVersionCard>; isDark: boolean; isRTL?: boolean }) {
  const hay = useMemo(() => cards.map((v) => `${v.source}\n${v.date}\n${v.summary}\n${v.fullText}`).join("\n"), [cards]);
  const hasHit = useTextHasHighlight(hay);
  if (cards.length === 0) return null;
  return (
    <details
      open={hasHit}
      data-testid="unmerged-amendments"
      className={`my-3 rounded-xl border transition-all ${
        isDark ? "border-sky-900/35 bg-sky-950/10 text-sky-200" : "border-sky-100 bg-sky-50/50 text-sky-900"
      }`}
    >
      <summary className="px-4 py-2.5 cursor-pointer text-[12px] flex flex-wrap items-center gap-x-1.5 gap-y-1 select-none">
        <NotePencil size={12} className={isDark ? "text-sky-400" : "text-sky-700"} />
        <span className="font-black hover:underline">{isRTL ? `تعديلات المادة (${cards.length})` : `Amendments to the article (${cards.length})`}</span>
      </summary>
      <div className="px-4 pb-3 pt-2 border-t border-dashed border-sky-200/20 text-[12px] leading-relaxed space-y-2">
        <p className={`text-[11px] ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
          {isRTL ? "تعديل صدر ولم يُدمج في نص المادة المعروض أعلاه." : "An amendment issued but not merged into the text shown above."}
        </p>
        {cards.map((amend, i) => (
          <div key={i} className={`p-3 rounded-xl border ${isDark ? "border-sky-700/10 bg-sky-900/5" : "border-sky-200 bg-sky-50/60"}`}>
            {(amend.sourceLocked || amend.source || amend.date) && (
              <div className="flex gap-2 mb-1">
                {amend.sourceLocked ? (
                  <span className={`text-[10px] font-bold ${isDark ? "text-sky-400" : "text-sky-700"}`}>🔒 أداة التعديل وتاريخه متاحان للمشتركين</span>
                ) : (
                  <>
                    {amend.source && <span className={`text-[10px] font-bold ${isDark ? "text-sky-400" : "text-sky-700"}`}><Hl text={amend.source} /></span>}
                    {amend.date && <span className={`text-[10px] ${isDark ? "text-zinc-400" : "text-slate-400"}`}><Hl text={amend.date} /></span>}
                  </>
                )}
              </div>
            )}
            {amend.summary && <p className={`text-[11px] mb-2 ${isDark ? "text-zinc-500" : "text-slate-500"}`}><Hl text={amend.summary} /></p>}
            {amend.textMissing && <p className={`text-[11px] ${isDark ? "text-zinc-500" : "text-slate-500"}`}>{isRTL ? "نص غير متوفر" : "Text not available"}</p>}
            {/* The instrument's own text, newer than the article's: no diff against today's text. */}
            {amend.fullText && (
              <PreviousVersionText oldText={amend.fullText} currentText={null} isDark={isDark} isRTL={isRTL} />
            )}
          </div>
        ))}
      </div>
    </details>
  );
}
