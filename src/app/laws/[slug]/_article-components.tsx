"use client";

import { useCallback, useState, useMemo, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Copy, Check, CaretDown, CaretUp,
  ClockCounterClockwise, FileText, BookOpen, Lock,
  Gavel, Sparkle
} from "@phosphor-icons/react";
import { markdownBoldToSafeHtml } from "@/utils/sanitize";
import { articleStatusNotice, isRepealedArticleStatus, type LawArticle, type JudicialPrinciple, type JudicialPrecedent } from "../data";
import { buildCitation } from "./_citation";
import { splitAmendedLabelLine, splitAmendedMarker } from "./_amended-marker";
import { repealedByLine, splitRepealedArticle, splitRepealedMarker, splitStrike } from "./_repealed-article";
import { splitNumberedItem } from "./_numbered-item";
import {
  AMENDMENT_DETAILS_FALLBACK_SUMMARY,
  GENERAL_DETAILS_FALLBACK_SUMMARY,
  cleanDetailsSummary,
  isAmendmentDetails,
  isPreambleToggle,
  isOpenDetailsTag,
  splitDetailsMarkup,
} from "./_details-block";
import { READER_SCROLL_MARGIN_TOP } from "./_reader-anchors";
import {
  mergedRegulationOf,
  regulationColorClasses,
  regulationRowsWithText,
  type MergedRegulation,
  type RegulationItemView,
} from "./_regulation-items";
import { amendedByLine, splitUnmergedCards, visibleAmendments } from "./_previous-versions";
import { UnmergedAmendmentsFold } from "./_unmerged-amendments";
import Link from "next/link";
import { diffCandidates, diffChain, diffTargetFor, mergeLiftedVersions } from "./_amendment-split";
import { isPreambleEmpty } from "./_preamble";
import { OfficialMetaLockedRow } from "../components/OfficialMetaLockedRow";
import { Hl, useHighlight, useTextHasHighlight } from "@/components/search/MultiColorHighlight";
import type { HighlightTerm } from "@/lib/search/multiColorSearch";
import { highlightSafeHtml, textHasHighlight } from "./_highlight-html";
import { PreviousVersionText } from "./_word-diff";
import { OWN_DOCUMENT_REFS_AS_TEXT, linkCitationsHtml } from "./_cite-links";
import { useCitations } from "./_citation-popover";
import { articleNumberOf } from "./_cite-status";
import { ArticleRefsButton, ArticleRefsInline, useRefBox } from "./_ref-box";
import { ArticleShareButton } from "./_article-share";
import { spokenArticle } from "./_explain-greeting";
import { regulationBlock, textUnderName, type RegulationBlockView } from "./_regulation-block";
import { aiToolPriceText } from "@/lib/ai/toolPointsDisplay";
import { regulationNameFromRefs } from "@/lib/library/regulationName";
import { FOOTNOTES_HEADING } from "@/lib/library/articleFootnotes";
import { DraftToggleIcon, DraftToggleLabel } from "@/components/draft/DraftToggleIcon"; // l12 lib02 «New 2»

const NO_TERMS: readonly HighlightTerm[] = [];

/**
 * «معدّلة» badge with amber styling and pulse indicator (Rule 5).
 */
export function AmendedBadge({
  isDark = false,
  text = "معدَّلة",
  className = "",
}: {
  isDark?: boolean;
  text?: string;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 align-middle ms-2 px-2.5 py-0.5 rounded-full text-[10px] font-bold leading-none border shadow-xs select-none flex-shrink-0 ${
        isDark
          ? "bg-amber-500/15 text-amber-300 border-amber-400/30"
          : "bg-amber-500/10 text-amber-700 border-amber-500/25"
      } ${className}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
      <span>✏️ {text}</span>
    </span>
  );
}

/**
 * Collapsible toggle details for amended articles showing amendment notice/history (Rule 5).
 */
export function AmendedToggleDetails({
  summary = AMENDMENT_DETAILS_FALLBACK_SUMMARY,
  children,
  decreeRef,
  isDark = false,
  defaultOpen = false,
}: {
  summary?: string;
  children: React.ReactNode;
  decreeRef?: string;
  isDark?: boolean;
  defaultOpen?: boolean;
}) {
  return (
    <details
      open={defaultOpen}
      className={`my-3 rounded-xl border transition-all overflow-hidden shadow-xs ${
        isDark
          ? "border-amber-800/40 bg-amber-950/20 text-amber-100"
          : "border-amber-200/90 bg-amber-50/60 text-amber-950"
      }`}
    >
      <summary className="px-4 py-2.5 font-bold cursor-pointer hover:bg-amber-100/40 dark:hover:bg-amber-900/30 text-xs flex items-center justify-between select-none transition-colors">
        <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
          <ClockCounterClockwise size={13} className={isDark ? "text-amber-400" : "text-amber-600"} weight="bold" />
          <span>{summary}</span>
        </div>
        {decreeRef ? (
          <span className="text-[10px] px-2 py-0.5 rounded bg-amber-200/50 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 font-mono font-bold">
            {decreeRef}
          </span>
        ) : (
          <span className="text-[9.5px] px-2 py-0.5 rounded bg-amber-200/40 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 font-mono font-bold">
            سابق
          </span>
        )}
      </summary>
      <div className="px-4 py-3 border-t border-dashed border-amber-200/60 dark:border-amber-800/40 text-[11.5px] leading-relaxed bg-white/60 dark:bg-zinc-900/60 space-y-2">
        {children}
      </div>
    </details>
  );
}

/**
 * A collapsible block of known CURRENT content — the preamble's موجز and info
 * cards, a hand-verified live annex, an English courtesy translation
 * (BUG-LIB-05): neutral, and no «سابق» badge. Everything else stays the amber
 * AmendedToggleDetails, as the parser treats it (isAmendmentDetails,
 * _details-block.ts): superseded text never looks current.
 */
function GeneralToggleDetails({
  summary,
  children,
  isDark = false,
  defaultOpen = false,
}: {
  summary: string;
  children: React.ReactNode;
  isDark?: boolean;
  defaultOpen?: boolean;
}) {
  return (
    <details
      open={defaultOpen}
      className={`my-3 rounded-xl border overflow-hidden ${
        isDark ? "border-zinc-700/60 bg-zinc-900/40 text-zinc-300" : "border-slate-200 bg-slate-50/60 text-slate-800"
      }`}
    >
      <summary className={`px-4 py-2.5 font-bold cursor-pointer text-xs select-none transition-colors ${
        isDark ? "text-zinc-300 hover:bg-zinc-800/50" : "text-slate-700 hover:bg-slate-100/70"
      }`}>
        {summary}
      </summary>
      <div className={`px-4 py-3 border-t border-dashed text-[11.5px] leading-relaxed space-y-2 ${
        isDark ? "border-zinc-700/60 bg-zinc-900/60" : "border-slate-200 bg-white/60"
      }`}>
        {children}
      </div>
    </details>
  );
}

// ك-13: نفس دمج regulations[]→{ref,text} المستعمل بـpage.tsx/_sidebar.tsx.
// #26 (owner 6-Nov): a row with no text is no block — no «اللائحة التنفيذية»
// heading over nothing. The law API already leaves such rows out; this keeps
// an older cached payload from drawing one.
// #5/#16 (owner 6-Nov): each regulation row keeps its own status. The block
// says «ملغاة» only when EVERY row in it is repealed; «status_undeclared»
// shows no badge at all (never a «سارية» the source did not state).
// l26 fix round 1: the same merge, in _regulation-items.ts — over the items
// shown when the page hands them (a «عرض الكل» filter), else every row.
function getMergedReg(a: LawArticle, items?: readonly { index: number }[]): MergedRegulation | null {
  return mergedRegulationOf(a.regulations, items);
}

interface ParseBlock {
  type: "paragraph" | "details" | "heading" | "blockquote" | "separator" | "list-item" | "num-list-item";
  text?: string;
  summary?: string;
  content?: string;
  level?: number; // للعناوين: 2=##, 3=###, 4=####
  number?: string; // num-list-item: the printed item number (موجز-29-أ)
  open?: boolean; // details: the source tag carried `open`
}

function parseMarkdownContent(text: string): ParseBlock[] {
  const blocks: ParseBlock[] = [];
  // BUG-LIB-05: each <details> / <summary>…</summary> / </details> on its own
  // line — a one-line «<details open><summary>…» used to lose its summary.
  const lines = splitDetailsMarkup(text);
  
  let inDetails = false;
  let currentSummary = "";
  let currentOpen = false;
  let currentContentLines: string[] = [];
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    
    if (trimmed.includes("<details>") || trimmed.includes("<details ")) {
      if (inDetails) {
        blocks.push({
          type: "details",
          summary: currentSummary,
          content: currentContentLines.join("\n"),
          open: currentOpen,
        });
      }
      inDetails = true;
      currentOpen = isOpenDetailsTag(trimmed);
      currentSummary = "";
      currentContentLines = [];
      continue;
    }
    
    if (inDetails) {
      if (trimmed.includes("</details>")) {
        inDetails = false;
        blocks.push({
          type: "details",
          summary: currentSummary,
          content: currentContentLines.join("\n"),
          open: currentOpen,
        });
        continue;
      }
      
      if (trimmed.startsWith("<summary>") && trimmed.includes("</summary>")) {
        currentSummary = trimmed.replace("<summary>", "").replace("</summary>", "").trim();
        continue;
      } else if (trimmed.startsWith("<summary>")) {
        currentSummary = trimmed.replace("<summary>", "").trim();
        continue;
      }
      
      let contentLine = line;
      if (trimmed.startsWith(">")) {
        const postGt = line.substring(line.indexOf(">") + 1);
        contentLine = postGt.startsWith(" ") ? postGt.substring(1) : postGt;
      }
      currentContentLines.push(contentLine);
    } else {
      // ─── فحص الجداول (Table detection) ───
      if (trimmed.startsWith("|") && i + 1 < lines.length && lines[i+1].trim().startsWith("|") && lines[i+1].includes("-")) {
        const tableLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith("|")) {
          tableLines.push(lines[i].trim());
          i++;
        }
        i--; // العودة خطوة للخلف
        blocks.push({
          type: "table" as any,
          content: tableLines.join("\n")
        });
        continue;
      }

      // ─── Headings: # … ###### — clamped to the three rendered levels.
      // A single «#» used to fall through and print as «# عنوان» (owner
      // test 2026-09-28, executive-regulations-health-profession preamble).
      const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
      if (headingMatch) {
        const level = Math.min(4, Math.max(2, headingMatch[1].length));
        blocks.push({ type: "heading", text: headingMatch[2], level });
        continue;
      }

      // ─── Horizontal separator: --- or *** or * * *
      if (/^(\*\*\*|---|\* \* \*)$/.test(trimmed)) {
        blocks.push({ type: "separator" });
        continue;
      }

      // ─── Blockquote: > text (used for regulation articles)
      if (trimmed.startsWith("> ") || trimmed === ">") {
        const bqText = trimmed.replace(/^>\s?/, "");
        blocks.push({ type: "blockquote", text: bqText });
        continue;
      }

      // ─── Unordered list items: - text or • text
      if (/^[-•]\s+/.test(trimmed)) {
        blocks.push({ type: "list-item", text: trimmed.replace(/^[-•]\s+/, "") });
        continue;
      }

      // ─── Ordered (numbered) list items: 1. / 1\. / ١. — the printed number
      // is kept and shown (موجز-29-أ: it used to be stripped and never rendered).
      const numbered = splitNumberedItem(trimmed);
      if (numbered) {
        blocks.push({ type: "num-list-item", number: numbered.number, text: numbered.text });
        continue;
      }

      // ─── Regular paragraph
      blocks.push({
        type: "paragraph",
        text: line
      });
    }
  }

  // 🛡️ معالجة الحالات الحدية: إذا انتهى النص وكان داخل <details> غير مغلقة
  if (inDetails && currentContentLines.length > 0) {
    blocks.push({
      type: "details",
      summary: currentSummary,
      content: currentContentLines.join("\n"),
      open: currentOpen,
    });
  }
  
  return blocks;
}

