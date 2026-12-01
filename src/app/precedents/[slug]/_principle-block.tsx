"use client";

import { memo, useEffect, useMemo, useRef } from "react";
import { FileText, Copy, Check } from "@phosphor-icons/react";
import { DraftToggleIcon } from "@/components/draft/DraftToggleIcon";
import { JudicialPrincipleItem } from "@/app/laws/data";
import { cleanPrincipleText, principleParagraphs, principleReferenceLine } from "./_principle-text";
import { HighlightScope, Hl, useTextHasHighlight } from "@/components/search/MultiColorHighlight";
import { useNearViewport } from "@/hooks/useNearViewport";
import { principleLabel } from "./_principle-label";
import { LibraryLockedNote } from "@/components/library/LibrarySubscribeCard";
import { BasisAlertNote } from "./_basis-alert";
import type { BasisAlertLink } from "@/lib/library/basisAlertsImport";

/**
 * Principle text as paragraphs: no raw Markdown marks, and a ruling split on
 * its own sentence and line breaks instead of one block (_principle-text.ts).
 * Memoised: some fields run over 25k characters, and a block re-renders when
 * the active principle changes on scroll.
 *
 * Owner note ٠٦: each paragraph goes through <Hl>, which colours the search
 * of the nearest HighlightProvider (the reader's ?q=, or the in-document
 * panel's «الانتقال للموضع») and renders plain text when there is none.
 * <Hl> reads context, so the memo still re-renders when the search changes.
 *
 * BUG-LIB-01: the block colours its text only while it is near the viewport
 * (HighlightScope + useNearViewport); the page's legend counts every loaded
 * principle itself and steps block to block.
 */
const Paragraphs = memo(function Paragraphs({ text, className, number }: { text: string | null | undefined; className?: string; number?: string | number | null }) {
  // L9-d: `number` drops a first line that only repeats the principle's number.
  const paragraphs = useMemo(() => principleParagraphs(text, number), [text, number]);
  if (paragraphs.length === 0) return null;
  return (
    <div className="space-y-2">
      {paragraphs.map((para, i) => (
        <p key={i} className={className}><Hl text={para} /></p>
      ))}
    </div>
  );
});

/** The API marks an item past the free first N as locked: no text, no paragraphs, no details (register 14 item 13). */
type MaybeLocked = JudicialPrincipleItem & { locked?: boolean; lockedMessage?: string; basisAlerts?: BasisAlertLink[] };

const DEFAULT_LOCKED_MESSAGE = "نص هذا الحكم أو المبدأ لمشتركي المكتبة القانونية؛ اشترك لقراءته كاملاً.";

interface PrincipleBlockProps {
  p: JudicialPrincipleItem;
  isDark: boolean;
  isRTL: boolean;
  activePrincipleId: string;
  copiedPrincipleId: string;
  fontSize: "normal" | "large" | "xlarge";
  isReadingMode: boolean;
  handleCopyPrinciple: (p: JudicialPrincipleItem) => void;
  cartMap: Map<string, any>;
  addPrincipleToCart: (p: JudicialPrincipleItem) => void;
  removePrincipleFromCart: (id: string) => void;
  getReferenceForPrinciple: (p: JudicialPrincipleItem) => string;
  isReferenceText: (txt: string) => boolean;
  cleanTextOfRef: (text: string) => string;
  card: string;
  fontClass: string;
  /** Briefly true when a catalogue link (#<principle id>) brought the reader here. */
  isLinkTarget?: boolean;
}

export default function PrincipleBlock({
  p,
  isDark,
  isRTL,
  activePrincipleId,
  copiedPrincipleId,
  fontSize,
  isReadingMode,
  handleCopyPrinciple,
  cartMap,
  addPrincipleToCart,
  removePrincipleFromCart,
  getReferenceForPrinciple,
  isReferenceText,
  cleanTextOfRef,
  card,
  fontClass,
  isLinkTarget = false,
}: PrincipleBlockProps) {
  const isHighlighted = activePrincipleId === p.id;
  const cardRef = useRef<HTMLDivElement | null>(null);
  const nearViewport = useNearViewport(cardRef);
  const lock = p as MaybeLocked;
  const isLocked = lock.locked === true;
  // Cleaned once per principle, not on every render.
  const nonEmptyParas = useMemo(
    () => p.paragraphs?.filter(para => cleanPrincipleText(para.text) !== "") ?? [],
    [p],
  );
  const details = useMemo(() => ({
    ruling_basis: cleanPrincipleText(p.details?.ruling_basis),
    grounds: cleanPrincipleText(p.details?.['الحيثيات_والقرار']),
    facts: cleanPrincipleText(p.details?.facts),
    reasons: cleanPrincipleText(p.details?.reasons),
    ruling: cleanPrincipleText(p.details?.ruling),
  }), [p]);
  // Reference lines are recognised on the RAW text («**الجهة:**»); the marks
  // are removed only for display.
  const mainParas = nonEmptyParas.filter(para => !isReferenceText(para.text));
  const hasParas = mainParas.length > 0;
  const hasDetails = Object.values(details).some(Boolean);
  // Owner note ٠٦: a search term inside the collapsed «الوقائع والتسبيب
  // والمنطوق» opens it. Set on the element once when a match appears — not a
  // controlled `open` prop, which would re-apply on every scroll render and
  // stop the reader from closing it again.
  const detailsRef = useRef<HTMLDetailsElement | null>(null);
  const detailsHaveMatch = useTextHasHighlight(Object.values(details).filter(Boolean).join("\n"));
  useEffect(() => {
    if (detailsHaveMatch && detailsRef.current) detailsRef.current.open = true;
  }, [detailsHaveMatch]);

  return (
    <HighlightScope active={nearViewport}>
    <div
      ref={cardRef}
      id={p.id}
      // Clears the fixed navbar when the page scrolls a linked principle into view.
      style={{ scrollMarginTop: "calc(8rem + env(safe-area-inset-top, 0px))" }}
      className={`nzamy-reader-block ${card} p-6 md:p-8 transition-all duration-300 ${
        isLinkTarget
          ? `ring-4 ring-[#C8A762]/70 shadow-lg shadow-[#C8A762]/20`
          : isHighlighted ? "ring-1 ring-[#C8A762] shadow-md" : ""
      }`}
    >
      {/* Principle Card Metadata Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4 mb-6 border-slate-200 dark:border-white/[0.05]">
        <div className="flex items-center gap-2 text-xs font-black text-amber-600 dark:text-[#C8A762]">
          <FileText size={16} />
          <span><Hl text={principleLabel(p.number, isRTL, isRTL)} /></span>
          {p.decision_number && (
            <>
              <span className="w-1.5 h-1.5 rounded-full bg-[#C8A762]" />
              <span><Hl text={isRTL ? `قرار رقم (${p.decision_number})` : `Decision #${p.decision_number}`} /></span>
            </>
          )}
          <span className="w-1.5 h-1.5 rounded-full bg-[#C8A762]" />
          <span><Hl text={p.issuing_body} /></span>
          {p.session_date && (
            <span className="text-[10px] font-medium text-slate-400 dark:text-zinc-500 mr-2">
              (<Hl text={p.session_date} />)
            </span>
          )}
        </div>
        {!isReadingMode && (
          <div className="flex items-center gap-2 print:hidden">
            <button
              onClick={() => handleCopyPrinciple(p)}
              title={isRTL ? "نسخ المبدأ" : "Copy Principle"}
              className={`p-1.5 rounded-lg transition flex-shrink-0 ${
                isDark ? "hover:bg-white/[0.06] text-zinc-500" : "hover:bg-slate-100 text-slate-400"
              }`}
            >
              {copiedPrincipleId === p.id ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
            </button>
            <button
              onClick={() => {
                if (cartMap.has(p.id)) {
                  removePrincipleFromCart(p.id);
                } else {
                  addPrincipleToCart(p);
                }
              }}
              className={`p-1.5 rounded-lg border transition ${
                cartMap.has(p.id)
                  ? isDark ? "bg-emerald-900/25 text-emerald-400 border-emerald-500/20" : "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : isDark ? "bg-[#C8A762]/10 text-[#C8A762] border-[#C8A762]/20 hover:bg-[#C8A762]/20" : "bg-amber-50 text-amber-600 border-amber-200 hover:bg-amber-100"
              }`}
              title={cartMap.has(p.id) ? (isRTL ? "في المسودة — اضغط للإزالة" : "In the draft — remove") : (isRTL ? "أضف للمسودة" : "Add to Draft")}
              aria-pressed={cartMap.has(p.id)}
            >
              <DraftToggleIcon inDraft={cartMap.has(p.id)} size={12} />
            </button>
          </div>
        )}
      </div>

      {/* Body Content */}
      <div className={`${fontClass} space-y-4 text-justify font-sans leading-relaxed text-slate-700 dark:text-zinc-300`}>
        {hasParas ? (
          mainParas.map((para, idx) => {
            return (
              <div
                key={idx}
                id={`para-${p.id}-${para.letter}`}
                className="p-2.5 rounded-xl border border-transparent transition-all duration-300"
              >
                {para.letter && (
                  <span className="font-bold text-[#C8A762] dark:text-[#C8A762] text-[11px] block mb-1">
                    {para.letter}ـ
                  </span>
                )}
                <Paragraphs text={para.text} number={p.number} />
              </div>
            );
          })
        ) : (
          <Paragraphs text={cleanTextOfRef(p.text)} number={p.number} />
        )}
      </div>

      {/* Paywall: the text above is cut short for this viewer — say so, as the book reader does. */}
      {/* Owner item 2.4 (l8): a real «اشترك في المكتبة» button, not a static note. */}
      {isLocked && (
        <LibraryLockedNote className="mt-4" message={lock.lockedMessage?.trim() || DEFAULT_LOCKED_MESSAGE} />
      )}

      {/* l21 (delivery 30-Nov §2.2): «تغيّر السند النظامي بعد صدور الحكم» + the instrument. Unlocked items only. */}
      {!isLocked && <BasisAlertNote alerts={lock.basisAlerts} />}

      {/* Reference Citation Footer */}
      {(() => {
        const rawRef = getReferenceForPrinciple(p);
        if (!rawRef) return null;
        // The same line the legend counts (principleHighlightTexts, M-4).
        const cleanRef = principleReferenceLine(rawRef);
        if (!cleanRef) return null;
        return (
          <div className="mt-4 pt-3 border-t border-dashed border-slate-100 dark:border-white/[0.05]">
            <p className="text-[10px] text-slate-400 dark:text-zinc-500 leading-relaxed">
              <span className="font-bold text-amber-600 dark:text-[#C8A762]">{isRTL ? "المرجع: " : "Reference: "}</span>
              <Hl text={cleanRef} />
            </p>
          </div>
        );
      })()}

      {/* Extra fields collapsibles */}
      {hasDetails && (
        <div className="mt-6 pt-4 border-t border-slate-200 dark:border-white/[0.05] space-y-2 print:hidden">
          <details ref={detailsRef} className="group border border-slate-200 dark:border-white/5 rounded-2xl overflow-hidden transition-all duration-300">
            <summary className="list-none flex items-center justify-between p-4 cursor-pointer font-bold text-xs bg-slate-50/50 dark:bg-zinc-800/20 hover:bg-slate-100 dark:hover:bg-zinc-800/40 transition">
              <span>🔍 {isRTL ? "وقائع القضية والتسبيب والمنطوق" : "Case Facts, Reasons & Ruling"}</span>
              <span className="transition group-open:rotate-180">🔽</span>
            </summary>
            <div className="border-t border-slate-200 dark:border-white/5 divide-y divide-slate-100 dark:divide-white/5">
              {details.ruling_basis && (
                <div className="p-4">
                  <p className={`text-[9px] font-black uppercase tracking-wider mb-2 flex items-center gap-1.5 ${
                    isDark ? "text-amber-500/70" : "text-amber-700"
                  }`}>
                    📌 {isRTL ? "مستند الحكم" : "Ruling Basis"}
                  </p>
                  <Paragraphs text={p.details?.ruling_basis} className={`text-[11px] leading-relaxed text-justify ${
                    isDark ? "text-zinc-300" : "text-slate-700"
                  }`} />
                </div>
              )}

              {details.grounds && (
                <div className="p-4">
                  <p className={`text-[9px] font-black uppercase tracking-wider mb-2 flex items-center gap-1.5 ${
                    isDark ? "text-blue-400" : "text-blue-700"
                  }`}>
                    ⚖️ {isRTL ? "الحيثيات والقرار" : "Grounds & Decision"}
                  </p>
                  <Paragraphs text={p.details?.['الحيثيات_والقرار']} className={`text-[11px] leading-relaxed text-justify ${
                    isDark ? "text-zinc-300" : "text-slate-700"
                  }`} />
                </div>
              )}

              {details.facts && (
                <div className="p-4">
                  <p className={`text-[9px] font-black uppercase tracking-wider mb-2 flex items-center gap-1.5 ${
                    isDark ? "text-slate-400" : "text-slate-600"
                  }`}>
                    🔍 {isRTL ? "وقائع الدعوى" : "Facts of the Case"}
                  </p>
                  <Paragraphs text={p.details?.facts} className={`text-[11px] leading-relaxed text-justify ${
                    isDark ? "text-zinc-300" : "text-slate-700"
                  }`} />
                </div>
              )}

              {details.reasons && (
                <div className="p-4">
                  <p className={`text-[9px] font-black uppercase tracking-wider mb-2 flex items-center gap-1.5 ${
                    isDark ? "text-purple-400" : "text-purple-700"
                  }`}>
                    📝 {isRTL ? "أسباب الحكم" : "Reasons"}
                  </p>
                  <Paragraphs text={p.details?.reasons} className={`text-[11px] leading-relaxed text-justify ${
                    isDark ? "text-zinc-300" : "text-slate-700"
                  }`} />
                </div>
              )}

              {details.ruling && (
                <div className={`p-4 ${isDark ? "bg-[#0B3D2E]/10" : "bg-[#0B3D2E]/5"}`}>
                  <p className={`text-[9px] font-black uppercase tracking-wider mb-2 flex items-center gap-1.5 ${
                    isDark ? "text-emerald-400" : "text-[#0B3D2E]"
                  }`}>
                    🏛️ {isRTL ? "منطوق الحكم النهائي" : "Final Ruling"}
                  </p>
                  <Paragraphs text={p.details?.ruling} className={`text-[11px] leading-relaxed text-justify font-bold ${
                    isDark ? "text-zinc-200" : "text-slate-800"
                  }`} />
                </div>
              )}
            </div>
          </details>
        </div>
      )}
    </div>
    </HighlightScope>
  );
}