function renderMarkdownTableToHtml(tableMd: string, cellHtml: (md: string) => string = markdownBoldToSafeHtml): string {
  const lines = tableMd.split("\n");
  if (lines.length < 2) return "";
  
  const parseRow = (rowStr: string): string[] => {
    const clean = rowStr.replace(/^\|/, "").replace(/\|$/, "").trim();
    return clean.split("|").map(cell => cell.trim());
  };

  const headers = parseRow(lines[0]);
  const rows = lines.slice(2).map(parseRow);

  let html = "<thead class='bg-slate-50 dark:bg-zinc-900/60'>";
  html += "<tr>";
  headers.forEach(h => {
    html += `<th class='px-4 py-3 text-right font-black tracking-wider text-[11px] opacity-90'>${cellHtml(h)}</th>`;
  });
  html += "</tr></thead>";

  html += "<tbody class='divide-y divide-slate-100 dark:divide-zinc-800 bg-white dark:bg-zinc-950/20'>";
  rows.forEach((row) => {
    html += `<tr class='hover:bg-slate-50/50 dark:hover:bg-zinc-900/30 transition-colors'>`;
    row.forEach(cell => {
      html += `<td class='px-4 py-2.5 leading-relaxed whitespace-pre-wrap break-words'>${cellHtml(cell)}</td>`;
    });
    html += "</tr>";
  });
  html += "</tbody>";

  return html;
}

/**
 * `highlight` (default on): inside a <HighlightProvider> the search terms are
 * coloured in the rendered text (owner note ٠٦, _highlight-html.ts). Off for
 * the blurred two-line preview of a locked article — a mark there would draw
 * the legend's ↑ ↓ and the arrival scroll onto text the reader cannot read.
 * Outside a provider (موجز box, notices) nothing changes.
 */
/**
 * Linked html, cached (a large law re-renders every card on each scroll-driven
 * activeId change; linking a whole 1,838-article law costs ~190 ms, measured).
 * Bounded: cleared past CITE_CACHE_MAX entries.
 */
const CITE_CACHE_MAX = 6000;
const citeHtmlCache = new Map<string, string>();
function cachedCitationsHtml(html: string, docTitle: string, selfNumber: number | null, isDark: boolean, selfNames: readonly string[] = []): string {
  // O14: the file's other names and the q٩٥ rule are part of the answer, so of the key.
  const key = `${docTitle}\u0000${selfNames.join("\u0001")}\u0000${OWN_DOCUMENT_REFS_AS_TEXT ? 1 : 0}\u0000${selfNumber ?? ""}\u0000${isDark ? 1 : 0}\u0000${html}`;
  const hit = citeHtmlCache.get(key);
  if (hit !== undefined) return hit;
  if (citeHtmlCache.size >= CITE_CACHE_MAX) citeHtmlCache.clear();
  // Owner file 16 §1 (q٩٥ default): a reference to this same file is plain text.
  const linked = linkCitationsHtml(html, { docTitle, selfNumber, isDark, selfNames, ownRefsAsText: OWN_DOCUMENT_REFS_AS_TEXT });
  citeHtmlCache.set(key, linked);
  return linked;
}

export function MD({ text, isDark, isRTL = true, fontClass = "text-[13px]", highlight = true, cite }: {
  text: string; isDark: boolean; isRTL?: boolean; fontClass?: string; highlight?: boolean;
  /**
   * Batch l6-reader (N02-14): turn the references in this text into chips,
   * inside a <CitationProvider>. Set on an unlocked article body only — never
   * on a locked preview, a regulation or a previous version.
   */
  cite?: { selfNumber: number | null };
}) {
  const muted = isDark ? "text-zinc-300" : "text-zinc-700";
  const listIndent = isRTL ? "pr-4" : "pl-4";

  const blocks = useMemo(() => parseMarkdownContent(text), [text]);
  const hlCtx = useHighlight();
  const hlTerms = highlight && hlCtx ? hlCtx.parsed.terms : NO_TERMS;
  const hlFocus = hlCtx?.focus ?? null;
  const citeCtx = useCitations();
  const citeOn = !!cite && !!citeCtx;
  // Every markdown → sanitised-HTML conversion below goes through this one.
  // Chips go in before the search colours, so a match inside a chip is still coloured.
  // `chips` false: a blockquote (regulation articles quoted in the text), whose
  // «المادة (٣)» is not this law's article 3.
  const safeHtml = (md: string, chips = true) => {
    const html = markdownBoldToSafeHtml(md);
    let linked = html;
    if (chips && citeOn) linked = cachedCitationsHtml(html, citeCtx.lawTitle, cite.selfNumber, isDark, citeCtx.ownNames);
    return highlightSafeHtml(linked, hlTerms, hlFocus);
  };
  // One delegated handler: a click on a chip opens its popover.
  const onCiteClick = citeOn
    ? (e: React.MouseEvent<HTMLDivElement>) => {
        const chip = (e.target as HTMLElement).closest?.("button[data-cite-kind]");
        if (chip instanceof HTMLElement) citeCtx.open(chip);
      }
    : undefined;

  return (
    <div className="space-y-1.5 w-full" onClick={onCiteClick}>
      {blocks.map((block, index) => {
        if (block.type === "details") {
          // O12 / file 16 §4: a toggle with nothing inside is no toggle (data cut
          // inside its history block leaves «<details><summary>…» and blank lines).
          if (!(block.content ?? "").replace(/^[\s>]*$/gm, "").trim()) return null;
          // BUG-LIB-05: known current content (the موجز, an info card, a live
          // annex) folds neutrally; anything else is the amber «سابق» toggle.
          // The summary is plain text (no leftover tags or ** marks), rendered
          // as text.
          const summaryText = cleanDetailsSummary(block.summary);
          const body = <MD text={block.content || ""} isDark={isDark} isRTL={isRTL} fontClass={fontClass} highlight={highlight} cite={cite} />;
          // A match inside the folded text opens it. So does the source's own
          // `open`, but only on current text: superseded text stays folded.
          const open = textHasHighlight(block.content, hlTerms);
          if (isAmendmentDetails(summaryText, block.content)) {
            // Superseded wording: no chips (a chip would show today's article and status).
            return (
              <AmendedToggleDetails key={index} summary={summaryText || AMENDMENT_DETAILS_FALLBACK_SUMMARY} isDark={isDark} defaultOpen={open}>
                <MD text={block.content || ""} isDark={isDark} isRTL={isRTL} fontClass={fontClass} highlight={highlight} />
              </AmendedToggleDetails>
            );
          }
          return (
            // File 03 L4: the preamble's own «📜 ديباجة …» toggle is the text
            // itself, not a fold — it opens on load.
            <GeneralToggleDetails key={index} summary={summaryText || GENERAL_DETAILS_FALLBACK_SUMMARY} isDark={isDark} defaultOpen={open || block.open === true || isPreambleToggle(summaryText, block.content)}>
              {body}
            </GeneralToggleDetails>
          );
        }

        // ─── Table
        if (block.type === ("table" as any)) {
          const tableHtml = renderMarkdownTableToHtml(block.content || "", safeHtml);
          return (
            <div key={index} className="overflow-x-auto my-4 rounded-xl border border-slate-200/60 dark:border-zinc-800 shadow-sm max-w-full">
              <table 
                className={`min-w-full divide-y ${isDark ? "divide-zinc-800 text-zinc-300" : "divide-slate-200 text-slate-700"} text-xs text-right`}
                dangerouslySetInnerHTML={{ __html: tableHtml }}
              />
            </div>
          );
        }

        // ─── Heading
        if (block.type === "heading") {
          const headingStyles: Record<number, string> = {
            2: "text-[15px] font-black mt-4 mb-2",
            3: "text-[13px] font-black mt-3 mb-1",
            4: "text-[12px] font-bold mt-2 mb-1",
          };
          const cls = headingStyles[block.level ?? 3] ?? "text-[13px] font-bold";
          // «المادة (5/3): `[معدّلة]`» → the heading without the token + a badge.
          // «### ~~المادة X~~ `[ملغاة]`» (owner 6-Nov #17) → the struck part drawn
          // struck, the token → a red badge. Each part still goes through safeHtml.
          const repealedMark = splitRepealedMarker(block.text || "");
          const marker = splitAmendedMarker(repealedMark.text);
          const parts = splitStrike(marker.text);
          const html = safeHtml(marker.text);
          if (marker.amended || repealedMark.repealed || parts.some((part) => part.struck)) {
            return (
              <p key={index} className={`${cls} ${isDark ? "text-zinc-100" : "text-zinc-800"}`}>
                {parts.map((part, i) => (
                  <span key={i} className={part.struck ? "line-through decoration-red-500/70" : undefined} dangerouslySetInnerHTML={{ __html: safeHtml(part.text) }} />
                ))}
                {marker.amended && <AmendedBadge isDark={isDark} />}
                {repealedMark.repealed && (
                  <span className="ms-1.5 inline-block align-middle text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-500 border border-red-500/25">
                    ⛔ {isRTL ? "ملغاة" : "Repealed"}
                  </span>
                )}
              </p>
            );
          }
          return (
            <p key={index} className={`${cls} ${isDark ? "text-zinc-100" : "text-zinc-800"}`}
               dangerouslySetInnerHTML={{ __html: html }} />
          );
        }

        // ─── Separator
        if (block.type === "separator") {
          return (
            <div key={index} className={`my-2 border-t ${isDark ? "border-white/[0.08]" : "border-slate-200"}`} />
          );
        }

        // ─── Blockquote (مواد اللائحة في وضع "عرض الكل")
        if (block.type === "blockquote") {
          if (!block.text) return <div key={index} className="h-1" />;
          const labelMarker = splitAmendedLabelLine(block.text);
          if (labelMarker.amended) {
            return (
              <p key={index}
                 className={`${fontClass} leading-relaxed ${listIndent} border-r-2 pr-3 border-[#C8A762]/40 ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
                <span dangerouslySetInnerHTML={{ __html: safeHtml(labelMarker.text, false) }} />
                <AmendedBadge isDark={isDark} />
              </p>
            );
          }
          const html = safeHtml(block.text, false);
          return (
            <p key={index}
               className={`${fontClass} leading-relaxed ${listIndent} border-r-2 pr-3 border-[#C8A762]/40 ${isDark ? "text-zinc-400" : "text-zinc-500"}`}
               dangerouslySetInnerHTML={{ __html: html }} />
          );
        }

        // ─── Unordered list item
        if (block.type === "list-item") {
          const html = safeHtml(block.text || "");
          return (
            <div key={index} className={`flex gap-2 ${listIndent}`}>
              <span className={`mt-1.5 w-1.5 h-1.5 rounded-full flex-shrink-0 ${isDark ? "bg-zinc-500" : "bg-slate-400"}`} />
              <p className={`${fontClass} leading-relaxed ${muted}`} dangerouslySetInnerHTML={{ __html: html }} />
            </div>
          );
        }

        // ─── Ordered list item
        if (block.type === "num-list-item") {
          const html = safeHtml(block.text || "");
          return (
            <div key={index} className={`flex gap-2 ${listIndent}`}>
              <span className={`${fontClass} leading-relaxed font-bold tabular-nums shrink-0 ${muted}`}>{highlight ? <Hl text={block.number} /> : block.number}.</span>
              <p className={`${fontClass} leading-relaxed ${muted}`} dangerouslySetInnerHTML={{ __html: html }} />
            </div>
          );
        }
        
        const line = block.text || "";
        // A bold label line «**المادة (1/7): [معدّلة]** …» gets the same badge.
        const lineMarker = splitAmendedLabelLine(line);
        if (lineMarker.amended) {
          return (
            <p key={index} className={`${fontClass} leading-relaxed ${muted}`}>
              <span dangerouslySetInnerHTML={{ __html: safeHtml(lineMarker.text) }} />
              <AmendedBadge isDark={isDark} />
            </p>
          );
        }
        const html = safeHtml(line);

        if (line.startsWith("أ-") || line.startsWith("ب-") || line.startsWith("ج-") ||
            line.startsWith("د-") || line.startsWith("هـ-")) {
          return <p key={index} className={`${fontClass} leading-relaxed ${listIndent} ${muted}`} dangerouslySetInnerHTML={{ __html: html }} />;
        }
        
        if (line.trim() === "") return <div key={index} className="h-1" />;
        
        return <p key={index} className={`${fontClass} leading-relaxed ${muted}`} dangerouslySetInnerHTML={{ __html: html }} />;
      })}
    </div>
  );
}

import { type CartEntry } from "@/components/laws/DraftDrawer";
import { logLibraryExport } from "@/lib/library/exportLogClient";

// Mobile Safari/Chrome collapse the native text selection on touchstart as
// soon as the user taps something outside the selected range — i.e. right
// before the copy button's onClick fires. We keep a short-lived cache of the
// last non-empty selection (updated on every `selectionchange`, never
// cleared on collapse) so the tap that triggers the copy still sees it.
let lastSelectionCache: { text: string; node: Node; at: number } | null = null;
const LAST_SELECTION_TTL_MS = 15000;

if (typeof document !== "undefined") {
  document.addEventListener("selectionchange", () => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    const text = selection.toString().trim();
    if (!text) return; // a collapse — leave the previous cache intact
    lastSelectionCache = { text, node: selection.getRangeAt(0).commonAncestorContainer, at: Date.now() };
  });
}

// Exported for the reader's report dialog (T28-28), which quotes the reader's
// highlight inside the active article the same way the copy buttons do.
export function getSelectedTextWithin(containerId: string, fallbackText?: string): string {
  if (typeof window === "undefined") return "";
  const container = document.getElementById(containerId);
  if (!container) return "";

  const liveSelection = window.getSelection();
  const liveText = liveSelection && liveSelection.rangeCount > 0 ? liveSelection.toString().trim() : "";

  const candidate = liveText
    ? { text: liveText, node: liveSelection!.getRangeAt(0).commonAncestorContainer }
    : lastSelectionCache && Date.now() - lastSelectionCache.at < LAST_SELECTION_TTL_MS
      ? lastSelectionCache
      : null;

  if (!candidate || !candidate.text) return "";

  if (fallbackText && fallbackText.replace(/\s+/g, "").includes(candidate.text.replace(/\s+/g, ""))) {
    return candidate.text;
  }
  if (container.contains(candidate.node)) {
    return candidate.text;
  }
  return "";
}

// ـــ HTML Clipboard helper — Bold في Word بدون Markdown ـــــــــــــــــــــــــــــــ
async function copyRich(html: string, plain: string) {
  try {
    const full = `<html><body><p dir="rtl" style="font-family:'Arial';font-size:14pt;line-height:1.8">${html}</p></body></html>`;
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html":  new Blob([full],  { type: "text/html"  }),
        "text/plain": new Blob([plain], { type: "text/plain" }),
      }),
    ]);
  } catch {
    navigator.clipboard.writeText(plain);
  }
  logLibraryExport("copy", { chars: plain.length });
}

// ـــ تحويل Markdown Inline إلى HTML/Plain ـــــــــــــــــــــــــــــ
// **نص:** → <b>نص:</b>   |   __نص__ → <b>نص</b>
function md2html(s: string): string {
  return s
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")   // **bold**
    .replace(/__([^_]+)__/g,   "<b>$1</b>")     // __bold__
    .replace(/\n/g, "<br>");
}
// إزالة ** و __ من النص العادي
function stripMd(s: string): string {
  return s
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g,   "$1");
}


// ─── Principle mini-card ───────────────────────────────────────────────────────
function PrincipleCard({ p, isDark, inCart, onToggle, locked, onLock, isRTL = true }: {
  p: JudicialPrinciple; isDark: boolean; inCart: boolean;
  onToggle: () => void; locked: boolean; onLock: () => void;
  isRTL?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    if (locked) { onLock(); return; }
    navigator.clipboard.writeText(`المبدأ الصادر من: ${p.source}\nالمرجع: ${p.ref}\n\n${p.text}`);
    logLibraryExport("copy", { chars: p.text.length });
    setCopied(true); setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className={`rounded-xl border p-3 transition ${isDark ? "border-white/[0.06] bg-zinc-800/40" : "border-slate-100 bg-slate-50"}`} dir={isRTL ? "rtl" : "ltr"}>
      <div className="flex items-start gap-2 mb-1.5">
        <div className="flex-1">
          <p className={`text-[10px] font-bold ${isDark ? "text-[#C8A762]" : "text-amber-700"}`}>{p.source}</p>
          <p className={`text-[10px] ${isDark ? "text-zinc-400" : "text-slate-400"}`}>{p.ref}</p>
        </div>
        <div className="flex gap-1">
          <button onClick={handleCopy} aria-label={isRTL ? "نسخ المبدأ" : "Copy principle"} className={`min-w-11 min-h-11 inline-flex items-center justify-center p-2 rounded-lg transition ${isDark ? "hover:bg-white/[0.08] text-zinc-400 hover:text-zinc-200" : "hover:bg-slate-200 text-slate-600 hover:text-slate-800"}`}>
            {copied ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
          </button>
          <button onClick={locked ? onLock : onToggle} aria-pressed={inCart} aria-label={inCart ? (isRTL ? "في المسودة — اضغط للإزالة" : "In the draft — remove") : (isRTL ? "أضف للمسودة" : "Add to draft")} className={`min-w-11 min-h-11 inline-flex items-center justify-center p-2 rounded-lg transition ${inCart ? isDark ? "bg-emerald-900/25 text-emerald-400" : "bg-emerald-50 text-emerald-700" : isDark ? "bg-[#C8A762]/10 text-[#C8A762]" : "bg-amber-50 text-amber-600"}`}>
            <DraftToggleIcon inDraft={inCart} size={11} />
          </button>
        </div>
      </div>
      <p className={`text-[12px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-600"}`}>{p.text}</p>
    </div>
  );
}

// ─── Precedent mini-card ───────────────────────────────────────────────────────
function PrecedentCard({ pr, isDark, inCart, onToggle, locked, onLock, isRTL = true }: {
  pr: JudicialPrecedent; isDark: boolean; inCart: boolean;
  onToggle: () => void; locked: boolean; onLock: () => void;
  isRTL?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    if (locked) { onLock(); return; }
    navigator.clipboard.writeText(`المحكمة: ${pr.court}\nرقم القضية: ${pr.caseNum} (جلسة ${pr.year})\n\n${pr.summary}`);
    logLibraryExport("copy", { chars: pr.summary.length });
    setCopied(true); setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className={`rounded-xl border p-3 transition ${isDark ? "border-white/[0.06] bg-zinc-800/40" : "border-slate-100 bg-slate-50"}`} dir={isRTL ? "rtl" : "ltr"}>
      <div className="flex items-start gap-2 mb-1.5">
        <div className="flex-1">
          <p className={`text-[10px] font-bold ${isDark ? "text-purple-400" : "text-purple-700"}`}>{pr.court}</p>
          <p className={`text-[10px] ${isDark ? "text-zinc-400" : "text-slate-400"}`}>{pr.caseNum} · {pr.year}</p>
        </div>
        <div className="flex gap-1">
          <button onClick={handleCopy} aria-label={isRTL ? "نسخ السابقة القضائية" : "Copy precedent"} className={`min-w-11 min-h-11 inline-flex items-center justify-center p-2 rounded-lg transition ${isDark ? "hover:bg-white/[0.08] text-zinc-400 hover:text-zinc-200" : "hover:bg-slate-200 text-slate-600 hover:text-slate-800"}`}>
            {copied ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
          </button>
          <button onClick={locked ? onLock : onToggle} aria-pressed={inCart} aria-label={inCart ? (isRTL ? "في المسودة — اضغط للإزالة" : "In the draft — remove") : (isRTL ? "أضف للمسودة" : "Add to draft")} className={`min-w-11 min-h-11 inline-flex items-center justify-center p-2 rounded-lg transition ${inCart ? isDark ? "bg-emerald-900/25 text-emerald-400" : "bg-emerald-50 text-emerald-700" : isDark ? "bg-[#C8A762]/10 text-[#C8A762]" : "bg-amber-50 text-amber-600"}`}>
            <DraftToggleIcon inDraft={inCart} size={11} />
          </button>
        </div>
      </div>
      <p className={`text-[12px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-600"}`}>{pr.summary}</p>
      <p className={`text-[10px] mt-1.5 font-semibold ${isDark ? "text-zinc-400" : "text-slate-400"}`}>{isRTL ? "الصلة بالمادة" : "Article relevance"}: {pr.relevance}</p>
    </div>
  );
}

// ─── Right sidebar: principles + precedents for active article ─────────────────
export function RightPanel({ article, isDark, cart, onTogglePrinciple, onTogglePrecedent, locked, onLock, isRTL = true }: {
  article: LawArticle | null; isDark: boolean;
  cart: CartEntry | undefined;
  onTogglePrinciple: (articleId: string, p: JudicialPrinciple) => void;
  onTogglePrecedent: (articleId: string, pr: JudicialPrecedent) => void;
  locked: boolean; onLock: () => void;
  isRTL?: boolean;
}) {
  const border = isDark ? "border-white/[0.07]" : "border-slate-200";
  const muted  = isDark ? "text-zinc-400" : "text-slate-600";
  const card   = `rounded-2xl border ${isDark ? "bg-zinc-900" : "bg-white shadow-sm"}`;

  if (!article) return (
    <div className={`${card} ${border} p-4 text-center`}>
      <Gavel size={28} className={`mx-auto mb-2 ${muted}`} />
      <p className={`text-[12px] ${muted}`}>{isRTL ? "اختر مادة من القائمة لعرض المبادئ والسوابق المرتبطة" : "Choose an article to show related principles and precedents"}</p>
    </div>
  );

  const cartEntry         = cart;
  const cartPrincipleIds  = new Set(cartEntry?.principles.map(p => p.id) ?? []);
  const cartPrecedentIds  = new Set(cartEntry?.precedents.map(pr => pr.id) ?? []);

  const hasPrinciples = article.principles && article.principles.length > 0;
  const hasPrecedents = article.precedents && article.precedents.length > 0;

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className={`${card} ${border} px-3 py-2.5`}>
        <p className={`text-[11px] font-bold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>{article.num}</p>
        <p className={`text-[10px] ${muted}`}>{article.title}</p>
      </div>

      {/* Principles */}
      <div className={`${card} ${border} p-3 space-y-2`}>
        <div className="flex items-center gap-1.5 mb-1">
          <Gavel size={13} className={isDark ? "text-[#C8A762]" : "text-amber-600"} weight="duotone" />
          <p className={`text-[11px] font-bold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>{isRTL ? "المبادئ القضائية" : "Judicial Principles"}</p>
          {hasPrinciples && <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${isDark ? "bg-[#C8A762]/10 text-[#C8A762]" : "bg-amber-50 text-amber-700"}`}>{article.principles!.length}</span>}
        </div>
        {hasPrinciples ? article.principles!.map(p => (
          <PrincipleCard
            key={p.id} p={p} isDark={isDark}
            inCart={cartPrincipleIds.has(p.id)}
            onToggle={() => onTogglePrinciple(article.id, p)}
            locked={locked} onLock={onLock}
            isRTL={isRTL}
          />
        )) : (
          <p className={`text-[11px] py-2 text-center ${muted}`}>{isRTL ? "لا توجد مبادئ مرتبطة بهذه المادة" : "No principles linked to this article"}</p>
        )}
      </div>

      {/* Precedents */}
      <div className={`${card} ${border} p-3 space-y-2`}>
        <div className="flex items-center gap-1.5 mb-1">
          <Gavel size={13} className={isDark ? "text-purple-400" : "text-purple-600"} weight="duotone" />
          <p className={`text-[11px] font-bold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>{isRTL ? "السوابق القضائية" : "Judicial Precedents"}</p>
          {hasPrecedents && <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${isDark ? "bg-purple-900/20 text-purple-400" : "bg-purple-50 text-purple-700"}`}>{article.precedents!.length}</span>}
        </div>
        {hasPrecedents ? article.precedents!.map(pr => (
          <PrecedentCard
            key={pr.id} pr={pr} isDark={isDark}
            inCart={cartPrecedentIds.has(pr.id)}
            onToggle={() => onTogglePrecedent(article.id, pr)}
            locked={locked} onLock={onLock}
            isRTL={isRTL}
          />
        )) : (
          <p className={`text-[11px] py-2 text-center ${muted}`}>{isRTL ? "لا توجد سوابق مرتبطة بهذه المادة" : "No precedents linked to this article"}</p>
        )}
      </div>
    </div>
  );
}

// ─── Regulation block actions ─────────────────────────────────────────────────
/**
 * Owner v9 (16 Dec 2026, OWN15-07 ب): نسخ · أضف للمسودة · اشرح لي · مشاركة on
 * EVERY merged regulation block — a box under its law article in «عرض الكل»,
 * a card in the «التشريعات الفرعية» tab — with the article bar's own parts.
 * Each acts on this block alone: its text, its citation, its draft entry, its
 * link (_regulation-block.ts). A block is on the page only when the reader may
 * read it (the server sends a locked article's rows to nobody).
 */
export function RegulationBlockActions({ block, containerId, lawName, isDark, isRTL = true, inDraft, onToggleDraft, onExplain, explainUsable }: {
  block: RegulationBlockView;
  /** The element the block's text is in, so a selection inside it is what «نسخ» copies. */
  containerId: string;
  lawName: string;
  isDark: boolean;
  isRTL?: boolean;
  inDraft: boolean;
  onToggleDraft: (block: RegulationBlockView) => void;
  onExplain: (block: RegulationBlockView) => void;
  explainUsable: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    const text = getSelectedTextWithin(containerId, block.text) || block.text;
    const citation = buildCitation(
      { docTitle: lawName, regulationName: block.name, regulationNum: block.regNum, status: block.repealed ? "repealed" : null },
      isRTL,
    );
    copyRich(`${citation.html}<br>“${md2html(text)}”`, `${citation.plain}\n“${stripMd(text)}”`);
    setCopied(true); setTimeout(() => setCopied(false), 1800);
  };
  const price = explainUsable ? aiToolPriceText("library-assistant", isRTL ? "ar" : "en") : "";
  const explain = isRTL ? "اشرح لي" : "Explain";
  return (
    <div className="ms-auto flex flex-wrap items-center justify-end gap-1 sm:gap-1.5 print:hidden" onClick={(e) => e.stopPropagation()}>
      {/* As on the article: none on repealed text; and only when the server can read this very block. */}
      {!block.repealed && block.regulationId && (
        <button
          onClick={() => onExplain(block)}
          aria-label={`${explain}: ${block.title}${price ? ` — ${price}` : ""}`}
          title={price ? (isRTL ? `يبدأ الشرح فور الضغط، ${price}` : `Starts at once, ${price}`) : explain}
          className={`flex items-center gap-1.5 min-h-11 sm:min-h-0 px-2.5 py-1 rounded-lg transition text-[10px] font-bold flex-shrink-0 ${isDark ? "bg-[#C8A762]/10 text-[#C8A762] hover:bg-[#C8A762]/20" : "bg-amber-50 text-amber-700 hover:bg-amber-100"}`}
        >
          <Sparkle size={12} weight="duotone" />
          {explain}
          {price && <span className="font-semibold opacity-80">· {price}</span>}
        </button>
      )}
      <button
        onClick={handleCopy}
        aria-label={`${isRTL ? "نسخ" : "Copy"} ${block.title}`}
        title={isRTL ? "نسخ" : "Copy"}
        className={`min-w-11 min-h-11 inline-flex items-center justify-center p-2 rounded-lg transition flex-shrink-0 ${isDark ? "hover:bg-white/[0.06] text-zinc-400" : "hover:bg-slate-100 text-slate-500"}`}
      >
        {copied ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
      </button>
      <ArticleShareButton
        articleId={block.id}
        lawName={block.place ? block.name : lawName}
        articleLabel={block.place || block.name}
        text={textUnderName(block.text, block.name)}
        canImage={!block.repealed && !!block.text.trim()}
        isDark={isDark}
        label={`مشاركة ${block.title}`}
      />
      <button
        onClick={() => onToggleDraft(block)}
        aria-label={`${inDraft ? (isRTL ? "إزالة من المسودة:" : "Remove from draft:") : (isRTL ? "أضف للمسودة:" : "Add to draft:")} ${block.title}`}
        aria-pressed={inDraft}
        title={inDraft ? (isRTL ? "في المسودة — اضغط للإزالة" : "In the draft — remove") : (isRTL ? "أضف للمسودة" : "Add to draft")}
        className={`min-w-11 min-h-11 inline-flex items-center justify-center p-2 rounded-lg transition flex-shrink-0 ${inDraft ? isDark ? "bg-emerald-900/25 text-emerald-400" : "bg-emerald-50 text-emerald-700" : isDark ? "bg-[#C8A762]/10 text-[#C8A762]" : "bg-amber-50 text-amber-600"}`}
      >
        <DraftToggleLabel inDraft={inDraft} size={12} />
      </button>
    </div>
  );
}

// ─── Article Block ─────────────────────────────────────────────────────────────
export function ArticleBlock({ article, lawName, lawType, isDark, entry, onAddArticle, onRemoveArticle, onAddExecReg, onRemoveExecReg, onActive, isActive, showPaywall, onExplain, explainUsable = false, isRTL = true, fontClass = "text-[13px]", isReadingMode = false, viewMode = "all", viewerHasFullAccess, showAmendmentSource = false, regulationItems, activeRegulationItem = null, onRegulationItemActive, draftBlocks = "", onToggleRegulationBlock, onExplainRegulationBlock }: {
  article: LawArticle; lawName: string;
  /** The document's own kind, straight from `library.laws.type`. */
  lawType?: string;
  isDark: boolean;
  entry: CartEntry | undefined;
  onAddArticle: (a: LawArticle) => void;
  onRemoveArticle: (id: string) => void;
  /** `execReg`: the merge shown under a «عرض الكل» filter (l26 fix round 1); absent = every row. */
  onAddExecReg: (a: LawArticle, execReg?: { ref: string; text: string }) => void;
  onRemoveExecReg: (id: string) => void;
  onActive: (id: string) => void;
  isActive: boolean;
  showPaywall: () => void;
  onExplain: (a: LawArticle) => void;
  /**
   * l16 review: may this reader run «اشرح لي» now (the page asks the server
   * once — useToolUsable — and hands every card the answer). The price is
   * shown on the button only when true.
   */
  explainUsable?: boolean;
  isRTL?: boolean;
  fontClass?: string; // حجم الخط: text-[13px] | text-[15px] | text-[17px]
  isReadingMode?: boolean;
  viewMode?: "all" | "law" | "regulation";
  /** The law API's `paywall.hasFullAccess`: full library access or a whitelisted law. */
  viewerHasFullAccess: boolean;
  /**
   * O12 (batch l11): this viewer reads official metadata (T28-22), so a version
   * lifted out of the text may show its note and decree; false → the lock line,
   * like the rows the law API sends without them.
   */
  showAmendmentSource?: boolean;
  /**
   * l26 (task 10, library note 03): this article's regulation items in «عرض
   * الكل» (_regulation-items.ts) — each row its own box, id and colour. Absent
   * (an older payload, another view): the merged text as before.
   */
  regulationItems?: readonly RegulationItemView[];
  /** The page hands the chosen item's id to its own article only (memo-friendly). */
  activeRegulationItem?: string | null;
  /** A click on a box selects it and its article. Stable: the page's useCallback. */
  onRegulationItemActive?: (articleId: string, itemId: string) => void;
  /** Owner v9 (OWN15-07 ب): this article's blocks that are in the draft (regulationBlockKeys: one string, memo-friendly). */
  draftBlocks?: string;
  /** Adds one block to the draft, or takes it out. Stable: the page's useCallback. */
  onToggleRegulationBlock?: (block: RegulationBlockView) => void;
  onExplainRegulationBlock?: (block: RegulationBlockView) => void;
}) {
  // null = the reader has not toggled it: closed, or open when it holds a search match (below).
  const [repealedChoice, setRepealedChoice] = useState<boolean | null>(null);
  const [copied, setCopied]                 = useState(false);
  const [copiedReg, setCopiedReg]           = useState(false);
  const isRepealed  = isRepealedArticleStatus(article.status);
  const isAmended   = article.status === "amended";
  // l26 (library 2.10-2): an added article's lone «أُضيفت هذه المادة بموجب …» card.
  const isAdded     = article.status === "added";
  // «الإصدارات السابقة»: only cards with something to read (_previous-versions.ts),
  // the stored rows joined with what the page lifted out of the text (O12,
  // _amendment-split.ts): one card per version, a repeated row left out.
  // l26 (library 2.7ب-3): the cards of amendments NOT merged into the text go
  // to their own fold «تعديلات المادة» (_unmerged-amendments.tsx).
  const versionCards = useMemo(
    () => splitUnmergedCards(visibleAmendments(mergeLiftedVersions(article.amendments, article.liftedVersions, showAmendmentSource))),
    [article.amendments, article.liftedVersions, showAmendmentSource],
  );
  const previousVersions = versionCards.previous;
  const unmergedVersions = versionCards.unmerged;
  const historyRef = useRef<HTMLDetailsElement>(null);
  const statusNotice = articleStatusNotice(article.status, isRTL);
  // l26 fix round 1: under a «عرض الكل» filter, the merge of the shown items
  // only — what the section copies, drafts, names and marks «ملغاة».
  const mergedReg   = getMergedReg(article, regulationItems);
  // l26: the rows the item boxes index into — getMergedReg's rows (those with text), in order.
  const rows = useMemo(() => regulationRowsWithText(article.regulations), [article.regulations]);
  // A filter hides some of this article's rows.
  const regulationFiltered = !!regulationItems && regulationItems.length < rows.length;
  const hasRegulationBoxes = !!regulationItems && regulationItems.length > 0;
  // One box: its own actions do all the container's would (which stay only to take an older entry out).
  const soleRegulationBox = regulationItems?.length === 1;
  // «أضف للمسودة» under a filter: the page stores the shown merge, not every row
  // (no filter: nothing passed — the page's own merge, exactly as before).
  const regDraft = regulationFiltered && mergedReg ? { ref: mergedReg.ref, text: mergedReg.text } : undefined;
  // The server's answer for this law, not the client's tier-only gate.
  const isLocked    = !article.free && !viewerHasFullAccess;
  /**
   * For a repealed article the substantive content lives in `originalText` —
   * `text` is legitimately empty, because the live article no longer exists.
   * Measured on the corpus: 1,613 of 1,862 repealed articles are in exactly
   * that shape, and only 9 carry neither.
   *
   * Owner 6-Nov #17/#18: the new export also leaves the «🚫 أُلغيت هذه المادة
   * بموجب: …» line and the «⚠️ تنبيه: المادة الأصلية ملغاة…» warning in `text`.
   * They used to vanish (`originalText || text`); now the line shows above the
   * fold, the prior wording folds, the warning shows after it, right before
   * the regulation (_repealed-article.ts).
   */
  const repealedParts = useMemo(
    () => (isRepealed ? splitRepealedArticle(article.text, article.originalText) : null),
    [isRepealed, article.text, article.originalText],
  );
  const repealedText = repealedParts?.prior ?? "";
  // No line in the text → one from the repeal entry, only when the API sent its instrument.
  const repealedNotice = repealedParts
    ? repealedParts.notice || repealedByLine(repealedParts.notice, article.amendments) || ""
    : "";
  const repealedWarning = repealedParts?.warning ?? "";
  // Owner note ٠٦: a search match inside a folded part opens it, so the colour
  // (and the legend's ↑ ↓) can reach it. Locked text is never searched here.
  const repealedHasHit = useTextHasHighlight(isRepealed && !isLocked ? repealedText : "");
  const showRepealed = repealedChoice ?? repealedHasHit;
  const setShowRepealed = (open: boolean) => setRepealedChoice(open);
  const historyHay = useMemo(
    () => previousVersions.map((v) => `${v.source}\n${v.date}\n${v.summary}\n${v.fullText}\n${(v.parts ?? []).map((p) => p.label).join("\n")}`).join("\n"),
    [previousVersions],
  );
  // O12: what each previous wording is compared with — the current text, one of
  // its paragraphs, or a paragraph of this article's regulation (pickDiffTarget).
  const diffTargets = useMemo(() => diffCandidates(article.text, mergedReg?.text ?? ""), [article.text, mergedReg?.text]);
  // Owner package 25-Nov §2.4 (batch l16, B-09/B-10): each version is compared
  // with the version that followed it (the newest with today's text), and the
  // toggle never disappears (diffTargetFor falls back to the whole text).
  const diffLinks = useMemo(() => diffChain(previousVersions, diffTargets), [previousVersions, diffTargets]);
  // File 03 L5 (batch l12) → owner package 25-Nov §2.3 (batch l16, B-07):
  // «عُدّلت بموجب … بتاريخ …» now sits in the header of the history fold
  // itself, and «إظهار الفروق» as the fold's first row — it opens every card's
  // coloured diff (a bump of diffSignal).
  const amendedLine = useMemo(() => (isAmended ? amendedByLine(previousVersions) : null), [isAmended, previousVersions]);
  const anyDiffable = useMemo(
    () => previousVersions.some((v, i) => (v.parts ? v.parts.map((p) => p.text) : v.fullText ? [v.fullText] : []).some((t) => !!diffTargetFor(t, diffLinks[i].candidates))),
    [previousVersions, diffLinks],
  );
  const [diffSignal, setDiffSignal] = useState(0);
  const historyHasHit = useTextHasHighlight(historyHay);
  const historicRegHasHit = useTextHasHighlight(article.historicRegulationText);
  const inCart      = !!entry && entry.isArticleAdded;
  const regInCart   = !!entry && entry.isExecRegAdded;
  // Batch l6-reader: chips in the body (inside a CitationProvider), «المادة (n)» of itself excluded.
  // Batch l8-refbox: the links box's context (null outside a RefBoxProvider: no button).
  const refBox      = useRefBox();
  const citeSelf   = useMemo(() => ({ selfNumber: articleNumberOf(article) }), [article]);

  const handleCopy = useCallback(() => {
    if (isLocked) { showPaywall(); return; }
    // A repealed article's substance is its pre-repeal wording; `text` is empty.
    const body = isRepealed ? repealedText || repealedNotice : article.text;
    const selectedText = getSelectedTextWithin(article.id, body);
    const plainText = selectedText || body;

    // Built by _citation.ts rather than inline: the old template called every
    // document a "نظام" (true of 526 of 1,532) and wrapped page markers as if
    // they were articles (6,566 articles carry one).
    const citation = buildCitation(
      {
        docTitle: lawName,
        docType: lawType,
        numberText: article.numberText,
        displayNum: article.num,
        status: article.status,
      },
      isRTL,
    );

    const plain = `${citation.plain}\n“${stripMd(plainText)}”`;
    const html  = `${citation.html}<br>“${md2html(plainText)}”`;
    copyRich(html, plain);
    setCopied(true); setTimeout(() => setCopied(false), 1800);
  }, [article, isLocked, isRepealed, repealedText, repealedNotice, showPaywall, lawName, lawType, isRTL]);

  const handleCopyReg = useCallback(() => {
    if (isLocked) { showPaywall(); return; }
    if (!mergedReg) return;
    const selectedText = getSelectedTextWithin(`exec-reg-${article.id}`, mergedReg.text);
    const plainText = selectedText || mergedReg.text;

    const citation = buildCitation(
      {
        docTitle: lawName,
        docType: lawType,
        regulationRef: mergedReg.ref,
        // The fallback when `ref` is the regulation's name, not its article
        // (the first row shown; l26 fix round 1).
        regulationNum: mergedReg.regNum,
      },
      isRTL,
    );

    const plain = `${citation.plain}\n“${stripMd(plainText)}”`;
    const html  = `${citation.html}<br>“${md2html(plainText)}”`;
    copyRich(html, plain);
    setCopiedReg(true); setTimeout(() => setCopiedReg(false), 1800);
  }, [article, mergedReg, isLocked, showPaywall, lawName, lawType, isRTL]);



  const mainBadgeText = viewMode === "regulation" && mergedReg ? mergedReg.ref : article.num;

  // ── لون Badge حسب الحالة ──────────────────────────────────────────────────
  const mainBadgeStyle = viewMode === "regulation" && mergedReg
    ? "bg-[#C8A762] text-[#0B3D2E] font-black"
    : isRepealed
      ? isDark
        ? "bg-red-900/40 text-red-400 border border-red-700/40"
        : "bg-red-50 text-red-600 border border-red-200"
      : isAmended
        ? isDark
          ? "bg-amber-900/40 text-amber-300 border border-amber-700/40"
          : "bg-amber-50 text-amber-700 border border-amber-300"
        : isDark ? "bg-[#0B3D2E] text-[#C8A762]" : "bg-[#0B3D2E] text-white";

  // ── لون Header الكارد حسب الحالة ─────────────────────────────────────────
  const cardHeaderBg = isRepealed
    ? isDark ? "border-white/[0.04] bg-red-950/30" : "border-red-100 bg-red-50/60"
    : isAmended
      ? isDark ? "border-white/[0.04] bg-amber-950/20" : "border-amber-100 bg-amber-50/40"
      : isDark ? "border-white/[0.05] bg-zinc-800/50" : "border-slate-100 bg-slate-50/80";

  // Owner ٢٣٦ (27 Nov, batch l18): a locked article shows no «اشرح لي» at all
  // (it used to look enabled and open the paywall).
  const showExplainBtn = !isRepealed && !isLocked && (viewMode !== "regulation" || !!mergedReg);
  const explainPrice = aiToolPriceText("library-assistant", isRTL ? "ar" : "en");
  // l16 review: a locked article opens the paywall, not a paid explanation of
  // text the reader may not read; the price only where the tool can run.
  const showExplainPrice = explainUsable && !isLocked;
  const onExplainClick = () => (isLocked ? showPaywall() : onExplain(article));
  const mainInCart = viewMode === "regulation" ? regInCart : inCart;
  const mainOnToggleCart = () => {
    if (viewMode === "regulation") {
      regInCart ? onRemoveExecReg(article.id) : (isLocked ? showPaywall() : onAddExecReg(article, regDraft));
    } else {
      inCart ? onRemoveArticle(article.id) : (isLocked ? showPaywall() : onAddArticle(article));
    }
  };
  const mainOnCopy = viewMode === "regulation" ? handleCopyReg : handleCopy;
  const mainCopied = viewMode === "regulation" ? copiedReg : copied;

  const mainCartBorder = viewMode === "regulation" ? regInCart : inCart;
  // ── حدود الكارد الكاملة حسب الحالة + الـ active + الـ cart ────────────────
  const cardBorder = isActive
    ? isDark ? "border-[#C8A762]/50" : "border-amber-400"
    : isRepealed
      ? isDark ? "border-red-900/40" : "border-red-200"
      : isAmended
        ? isDark ? "border-amber-900/40" : "border-amber-200"
        : mainCartBorder
          ? isDark ? "border-[#C8A762]/25" : "border-amber-200"
          : isDark ? "border-white/[0.07]" : "border-slate-200";

  /*
    Owner 2026-11-07 (screenshot ٣): the regulation is its own clearly
    labelled section, after the article's previous versions, so those can no
    longer be read as the regulation's. Its subtitle is the line that used to
    close the article text (`regulationHeading`, lifted by the law API), else
    the instrument's name. Historic executive-regulation text found in the
    article's history block is a previous version of the REGULATION, not of the
    article (16 articles carry it; the API sends it only to unlocked readers) —
    so it lives inside this section as «الإصدارات السابقة للائحة».
  */
  // l26 fix round 1: under a filter the lifted heading may name a hidden
  // regulation — the shown regulation's own name instead.
  const regulationSubtitle = ((regulationFiltered ? "" : article.regulationHeading) || regulationNameFromRefs(mergedReg?.ref) || "").trim();
  const historicRegulationDetails = article.historicRegulationText ? (
    <details open={historicRegHasHit} className={`mt-3 rounded-xl border ${isDark ? "border-white/[0.07] bg-white/[0.02] text-zinc-300" : "border-slate-200 bg-white/70 text-slate-700"}`}>
      <summary className="px-4 py-2.5 font-black cursor-pointer hover:underline text-[12px] flex items-center gap-1.5 select-none">
        <ClockCounterClockwise size={12} className={isDark ? "text-zinc-400" : "text-slate-500"} />
        <span>{isRTL ? "الإصدارات السابقة للائحة" : "Previous versions of the regulation"}</span>
      </summary>
      <div className="px-4 pb-3 pt-2 border-t border-dashed border-slate-300/20">
        <MD text={article.historicRegulationText} isDark={isDark} isRTL={isRTL} fontClass={fontClass} />
      </div>
    </details>
  ) : null;

  return (
    <motion.div
      layout id={article.id}
      // A contents-list jump lands the card's heading just below the fixed bar.
      style={{ scrollMarginTop: READER_SCROLL_MARGIN_TOP }}
      onClick={() => onActive(article.id)}
      className={`nzamy-reader-block rounded-2xl border shadow-sm overflow-hidden cursor-pointer transition-colors
        ${isDark ? "bg-zinc-900" : "bg-white"}
        ${isRepealed ? (isDark ? "border-r-2 border-r-red-800" : "border-r-2 border-r-red-400") : ""}
        ${isAmended  ? (isDark ? "border-r-2 border-r-amber-700" : "border-r-2 border-r-amber-400") : ""}
        ${cardBorder}`}
    >
      {/* Header */}
      <div className={`flex items-center gap-2 px-4 py-2.5 border-b ${cardHeaderBg}`}
           onClick={e => e.stopPropagation()}>

        {/* Owner 6-Nov #17: a repealed article's number and title are drawn struck, as in the export («### ~~المادة X~~»); its text is not. */}
        <span className={`text-[11px] font-black px-2.5 py-1 rounded-lg flex-shrink-0 ${mainBadgeStyle} ${isRepealed && viewMode !== "regulation" ? "line-through decoration-red-500/70" : ""}`}>
          <Hl text={mainBadgeText} />
        </span>
        <p className={`flex-1 text-[12px] font-bold truncate ${
          isRepealed
            ? isDark ? "text-red-400 line-through decoration-red-500/60" : "text-red-600 line-through decoration-red-400/70"
            : isAmended
              ? isDark ? "text-amber-200" : "text-amber-800"
              : isDark ? "text-zinc-200" : "text-zinc-700"
        }`}>
          <Hl text={article.title} />
        </p>

        {viewMode === "regulation" && (
          <span className={`text-[9px] font-semibold px-2 py-0.5 rounded-md border flex-shrink-0 ${
            isDark
              ? "bg-[#0B3D2E]/10 text-emerald-400 border-emerald-500/20"
              : "bg-emerald-50 text-emerald-700 border-emerald-200"
          }`}>
            {isRTL ? `مرتبطة بـ ${article.num}` : `Linked to ${article.num}`}
          </span>
        )}

        {isRepealed && (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-500 border border-red-500/25 flex-shrink-0">
            ⛔ {isRTL ? "ملغى وغير سارٍ" : "Repealed, not in force"}
          </span>
        )}
        {isAmended && (
          // File 16 §3: the «معدّلة» badge opens the article's history.
          <button
            type="button"
            disabled={viewMode === "regulation" || previousVersions.length === 0}
            onClick={() => {
              const d = historyRef.current;
              if (!d) return;
              d.open = true;
              d.scrollIntoView({ block: "nearest", behavior: "smooth" });
            }}
            title={previousVersions.length > 0 ? (isRTL ? "عرض الإصدارات السابقة" : "Show previous versions") : undefined}
            className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 border border-amber-400/25 flex-shrink-0 enabled:cursor-pointer enabled:hover:bg-amber-500/25 disabled:cursor-default"
          >
            ✏️ {isRTL ? "معدَّلة" : "Amended"}
          </button>
        )}
        {statusNotice && (
          <span
            title={isRTL ? "لا يعني هذا أن المادة سارية أو ملغاة" : "This does not mean the article is active or repealed"}
            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border flex-shrink-0 ${
              isDark
                ? "bg-slate-500/15 text-slate-300 border-slate-400/25"
                : "bg-slate-100 text-slate-700 border-slate-300"
            }`}
          >
            ؟ {statusNotice}
          </span>
        )}
        {isLocked   && <Lock size={12} className={`flex-shrink-0 ${isDark ? "text-zinc-600" : "text-slate-400"}`} />}

        {!isReadingMode && (
          <div className="flex items-center gap-1.5 print:hidden">
            {/* E-20 (batch l16): the window explains at once and that costs points — the price is on the button. */}
            {showExplainBtn && (
              <button
                onClick={onExplainClick}
                aria-label={showExplainPrice ? (isRTL ? `اشرح لي — ${explainPrice}` : `Explain — ${explainPrice}`) : (isRTL ? "اشرح لي" : "Explain")}
                title={showExplainPrice ? (isRTL ? `يبدأ الشرح فور الضغط، ${explainPrice}` : `Starts at once, ${explainPrice}`) : (isRTL ? "اشرح لي" : "Explain")}
                className={`flex items-center gap-1.5 min-h-11 sm:min-h-0 px-2.5 py-1 rounded-lg transition text-[10px] font-bold flex-shrink-0 ${isDark ? "bg-[#C8A762]/10 text-[#C8A762] hover:bg-[#C8A762]/20" : "bg-amber-50 text-amber-700 hover:bg-amber-100"}`}
              >
                <Sparkle size={12} weight="duotone" />
                {isRTL ? "اشرح لي" : "Explain"}
                {showExplainPrice && <span className="font-semibold opacity-80">· {explainPrice}</span>}
              </button>
            )}

            {/* Batch l14 (owner file 07 §7): «الإحالات (N)» where «أرسل إلى الصائغ» was — for
                everyone, repealed and locked articles too (a repealed article's in-force
                counterpart is its most useful link); sending to the drafter stays in the
                draft drawer («إرسال إلى الصائغ القانوني»). */}
            {/* Owner ٢٣٦ (27 Nov, batch l18): not on a locked article — its links, their count and the
                button are hidden for a non-subscriber (the server sends none either). */}
            {viewMode !== "regulation" && refBox && !isLocked && <ArticleRefsButton articleId={article.id} />}
            {/* File 03 L12: touch targets of at least 44 px, with Arabic names. */}
            <button
              onClick={mainOnCopy}
              aria-label={isRTL ? "نسخ المادة" : "Copy article"}
              title={isRTL ? "نسخ المادة" : "Copy article"}
              className={`min-w-11 min-h-11 inline-flex items-center justify-center p-2 rounded-lg transition flex-shrink-0 ${isDark ? "hover:bg-white/[0.06] text-zinc-400" : "hover:bg-slate-100 text-slate-500"}`}
            >
              {mainCopied ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
            </button>
            {/* B-12 (batch l16, owner package 25-Nov §2.5): share the article — its link for
                everyone, an image card only of text this reader may read (never locked, never
                repealed). */}
            <ArticleShareButton
              articleId={article.id}
              lawName={lawName ?? ""}
              articleLabel={viewMode === "regulation" && mergedReg ? mergedReg.ref : spokenArticle(article.num)}
              text={viewMode === "regulation" && mergedReg ? mergedReg.text : article.text}
              canImage={!isLocked && !isRepealed && !!(viewMode === "regulation" && mergedReg ? mergedReg.text : article.text).trim()}
              isDark={isDark}
            />
            
            {/* Owner ٢٣٦: no «أضف للمسودة» on a locked article (removal stays if it is somehow in the draft). */}
            {(!isLocked || mainInCart) && (
            <button
              onClick={mainOnToggleCart}
              aria-label={mainInCart ? (isRTL ? "إزالة من المسودة" : "Remove from draft") : (isRTL ? "إضافة للمسودة" : "Add to draft")}
              aria-pressed={mainInCart}
              title={mainInCart ? (isRTL ? "في المسودة — اضغط للإزالة" : "In the draft — remove") : (isRTL ? "أضف للمسودة" : "Add to draft")}
              className={`min-w-11 min-h-11 inline-flex items-center justify-center p-2 rounded-lg transition flex-shrink-0 ${mainInCart ? isDark ? "bg-emerald-900/25 text-emerald-400" : "bg-emerald-50 text-emerald-700" : isDark ? "bg-[#C8A762]/10 text-[#C8A762]" : "bg-amber-50 text-amber-600"}`}
            >
              <DraftToggleLabel inDraft={mainInCart} size={12} />
            </button>
            )}
          </div>
        )}
      </div>

      {/* Body */}
      <div className="px-4 py-3 space-y-3" onClick={e => e.stopPropagation()}>
        {viewMode === "regulation" && mergedReg ? (
          isLocked ? (
            <div className="relative">
              <div className="blur-[3px] opacity-60 pointer-events-none select-none">
                <MD text={mergedReg.text.split("\n").slice(0, 2).join("\n") + "\n..."} isDark={isDark} isRTL={isRTL} highlight={false} />
              </div>
              <div className="absolute inset-0 flex items-center justify-center">
                <button onClick={showPaywall} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B3D2E] text-white text-[11px] font-bold shadow">
                  <Lock size={11} /> {isRTL ? "اشترك للوصول" : "Subscribe to access"}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div id={`exec-reg-${article.id}`} className="nzamy-reader-block">
                <MD text={mergedReg.text} isDark={isDark} isRTL={isRTL} fontClass={fontClass} />
              </div>
              {historicRegulationDetails}
            </>
          )
        ) : (
          /*
           * One shared branch for every non-regulation view. The repealed case
           * used to be a sibling alternative to this whole fragment, which meant
           * a repealed article could never reach the amendments block, the
           * executive-regulation box, or the draft-cart list below — 87 repealed
           * articles carry executive-regulation text that was unreachable. Only
           * the BODY differs by status now; everything after it is common.
           */
          <>
            {viewMode !== "regulation" && (
              isRepealed ? (
                <div>
                  {/* «أُلغيت هذه المادة بموجب: …» — shown, not folded (owner 6-Nov #17). */}
                  {!isLocked && repealedNotice && (
                    <div className={`mb-2 px-3 py-2 rounded-xl border ${isDark ? "border-red-500/20 bg-red-900/10" : "border-red-200 bg-red-50/60"}`}>
                      <MD text={repealedNotice} isDark={isDark} isRTL={isRTL} fontClass={fontClass} />
                    </div>
                  )}
                  <button onClick={() => setShowRepealed(!showRepealed)} className={`flex items-center gap-1.5 text-[11px] font-semibold text-red-400 hover:text-red-300`}>
                    {showRepealed ? <CaretUp size={11} /> : <CaretDown size={11} />}
                    {showRepealed ? (isRTL ? "إخفاء نص المادة الملغاة" : "Hide repealed text") : (isRTL ? "عرض النص الأصلي قبل الإلغاء" : "Show original text before repeal")}
                  </button>
                  <AnimatePresence>
                    {showRepealed && (
                      <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                        <div className={`mt-2 p-3 rounded-xl border text-[12px] leading-relaxed ${isDark ? "border-red-500/20 bg-red-900/10 text-red-200" : "border-red-200 bg-red-50 text-red-800"}`}>
                          <p className="text-[10px] font-bold mb-1 opacity-60">{isRTL ? "ونصه قبل الإلغاء:" : "Text prior to repeal:"}</p>
                          {/*
                           * This is paid content like any other article body.
                           * It was previously rendered ungated and as bare JSX,
                           * so markdown showed as literal asterisks and the
                           * server-side truncation was the only thing standing
                           * between an anonymous reader and the full text.
                           */}
                          {!repealedText ? (
                            <p className="text-[11px] italic opacity-70">
                              {isRTL ? "المصدر لا يورد نص المادة قبل الإلغاء." : "The source does not carry this article's text prior to repeal."}
                            </p>
                          ) : isLocked ? (
                            <div className="relative">
                              <div className="blur-[3px] opacity-60 pointer-events-none select-none">
                                <MD text={repealedText.split("\n").slice(0, 2).join("\n") + "\n..."} isDark={isDark} isRTL={isRTL} highlight={false} />
                              </div>
                              <div className="absolute inset-0 flex items-center justify-center">
                                <button onClick={showPaywall} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B3D2E] text-white text-[11px] font-bold shadow">
                                  <Lock size={11} /> {isRTL ? "اشترك للوصول" : "Subscribe to access"}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <MD text={repealedText} isDark={isDark} isRTL={isRTL} fontClass={fontClass} />
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                  {/*
                    The owner's neutral warning («المادة الأصلية ملغاة. وضع اللائحة
                    المرتبطة بها لا يُستنتج آليًا…», #18): after the fold, right before
                    the regulation section below — the export's own order.
                  */}
                  {!isLocked && repealedWarning && (
                    <div className={`mt-3 px-3 py-2 rounded-xl border ${isDark ? "border-amber-500/25 bg-amber-900/10" : "border-amber-200 bg-amber-50"}`}>
                      <MD text={repealedWarning} isDark={isDark} isRTL={isRTL} fontClass={fontClass} />
                    </div>
                  )}
                </div>
              ) : isLocked ? (
                <div className="relative">
                  <div className="blur-[3px] opacity-60 pointer-events-none select-none">
                    <MD text={article.text.split("\n").slice(0, 2).join("\n") + "\n..."} isDark={isDark} isRTL={isRTL} highlight={false} />
                  </div>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <button onClick={showPaywall} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B3D2E] text-white text-[11px] font-bold shadow">
                      <Lock size={11} /> {isRTL ? "اشترك للوصول" : "Subscribe to access"}
                    </button>
                  </div>
                </div>
              ) : (
                <MD text={article.text} isDark={isDark} isRTL={isRTL} fontClass={fontClass} cite={citeSelf} />
              )
            )}
            {/* Owner L1 (20 Nov, lib02): the links under every article — then owner
                package 25-Nov §2.6 (batch l16, B-13): the chip under the article
                duplicated the header's «الإحالات (N)», so it shows only in reading
                mode, where the header buttons are hidden. Outside it the component
                stays mounted without a chip: it is still the per-article fallback
                request when the law's one links request fails (_ref-box.tsx). */}
            {viewMode !== "regulation" && refBox && !isLocked && <ArticleRefsInline articleId={article.id} chip={isReadingMode} />}

            {/* l21 (library delivery 30-Nov §2.2م): official «حواشٍ» (decisions a footnote carries), apart from the article's text. */}
            {viewMode !== "regulation" && !isLocked && (article.footnotes?.length ?? 0) > 0 && (
              <details className={`my-3 rounded-xl border ${isDark ? "border-white/[0.07] bg-white/[0.02] text-zinc-300" : "border-slate-200 bg-slate-50/60 text-slate-700"}`}>
                <summary className="px-4 py-2.5 font-black cursor-pointer hover:underline text-[12px] flex items-center gap-1.5 select-none">
                  <FileText size={12} className={isDark ? "text-zinc-400" : "text-slate-500"} />
                  <span>{FOOTNOTES_HEADING} ({article.footnotes!.length})</span>
                </summary>
                <div className="px-4 pb-3 pt-2 border-t border-dashed border-slate-300/20 space-y-3">
                  {article.footnotes!.map((f, i) => (
                    <div key={i}>
                      <p className={`text-[11px] font-bold mb-1 ${isDark ? "text-zinc-400" : "text-slate-500"}`}>{f.title}</p>
                      <MD text={f.text} isDark={isDark} isRTL={isRTL} fontClass={fontClass} />
                    </div>
                  ))}
                </div>
              </details>
            )}

            {/*
              Amendments toggle (collapsible <details> block, matches the layout/style of parsed details blocks).

              Still gated on isAmended even though repealed articles can now
              reach this point. The parser pushes every recovered history entry
              into `amendments` AND promotes one of them to `originalText`;
              measured, all 1,613 repealed articles that have an originalText
              have it duplicated by an amendment fullText. Showing both would
              print the same superseded text twice on every one of them.
            */}
            {/* O12: also for a version lifted out of the text when the status does not say «معدّلة»
                — the lifted wording must land somewhere, never vanish. l26 (2.10-2): and for an
                «مضافة» article, whose lone «أُضيفت هذه المادة بموجب …» notice is now a card. */}
            {viewMode !== "regulation" && (isAmended || isAdded || (article.liftedVersions?.length ?? 0) > 0) && previousVersions.length > 0 && (
              <details
                ref={historyRef}
                open={historyHasHit}
                className={`my-3 rounded-xl border transition-all ${
                  isDark
                    ? "border-amber-900/35 bg-amber-950/10 text-amber-200"
                    : "border-amber-100 bg-amber-50/50 text-amber-900"
                }`}
              >
                <summary className="px-4 py-2.5 cursor-pointer text-[12px] flex flex-wrap items-center gap-x-1.5 gap-y-1 select-none">
                  <ClockCounterClockwise size={12} className={isDark ? "text-amber-400" : "text-amber-600"} />
                  <span className="font-black hover:underline">{isRTL ? `الإصدارات السابقة (${previousVersions.length})` : `Previous versions (${previousVersions.length})`}</span>
                  {/* B-07: the latest amendment in the fold's own header (plain text: no link or button inside <summary>). */}
                  {amendedLine && (
                    <span data-testid="history-amended-by" className={`text-[11.5px] font-bold ${isDark ? "text-amber-300" : "text-amber-800"}`}>
                      {"— "}
                      {amendedLine.kind === "locked" ? (
                        <>
                          {isRTL ? "عُدّلت هذه المادة" : "This article was amended"}
                          <span className={`ms-2 text-[10.5px] font-semibold ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
                            🔒 {isRTL ? "أداة التعديل وتاريخه متاحان للمشتركين" : "The amending instrument and its date are for subscribers"}
                          </span>
                        </>
                      ) : (
                        <Hl text={amendedLine.text} />
                      )}
                    </span>
                  )}
                </summary>
                <div className="px-4 pb-3 pt-2 border-t border-dashed border-amber-200/20 text-[12px] leading-relaxed space-y-2">
                  {((amendedLine?.kind === "source" && amendedLine.decreeId) || anyDiffable) && (
                    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] font-bold ${isDark ? "text-amber-300" : "text-amber-800"}`}>
                      {amendedLine?.kind === "source" && amendedLine.decreeId && (
                        <Link href={`/laws/orders/${encodeURIComponent(amendedLine.decreeId)}`} className="inline-flex items-center min-h-11 sm:min-h-0 underline decoration-dotted underline-offset-4 hover:decoration-solid">
                          {isRTL ? "فتح أداة التعديل" : "Open the amending instrument"}
                        </Link>
                      )}
                      {anyDiffable && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setDiffSignal((n) => n + 1); }}
                          className={`inline-flex items-center min-h-11 sm:min-h-[32px] text-[10.5px] font-bold px-2.5 py-1 rounded-lg border transition ${
                            isDark ? "border-amber-400/30 text-amber-300 hover:bg-amber-500/10" : "border-amber-300 text-amber-800 hover:bg-amber-100"
                          }`}
                        >
                          {isRTL ? "إظهار الفروق في كل الإصدارات" : "Show the changes in every version"}
                        </button>
                      )}
                    </div>
                  )}
                  {previousVersions.map((amend, i) => (
                    <div key={i} className={`p-3 rounded-xl border ${isDark ? "border-amber-700/10 bg-amber-900/5" : "border-amber-200 bg-amber-50/60"}`}>
                      {(amend.sourceLocked || amend.source || amend.date) && (
                      <div className="flex gap-2 mb-1">
                        {amend.sourceLocked ? (
                          <span className={`text-[10px] font-bold ${isDark ? "text-amber-400" : "text-amber-700"}`}>🔒 أداة التعديل وتاريخه متاحان للمشتركين</span>
                        ) : (
                          <>
                            {amend.source && <span className={`text-[10px] font-bold ${isDark ? "text-amber-400" : "text-amber-700"}`}><Hl text={amend.source} /></span>}
                            {amend.date && <span className={`text-[10px] ${isDark ? "text-zinc-400" : "text-slate-400"}`}><Hl text={amend.date} /></span>}
                          </>
                        )}
                      </div>
                      )}
                      {amend.summary && <p className={`text-[11px] mb-2 ${isDark ? "text-zinc-500" : "text-slate-500"}`}><Hl text={amend.summary} /></p>}
                      {/* File 16 §4: never an empty card — an instrument whose previous text the corpus does not hold says so. */}
                      {amend.textMissing && (
                        <p className={`text-[11px] ${isDark ? "text-zinc-500" : "text-slate-500"}`}>{isRTL ? "نص غير متوفر" : "Text not available"}</p>
                      )}
                      {/* Owner note ١٢ §٣ / file 16 §4 → package 25-Nov §2.4 (batch l16): «إظهار الفروق
                          الملونة» — this version against the version that followed it (the newest
                          against the CLEAN current text, O12), or the paragraph of it (or of the
                          article's regulation) it shares most words with, else the whole of it —
                          never hidden (_amendment-split.ts diffChain / diffTargetFor, _word-diff.tsx). */}
                      {amend.parts ? (
                        amend.parts.map((part, pi) => (
                          <div key={pi} className={`${pi > 0 || amend.summary || amend.sourceLocked || amend.source || amend.date ? "pt-2 mt-2 border-t" : ""} ${isDark ? "border-amber-700/15" : "border-amber-200"}`}>
                            {part.label && <p className={`text-[11px] font-bold mb-1 ${isDark ? "text-amber-300" : "text-amber-800"}`}><Hl text={part.label} /></p>}
                            <PreviousVersionText
                              oldText={part.text}
                              currentText={diffTargetFor(part.text, diffLinks[i].candidates)}
                              against={diffLinks[i].against}
                              isDark={isDark}
                              isRTL={isRTL}
                              openDiffSignal={diffSignal}
                            />
                          </div>
                        ))
                      ) : amend.fullText && (
                        <PreviousVersionText
                          oldText={amend.fullText}
                          currentText={diffTargetFor(amend.fullText, diffLinks[i].candidates)}
                          against={diffLinks[i].against}
                          isDark={isDark}
                          isRTL={isRTL}
                          openDiffSignal={diffSignal}
                          className={`${amend.summary || amend.sourceLocked || amend.source || amend.date ? "pt-2 border-t" : ""} ${isDark ? "border-amber-700/15" : "border-amber-200"}`}
                        />
                      )}
                    </div>
                  ))}
                </div>
              </details>
            )}

            {/* l26 (library 2.7ب-3): «تعديلات المادة (N)» — amendments not merged into the text
                above, newer than it. Whatever the status says (an unmerged change leaves it «سارية»). */}
            {viewMode !== "regulation" && unmergedVersions.length > 0 && (
              <UnmergedAmendmentsFold cards={unmergedVersions} isDark={isDark} isRTL={isRTL} />
            )}

            {/*
              «التشريعات الفرعية» — its own labelled section after the article's
              previous versions (owner 2026-11-07): heading, the regulation text
              (a shaded box, NOT collapsible), then its own previous versions.
              Hidden in the «law» view. Owner v9 (16 Dec 2026, OWN15-07 أ)
              replaced the title «اللائحة التنفيذية»: rules and guides are merged
              here too, so the section carries the tab's name and each block its
              regulation's own — the name is no longer repeated under the heading.
            */}
            {viewMode !== "law" && (mergedReg || historicRegulationDetails) && (
              <section
                aria-label={isRTL ? "التشريعات الفرعية" : "Subordinate legislation"}
                className={`rounded-xl border ${isRTL ? "border-r-4" : "border-l-4"} border-[#C8A762]/60 ${isDark ? "bg-[#C8A762]/5 border-r-[#C8A762]/70" : "bg-slate-50 border-r-[#0B3D2E]/40 border-l-slate-200 border-y-slate-200"} p-4 mt-3 space-y-2`}
              >
                <div className="flex items-start gap-1.5 pb-2 border-b border-dashed border-zinc-200/20">
                  <FileText size={14} className={`mt-0.5 flex-shrink-0 ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`} weight="duotone" />
                  <div className="min-w-0">
                    <p className={`text-[12px] font-black ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>
                      {isRTL ? "التشريعات الفرعية" : "Subordinate legislation"}
                      {mergedReg?.repealed && (
                        <span className={`ms-2 inline-block align-middle text-[10px] font-black px-1.5 py-0.5 rounded ${isDark ? "bg-red-900/30 text-red-300" : "bg-red-50 text-red-700"}`}>
                          {isRTL ? "ملغاة" : "Repealed"}
                        </span>
                      )}
                    </p>
                    {!hasRegulationBoxes && regulationSubtitle && (
                      <p className={`text-[11px] font-semibold mt-0.5 leading-relaxed ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
                        <Hl text={regulationSubtitle} />
                      </p>
                    )}
                  </div>
                  {!isReadingMode && mergedReg && (!isLocked || regInCart) && (!soleRegulationBox || regInCart) && (
                    <div className="flex gap-1.5 ms-auto print:hidden">
                      <button
                        onClick={(e) => { e.stopPropagation(); handleCopyReg(); }}
                        title={isRTL ? "نسخ التشريعات الفرعية كلها" : "Copy all subordinate legislation"}
                        aria-label={isRTL ? "نسخ التشريعات الفرعية كلها" : "Copy all subordinate legislation"}
                        className={`min-w-11 min-h-11 inline-flex items-center justify-center p-2 rounded-lg transition ${isDark ? "hover:bg-white/[0.06] text-zinc-500" : "hover:bg-slate-200 text-slate-600"}`}
                      >
                        {copiedReg ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); regInCart ? onRemoveExecReg(article.id) : (isLocked ? showPaywall() : onAddExecReg(article, regDraft)); }}
                        title={regInCart ? (isRTL ? "إزالة من المسودة" : "Remove from draft") : (isRTL ? "إضافة للمسودة" : "Add to draft")}
                        className={`min-w-11 min-h-11 inline-flex items-center justify-center p-2 rounded-lg transition ${
                          regInCart
                            ? isDark ? "bg-emerald-900/25 text-emerald-400" : "bg-emerald-50 text-emerald-700"
                            : isDark ? "bg-[#C8A762]/15 text-[#C8A762]" : "bg-amber-50 text-amber-700"
                        }`}
                        aria-pressed={regInCart}
                      >
                        <DraftToggleLabel inDraft={regInCart} size={11} />
                      </button>
                    </div>
                  )}
                </div>
                {mergedReg && (
                  <div id={`exec-reg-${article.id}`} className="nzamy-reader-block pt-1">
                    {/* l26 (task 10, library note 03): each regulation item its own
                        box — its id, its instrument's colour, selectable like an
                        article — inside the copy wrapper, so copying still works. */}
                    {regulationItems && regulationItems.length > 0 ? (
                      <div className="space-y-2">
                        {regulationItems.map((item) => {
                          const colors = regulationColorClasses(item.slot, isDark);
                          const itemActive = activeRegulationItem === item.id;
                          const block = regulationBlock(item, rows[item.index] ?? {}, lawName);
                          return (
                            <div
                              key={item.id}
                              id={item.id}
                              data-reg-item={article.id}
                              style={{ scrollMarginTop: READER_SCROLL_MARGIN_TOP }}
                              onClick={() => onRegulationItemActive?.(article.id, item.id)}
                              className={`rounded-lg border border-s-4 ${colors.stripe} p-3 ${isDark ? "bg-zinc-900/60" : "bg-white"} ${
                                itemActive
                                  ? isDark ? "border-[#C8A762]/50 ring-1 ring-[#C8A762]/40" : "border-amber-400 ring-1 ring-amber-300"
                                  : isDark ? "border-white/[0.07]" : "border-slate-200"
                              }`}
                            >
                              <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                              {item.label && (
                                <p className={`flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] font-bold ${colors.text}`}>
                                  <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${colors.dot}`} />
                                  <Hl text={item.label} />
                                  {item.repealed && (
                                    <span className={`text-[10px] font-black px-1.5 py-0.5 rounded ${isDark ? "bg-red-900/30 text-red-300" : "bg-red-50 text-red-700"}`}>
                                      {isRTL ? "ملغاة" : "Repealed"}
                                    </span>
                                  )}
                                </p>
                              )}
                              {!isReadingMode && !isLocked && onToggleRegulationBlock && onExplainRegulationBlock && (
                                <RegulationBlockActions
                                  block={block}
                                  containerId={item.id}
                                  lawName={lawName}
                                  isDark={isDark}
                                  isRTL={isRTL}
                                  inDraft={draftBlocks.split("\n").includes(item.id)}
                                  onToggleDraft={onToggleRegulationBlock}
                                  onExplain={onExplainRegulationBlock}
                                  explainUsable={explainUsable}
                                />
                              )}
                              </div>
                              <MD text={textUnderName(rows[item.index]?.text ?? "", item.label)} isDark={isDark} isRTL={isRTL} fontClass={fontClass} />
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <MD text={mergedReg.text} isDark={isDark} isRTL={isRTL} fontClass={fontClass} />
                    )}
                  </div>
                )}
                {historicRegulationDetails}
              </section>
            )}

            {/* Cart additions for this article */}
            {viewMode !== "regulation" && entry && (entry.principles.length > 0 || entry.precedents.length > 0) && (
              <div className={`space-y-1.5 pt-1.5 border-t ${isDark ? "border-white/[0.05]" : "border-slate-100"}`}>
                <p className={`text-[10px] font-bold ${isDark ? "text-zinc-400" : "text-slate-400"}`}>{isRTL ? "مضاف للمسودة:" : "Added to draft:"}</p>
                {entry.principles.map(p => (
                  <div key={p.id} className={`flex items-start gap-2 p-2 rounded-lg text-[11px] ${isDark ? "bg-[#C8A762]/5" : "bg-amber-50"}`}>
                    <Gavel size={10} className={`mt-0.5 flex-shrink-0 ${isDark ? "text-[#C8A762]" : "text-amber-600"}`} />
                    <span className={isDark ? "text-zinc-400" : "text-zinc-600"}>{p.text}</span>
                  </div>
                ))}
                {entry.precedents.map(pr => (
                  <div key={pr.id} className={`flex items-start gap-2 p-2 rounded-lg text-[11px] ${isDark ? "bg-purple-900/10" : "bg-purple-50"}`}>
                    <Gavel size={10} className={`mt-0.5 flex-shrink-0 ${isDark ? "text-purple-400" : "text-purple-600"}`} />
                    <span className={isDark ? "text-zinc-400" : "text-zinc-600"}>{pr.summary}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </motion.div>
  );
}

// DraftDrawer is now imported from @/components/laws/DraftDrawer

// ─── Main Page ─────────────────────────────────────────────────────────────────


export function PreambleBlock({
  text,
  regulationPreamble,
  isDark,
  isRTL = true,
  viewMode = "all",
  locked = false,
  onUnlock,
}: {
  text?: string;
  regulationPreamble?: string;
  isDark: boolean;
  isRTL?: boolean;
  viewMode?: "all" | "law" | "regulation";
  /** T28-22: the API withheld the preamble from a non-subscriber. */
  locked?: boolean;
  onUnlock?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const textStart = isRTL ? "text-right" : "text-left";

  const label = isRTL ? "الديباجة" : "Preamble";

  // The preamble opens with the decree card, so it is a subscriber feature:
  // one closed row that leads to the same paywall as the other locked rows.
  if (locked) {
    return (
      <div className={`rounded-2xl border print:hidden flex flex-wrap items-center gap-3 px-4 py-3 ${isDark ? "bg-zinc-900 border-white/[0.07]" : "bg-white border-slate-200 shadow-sm"}`}>
        <BookOpen size={14} className="text-[#C8A762] flex-shrink-0" weight="duotone" />
        <span className={`text-[12px] font-bold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>{label}</span>
        {onUnlock && <OfficialMetaLockedRow isDark={isDark} onUnlock={onUnlock} textSize="text-[11px]" />}
      </div>
    );
  }

  const hasText = viewMode !== "regulation" && text && !isPreambleEmpty(text);
  const hasReg = viewMode !== "law" && regulationPreamble && !isPreambleEmpty(regulationPreamble);

  if (!hasText && !hasReg) return null;

  return (
    <div className={`rounded-2xl border overflow-hidden print:hidden ${isDark ? "bg-zinc-900 border-white/[0.07]" : "bg-white border-slate-200 shadow-sm"}`}>
      <button type="button" onClick={() => setOpen(!open)} className={`w-full flex items-center gap-3 px-4 py-3 transition ${isDark ? "hover:bg-white/[0.03]" : "hover:bg-slate-50"}`}>
        <BookOpen size={14} className="text-[#C8A762] flex-shrink-0" weight="duotone" />
        <span className={`flex-1 ${textStart} text-[12px] font-bold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>{label}</span>
        {open ? <CaretUp size={12} className={isDark ? "text-zinc-600" : "text-slate-400"} /> : <CaretDown size={12} className={isDark ? "text-zinc-600" : "text-slate-400"} />}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div key="preamble-content" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className={`px-4 pb-4 border-t text-[12px] leading-loose ${isDark ? "border-white/[0.05] text-zinc-400" : "border-slate-100 text-slate-600"}`}>
              {hasText && text && <MD text={text} isDark={isDark} isRTL={isRTL} fontClass="text-[12px] leading-loose" />}
              {hasText && hasReg && (
                <div className={`my-3 border-t ${isDark ? "border-white/[0.06]" : "border-slate-100"}`} />
              )}
              {hasReg && regulationPreamble && (
                <>
                  {viewMode !== "regulation" && (
                    <p className={`text-[10px] font-bold uppercase tracking-wider mb-1.5 ${isDark ? "text-amber-500/70" : "text-amber-700/70"}`}>
                      {isRTL ? "اللائحة التنفيذية" : "Executive Regulation"}
                    </p>
                  )}
                  <MD text={regulationPreamble} isDark={isDark} isRTL={isRTL} fontClass="text-[12px] leading-loose" />
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ─── Article Explain Modal ───────────────────────────────────────────────────
